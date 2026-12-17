import type { CoverTheme } from "./appearance";
import { CATEGORY_IDS, type CategoryId } from "./categories";
import { computeBalances, countDirectTransfers, minimizeTransfers, type MemberBalance, type Share, type Transfer } from "./ledger";
import type { MinorUnits } from "./money";

/**
 * Member as consumed by the UI.
 */
export interface TripMember {
    id: string;
    name: string;
    tone: number;
}

/**
 * Expense with its materialised shares.
 */
export interface TripExpense {
    id: string;
    title: string;
    amount: MinorUnits;
    category: CategoryId;
    paidById: string;
    splitMode: "equal" | "exact";
    spentOn: string;
    note: string | null;
    createdAt: Date;
    shares: Share[];
}

/**
 * Recorded settlement.
 */
export interface TripSettlement {
    id: string;
    fromMemberId: string;
    toMemberId: string;
    amount: MinorUnits;
    createdAt: Date;
}

/**
 * Trip header data.
 */
export interface TripInfo {
    id: string;
    name: string;
    emoji: string;
    cover: CoverTheme;
    currency: string;
    startDate: string | null;
    endDate: string | null;
    budget: MinorUnits | null;
    createdAt: Date;
}

/**
 * Everything persisted for one trip.
 */
export interface TripBundle {
    trip: TripInfo;
    members: TripMember[];
    expenses: TripExpense[];
    settlements: TripSettlement[];
}

/**
 * One entry of the activity feed (expenses and settlements interleaved).
 */
export type ActivityItem =
    | { kind: "expense"; at: Date; expense: TripExpense }
    | { kind: "settlement"; at: Date; settlement: TripSettlement };

/**
 * Budget status bucket.
 */
export type BudgetStatus = "none" | "on-track" | "close" | "over";

/**
 * Derived figures for a trip. Pure function of a {@link TripBundle}.
 */
export interface TripSummary {
    total: MinorUnits;
    balances: MemberBalance[];
    balanceById: Map<string, MemberBalance>;
    transfers: Transfer[];
    directTransferCount: number;
    isSettled: boolean;
    byCategory: Array<{ category: CategoryId; amount: MinorUnits; count: number }>;
    byDay: Array<{ day: string; amount: MinorUnits }>;
    budgetStatus: BudgetStatus;
    budgetRatio: number;
    perPerson: MinorUnits;
    biggestExpense: TripExpense | null;
    topPayer: MemberBalance | null;
    activity: ActivityItem[];
}

/**
 * Share of the budget at which the status turns to "close".
 */
const BUDGET_WARNING_RATIO = 0.85;

/**
 * Computes every derived figure the UI needs for a trip.
 * @param bundle - Persisted trip data.
 * @returns The trip summary.
 */
export function summarizeTrip(bundle: TripBundle): TripSummary {
    const memberIds = bundle.members.map(function toId(member) {
        return member.id;
    });
    const balances = computeBalances(memberIds, bundle.expenses, bundle.settlements);
    const transfers = minimizeTransfers(balances);
    const total = bundle.expenses.reduce(function add(sum, expense) {
        return sum + expense.amount;
    }, 0);

    const categoryTotals = new Map<CategoryId, { amount: number; count: number }>();
    const dayTotals = new Map<string, number>();
    let biggestExpense: TripExpense | null = null;

    for (const expense of bundle.expenses) {
        const current = categoryTotals.get(expense.category) ?? { amount: 0, count: 0 };

        categoryTotals.set(expense.category, { amount: current.amount + expense.amount, count: current.count + 1 });
        dayTotals.set(expense.spentOn, (dayTotals.get(expense.spentOn) ?? 0) + expense.amount);

        if (!biggestExpense || expense.amount > biggestExpense.amount) biggestExpense = expense;
    }

    const byCategory = CATEGORY_IDS.flatMap(function toEntry(category) {
        const entry = categoryTotals.get(category);

        return entry ? [{ category, amount: entry.amount, count: entry.count }] : [];
    }).sort(function byAmountDesc(left, right) {
        return right.amount - left.amount;
    });

    const byDay = Array.from(dayTotals, function toDay([day, amount]) {
        return { day, amount };
    }).sort(function byDayAsc(left, right) {
        return left.day.localeCompare(right.day);
    });

    const budget = bundle.trip.budget;
    const budgetRatio = budget ? total / budget : 0;
    const budgetStatus: BudgetStatus = !budget ? "none" : budgetRatio > 1 ? "over" : budgetRatio >= BUDGET_WARNING_RATIO ? "close" : "on-track";

    const topPayer = balances.reduce<MemberBalance | null>(function pickTop(top, balance) {
        return balance.paid > (top?.paid ?? 0) ? balance : top;
    }, null);

    const activity: ActivityItem[] = [
        ...bundle.expenses.map(function expenseItem(expense): ActivityItem {
            return { kind: "expense", at: expense.createdAt, expense };
        }),
        ...bundle.settlements.map(function settlementItem(settlement): ActivityItem {
            return { kind: "settlement", at: settlement.createdAt, settlement };
        }),
    ].sort(function newestFirst(left, right) {
        return right.at.getTime() - left.at.getTime();
    });

    return {
        total,
        balances,
        balanceById: new Map(
            balances.map(function entry(balance) {
                return [balance.memberId, balance] as const;
            }),
        ),
        transfers,
        directTransferCount: countDirectTransfers(bundle.expenses),
        isSettled: bundle.expenses.length > 0 && transfers.length === 0,
        byCategory,
        byDay,
        budgetStatus,
        budgetRatio,
        perPerson: bundle.members.length ? Math.round(total / bundle.members.length) : 0,
        biggestExpense,
        topPayer: topPayer && topPayer.paid > 0 ? topPayer : null,
        activity,
    };
}
