import { describe, expect, it } from "vitest";
import {
    buildEqualShares,
    buildExactShares,
    computeBalances,
    countDirectTransfers,
    minimizeTransfers,
    type LedgerExpense,
    type LedgerSettlement,
} from "./ledger";

const MEMBERS = ["ana", "beto", "caro", "dani"];

/**
 * Builds an equally split expense for tests.
 * @param paidById - Payer.
 * @param amount - Total in minor units.
 * @param participants - Members splitting it.
 * @returns A ledger expense.
 */
function equalExpense(paidById: string, amount: number, participants: string[] = MEMBERS): LedgerExpense {
    const result = buildEqualShares(amount, participants);

    if (!result.ok) throw new Error(result.reason);

    return { paidById, amount, shares: result.shares };
}

/**
 * Deterministic pseudo-random generator (mulberry32) so the property sweep is reproducible.
 * @param seed - Initial seed.
 * @returns A function yielding floats in [0, 1).
 */
function rng(seed: number): () => number {
    let state = seed;

    return function next(): number {
        state |= 0;
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

describe("shares", function sharesSuite() {
    it("splits equally with exact reconciliation", function equal() {
        const result = buildEqualShares(1000, ["a", "b", "c"]);

        expect(result).toEqual({
            ok: true,
            shares: [
                { memberId: "a", amount: 334 },
                { memberId: "b", amount: 333 },
                { memberId: "c", amount: 333 },
            ],
        });
    });

    it("rejects empty participant lists", function empty() {
        expect(buildEqualShares(1000, [])).toEqual({ ok: false, reason: "no-participants" });
    });

    it("validates exact shares", function exact() {
        expect(buildExactShares(1000, [{ memberId: "a", amount: 400 }, { memberId: "b", amount: 600 }]).ok).toBe(true);
        expect(buildExactShares(1000, [{ memberId: "a", amount: 400 }, { memberId: "b", amount: 500 }])).toEqual({ ok: false, reason: "mismatch" });
        expect(buildExactShares(1000, [{ memberId: "a", amount: -100 }, { memberId: "b", amount: 1100 }])).toEqual({ ok: false, reason: "invalid-amount" });
        expect(buildExactShares(1000, [{ memberId: "a", amount: 0 }, { memberId: "b", amount: 1000 }])).toEqual({
            ok: true,
            shares: [{ memberId: "b", amount: 1000 }],
        });
    });
});

describe("balances", function balancesSuite() {
    it("computes net = paid - share + sent - received", function net() {
        const expenses = [equalExpense("ana", 4000), equalExpense("beto", 2000, ["beto", "caro"])];
        const settlements: LedgerSettlement[] = [{ fromMemberId: "dani", toMemberId: "ana", amount: 1000 }];
        const balances = computeBalances(MEMBERS, expenses, settlements);

        expect(balances).toEqual([
            { memberId: "ana", paid: 4000, share: 1000, sent: 0, received: 1000, net: 2000 },
            { memberId: "beto", paid: 2000, share: 2000, sent: 0, received: 0, net: 0 },
            { memberId: "caro", paid: 0, share: 2000, sent: 0, received: 0, net: -2000 },
            { memberId: "dani", paid: 0, share: 1000, sent: 1000, received: 0, net: 0 },
        ]);
    });

    it("throws on unknown members instead of silently dropping money", function unknown() {
        expect(function run() {
            computeBalances(["ana"], [equalExpense("ana", 100, ["ana", "ghost"])], []);
        }).toThrow(/unknown member/);
    });
});

describe("minimizeTransfers", function minimizeSuite() {
    it("settles a simple chain with one transfer", function chain() {
        // ana paid for beto, beto paid the same for caro → caro pays ana directly.
        const expenses = [equalExpense("ana", 1000, ["beto"]), equalExpense("beto", 1000, ["caro"])];
        const transfers = minimizeTransfers(computeBalances(MEMBERS, expenses, []));

        expect(transfers).toEqual([{ fromMemberId: "caro", toMemberId: "ana", amount: 1000 }]);
        expect(countDirectTransfers(expenses)).toBe(2);
    });

    it("returns nothing once everything is settled", function settled() {
        const expenses = [equalExpense("ana", 4000)];
        const settlements = minimizeTransfers(computeBalances(MEMBERS, expenses, []));

        expect(minimizeTransfers(computeBalances(MEMBERS, expenses, settlements))).toEqual([]);
    });

    it("zeroes every balance with at most n - 1 transfers (property sweep)", function sweep() {
        const random = rng(42);

        for (let round = 0; round < 300; round++) {
            const memberCount = 2 + Math.floor(random() * 7);
            const members = Array.from({ length: memberCount }, function makeId(_, index) {
                return `m${index}`;
            });
            const expenses: LedgerExpense[] = [];
            const expenseCount = 1 + Math.floor(random() * 12);

            for (let index = 0; index < expenseCount; index++) {
                const payer = members[Math.floor(random() * memberCount)];
                const participants = members.filter(function pick() {
                    return random() > 0.35;
                });

                expenses.push(equalExpense(payer, 1 + Math.floor(random() * 50000), participants.length ? participants : [payer]));
            }

            const balances = computeBalances(members, expenses, []);
            const netSum = balances.reduce(function add(sum, balance) {
                return sum + balance.net;
            }, 0);
            const transfers = minimizeTransfers(balances);
            const after = computeBalances(members, expenses, transfers);

            expect(netSum).toBe(0);
            expect(transfers.length).toBeLessThanOrEqual(memberCount - 1);
            expect(
                after.every(function isZero(balance) {
                    return balance.net === 0;
                }),
            ).toBe(true);
            expect(
                transfers.every(function isPositive(transfer) {
                    return transfer.amount > 0 && transfer.fromMemberId !== transfer.toMemberId;
                }),
            ).toBe(true);
        }
    });
});
