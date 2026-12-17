import { getDb } from "../lib/db/client";
import { runMigrations } from "../lib/db/migrate";
import { expenseShares, expenses, members, settlements, trips } from "../lib/db/schema";
import type { CoverTheme } from "../lib/domain/appearance";
import type { CategoryId } from "../lib/domain/categories";
import { createId } from "../lib/domain/ids";
import { buildEqualShares, buildExactShares, computeBalances, minimizeTransfers, type Share } from "../lib/domain/ledger";

/**
 * Declarative description of a demo expense.
 */
interface SeedExpense {
    title: string;
    amount: number;
    category: CategoryId;
    paidBy: string;
    day: string;
    split?: string[];
    exact?: Record<string, number>;
}

/**
 * Declarative description of a demo trip.
 */
interface SeedTrip {
    name: string;
    emoji: string;
    cover: CoverTheme;
    currency: string;
    startDate: string;
    endDate: string;
    budget: number | null;
    people: string[];
    expenses: SeedExpense[];
    /** `"all"` settles every suggested transfer; a number settles that many. */
    settle: "all" | number;
}

const DEMO: SeedTrip[] = [
    {
        name: "Lisbon long weekend",
        emoji: "🌆",
        cover: "sunset",
        currency: "EUR",
        startDate: "2026-12-11",
        endDate: "2026-12-15",
        budget: 300000,
        people: ["Sofía", "Mateo", "Lucía", "Tomás"],
        settle: 1,
        expenses: [
            { title: "Alfama apartment", amount: 84000, category: "stay", paidBy: "Sofía", day: "2026-12-11" },
            { title: "Airport → Alfama taxi", amount: 3250, category: "transport", paidBy: "Mateo", day: "2026-12-11" },
            { title: "Pastéis de Belém run", amount: 1840, category: "food", paidBy: "Lucía", day: "2026-12-12" },
            { title: "Tram 28 passes", amount: 2400, category: "transport", paidBy: "Tomás", day: "2026-12-12" },
            { title: "Seafood at Cervejaria", amount: 12500, category: "food", paidBy: "Sofía", day: "2026-12-12" },
            { title: "Sintra day trip", amount: 9600, category: "activities", paidBy: "Mateo", day: "2026-12-13", split: ["Mateo", "Lucía", "Tomás"] },
            { title: "Pingo Doce groceries", amount: 4730, category: "groceries", paidBy: "Lucía", day: "2026-12-13" },
            { title: "Fado night", amount: 16000, category: "activities", paidBy: "Tomás", day: "2026-12-13" },
            { title: "Time Out Market", amount: 7420, category: "food", paidBy: "Mateo", day: "2026-12-14" },
            {
                title: "Surf lesson in Cascais",
                amount: 13500,
                category: "activities",
                paidBy: "Lucía",
                day: "2026-12-14",
                exact: { Lucía: 4500, Tomás: 4500, Sofía: 4500 },
            },
            { title: "Ginjinha tasting", amount: 1600, category: "food", paidBy: "Sofía", day: "2026-12-14" },
            { title: "Vintage market finds", amount: 5800, category: "shopping", paidBy: "Tomás", day: "2026-12-15", split: ["Tomás", "Sofía"] },
            { title: "Farewell dinner", amount: 18900, category: "food", paidBy: "Mateo", day: "2026-12-15" },
        ],
    },
    {
        name: "Bariloche ski week",
        emoji: "🎿",
        cover: "alpine",
        currency: "USD",
        startDate: "2026-08-02",
        endDate: "2026-08-09",
        budget: null,
        people: ["Sofía", "Lucía", "Joaquín"],
        settle: "all",
        expenses: [
            { title: "Cabin at Cerro Catedral", amount: 126000, category: "stay", paidBy: "Joaquín", day: "2026-08-02" },
            { title: "Lift passes", amount: 54000, category: "activities", paidBy: "Sofía", day: "2026-08-03" },
            { title: "Chocolate haul", amount: 6450, category: "shopping", paidBy: "Lucía", day: "2026-08-05" },
            { title: "Asado night", amount: 9300, category: "food", paidBy: "Lucía", day: "2026-08-06" },
        ],
    },
];

/**
 * Inserts one demo trip.
 * @param seed - Trip description.
 * @param createdAt - Base timestamp; children are spaced from it.
 */
async function insertTrip(seed: SeedTrip, createdAt: number): Promise<void> {
    const db = getDb();
    const tripId = createId();
    const memberIds = new Map(
        seed.people.map(function toEntry(name) {
            return [name, createId()] as const;
        }),
    );

    /**
     * Resolves a member id by name.
     * @param name - Seeded name.
     * @returns Member id.
     */
    function idOf(name: string): string {
        const id = memberIds.get(name);

        if (!id) throw new Error(`Unknown seed member ${name}`);

        return id;
    }

    await db.insert(trips).values({
        id: tripId,
        name: seed.name,
        emoji: seed.emoji,
        cover: seed.cover,
        currency: seed.currency,
        startDate: seed.startDate,
        endDate: seed.endDate,
        budget: seed.budget,
        createdAt: new Date(createdAt),
    });

    await db.insert(members).values(
        seed.people.map(function toRow(name, index) {
            return { id: idOf(name), tripId, name, tone: index, position: index, createdAt: new Date(createdAt) };
        }),
    );

    const ledger: Array<{ paidById: string; amount: number; shares: Share[] }> = [];

    for (const [index, item] of seed.expenses.entries()) {
        const expenseId = createId();
        const split = item.exact
            ? buildExactShares(
                  item.amount,
                  Object.entries(item.exact).map(function toShare([name, amount]) {
                      return { memberId: idOf(name), amount };
                  }),
              )
            : buildEqualShares(item.amount, (item.split ?? seed.people).map(idOf));

        if (!split.ok) throw new Error(`Invalid seed split for ${item.title}: ${split.reason}`);

        await db.insert(expenses).values({
            id: expenseId,
            tripId,
            title: item.title,
            amount: item.amount,
            category: item.category,
            paidById: idOf(item.paidBy),
            splitMode: item.exact ? "exact" : "equal",
            spentOn: item.day,
            createdAt: new Date(createdAt + (index + 1) * 3_600_000),
        });
        await db.insert(expenseShares).values(
            split.shares.map(function toRow(share) {
                return { expenseId, memberId: share.memberId, amount: share.amount };
            }),
        );

        ledger.push({ paidById: idOf(item.paidBy), amount: item.amount, shares: split.shares });
    }

    const transfers = minimizeTransfers(computeBalances(Array.from(memberIds.values()), ledger, []));
    const toSettle = seed.settle === "all" ? transfers : transfers.slice(0, seed.settle);

    if (toSettle.length) {
        await db.insert(settlements).values(
            toSettle.map(function toRow(transfer, index) {
                return { id: createId(), tripId, ...transfer, createdAt: new Date(createdAt + (seed.expenses.length + index + 1) * 3_600_000) };
            }),
        );
    }

    console.log(`✓ ${seed.emoji} ${seed.name} (${seed.expenses.length} expenses)`);
}

/**
 * CLI entry: migrates, then inserts the demo trips.
 */
async function main(): Promise<void> {
    await runMigrations();

    const now = Date.now();

    for (const [index, trip] of DEMO.toReversed().entries()) {
        await insertTrip(trip, now - (DEMO.length - index) * 86_400_000 * 3);
    }
}

main().catch(function fail(error: unknown) {
    console.error(error);
    process.exit(1);
});
