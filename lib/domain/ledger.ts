import { allocateEvenly, type MinorUnits } from "./money";

/**
 * A participant's portion of one expense.
 */
export interface Share {
    /** Member who owes this portion. */
    memberId: string;
    /** Portion owed, in minor units. */
    amount: MinorUnits;
}

/**
 * The minimal expense shape the ledger math needs.
 */
export interface LedgerExpense {
    /** Member who paid the full amount up front. */
    paidById: string;
    /** Total paid, in minor units. */
    amount: MinorUnits;
    /** How the total is distributed. Invariant: shares sum to `amount`. */
    shares: Share[];
}

/**
 * A recorded repayment between two members.
 */
export interface LedgerSettlement {
    /** Member who sent money. */
    fromMemberId: string;
    /** Member who received money. */
    toMemberId: string;
    /** Amount sent, in minor units. */
    amount: MinorUnits;
}

/**
 * Per-member aggregate. `net > 0` means the group owes this member money.
 */
export interface MemberBalance {
    /** Member the figures belong to. */
    memberId: string;
    /** Total this member paid for group expenses. */
    paid: MinorUnits;
    /** Total of this member's shares across expenses. */
    share: MinorUnits;
    /** Settlements this member sent. */
    sent: MinorUnits;
    /** Settlements this member received. */
    received: MinorUnits;
    /** `paid - share + sent - received`. Sums to zero across the group. */
    net: MinorUnits;
}

/**
 * A suggested (or recorded) payment from a debtor to a creditor.
 */
export interface Transfer {
    /** Debtor. */
    fromMemberId: string;
    /** Creditor. */
    toMemberId: string;
    /** Amount to send, in minor units (always > 0). */
    amount: MinorUnits;
}

/**
 * Result of validating a split.
 */
export type SplitResult = { ok: true; shares: Share[] } | { ok: false; reason: "no-participants" | "mismatch" | "invalid-amount" };

/**
 * Builds equal shares for an expense. Remainder minor units go to the first participants
 * in the given order, so totals always reconcile exactly.
 *
 * @param total - Expense total in minor units.
 * @param participantIds - Members splitting the expense, in display order. Duplicates are ignored.
 * @returns Validated shares, or the reason they could not be built.
 */
export function buildEqualShares(total: MinorUnits, participantIds: readonly string[]): SplitResult {
    const uniqueIds = Array.from(new Set(participantIds));

    if (!uniqueIds.length) return { ok: false, reason: "no-participants" };
    if (!Number.isSafeInteger(total) || total <= 0) return { ok: false, reason: "invalid-amount" };

    const parts = allocateEvenly(total, uniqueIds.length);

    return {
        ok: true,
        shares: uniqueIds.map(function toShare(memberId, index) {
            return { memberId, amount: parts[index] };
        }),
    };
}

/**
 * Validates explicitly entered shares. Zero shares are dropped; the rest must be positive
 * integers summing exactly to `total`.
 *
 * @param total - Expense total in minor units.
 * @param shares - Candidate shares as entered by the user.
 * @returns Validated shares, or the reason they were rejected.
 */
export function buildExactShares(total: MinorUnits, shares: readonly Share[]): SplitResult {
    const nonZero = shares.filter(function isNonZero(share) {
        return share.amount !== 0;
    });

    if (!nonZero.length) return { ok: false, reason: "no-participants" };

    const hasInvalid = nonZero.some(function isInvalid(share) {
        return !Number.isSafeInteger(share.amount) || share.amount < 0;
    });

    if (hasInvalid) return { ok: false, reason: "invalid-amount" };

    const sum = nonZero.reduce(function add(accumulator, share) {
        return accumulator + share.amount;
    }, 0);

    if (sum !== total) return { ok: false, reason: "mismatch" };

    return { ok: true, shares: nonZero.map(cloneShare) };
}

/**
 * Copies a share so callers cannot mutate the validated array through aliasing.
 * @param share - Share to copy.
 * @returns A shallow copy.
 */
function cloneShare(share: Share): Share {
    return { memberId: share.memberId, amount: share.amount };
}

/**
 * Computes paid / share / settlement totals and the resulting net balance per member.
 *
 * @param memberIds - Every member of the trip, in display order.
 * @param expenses - All expenses of the trip.
 * @param settlements - All recorded settlements of the trip.
 * @returns One balance per member, in the order of `memberIds`.
 */
export function computeBalances(
    memberIds: readonly string[],
    expenses: readonly LedgerExpense[],
    settlements: readonly LedgerSettlement[],
): MemberBalance[] {
    const byId = new Map<string, MemberBalance>();

    for (const memberId of memberIds) {
        byId.set(memberId, { memberId, paid: 0, share: 0, sent: 0, received: 0, net: 0 });
    }

    /**
     * Returns the accumulator for a member, failing loudly on unknown ids.
     * @param memberId - Member to look up.
     * @returns The mutable balance record.
     */
    function entry(memberId: string): MemberBalance {
        const found = byId.get(memberId);

        if (!found) throw new Error(`computeBalances: unknown member ${memberId}`);

        return found;
    }

    for (const expense of expenses) {
        entry(expense.paidById).paid += expense.amount;

        for (const share of expense.shares) {
            entry(share.memberId).share += share.amount;
        }
    }

    for (const settlement of settlements) {
        entry(settlement.fromMemberId).sent += settlement.amount;
        entry(settlement.toMemberId).received += settlement.amount;
    }

    return memberIds.map(function finalize(memberId) {
        const balance = entry(memberId);

        balance.net = balance.paid - balance.share + balance.sent - balance.received;

        return balance;
    });
}

/**
 * Produces a settlement plan with at most `n - 1` transfers by repeatedly matching the
 * largest debtor with the largest creditor. Exact minimisation is NP-hard; greedy is optimal
 * for the common cases and never worse than `n - 1`.
 *
 * Ties are broken by input order, so the plan is stable between renders.
 *
 * @param balances - Net balances (must sum to zero).
 * @returns Transfers that bring every balance to zero.
 */
export function minimizeTransfers(balances: readonly MemberBalance[]): Transfer[] {
    const order = new Map(
        balances.map(function indexOf(balance, index) {
            return [balance.memberId, index] as const;
        }),
    );

    /**
     * Sorts by remaining amount (desc), then by original position.
     * @param left - First candidate.
     * @param right - Second candidate.
     * @returns Comparator result.
     */
    function byAmountDesc(left: { memberId: string; amount: number }, right: { memberId: string; amount: number }): number {
        return right.amount - left.amount || (order.get(left.memberId) ?? 0) - (order.get(right.memberId) ?? 0);
    }

    const debtors = balances
        .filter(function isDebtor(balance) {
            return balance.net < 0;
        })
        .map(function toDebt(balance) {
            return { memberId: balance.memberId, amount: -balance.net };
        });

    const creditors = balances
        .filter(function isCreditor(balance) {
            return balance.net > 0;
        })
        .map(function toCredit(balance) {
            return { memberId: balance.memberId, amount: balance.net };
        });

    const transfers: Transfer[] = [];

    while (debtors.length && creditors.length) {
        debtors.sort(byAmountDesc);
        creditors.sort(byAmountDesc);

        const debtor = debtors[0];
        const creditor = creditors[0];
        const amount = Math.min(debtor.amount, creditor.amount);

        transfers.push({ fromMemberId: debtor.memberId, toMemberId: creditor.memberId, amount });

        debtor.amount -= amount;
        creditor.amount -= amount;

        if (debtor.amount === 0) debtors.shift();
        if (creditor.amount === 0) creditors.shift();
    }

    return transfers;
}

/**
 * Counts how many transfers would be needed without the minimiser: every pair of members
 * with a non-zero pairwise debt (A→B and B→A netted) settles directly.
 *
 * @param expenses - All expenses of the trip.
 * @returns Number of direct pairwise transfers.
 */
export function countDirectTransfers(expenses: readonly LedgerExpense[]): number {
    const pairwise = new Map<string, number>();

    for (const expense of expenses) {
        for (const share of expense.shares) {
            if (share.memberId === expense.paidById) continue;

            const [first, second] = [share.memberId, expense.paidById].sort();
            const key = `${first}\u0000${second}`;
            const direction = share.memberId === first ? 1 : -1;

            pairwise.set(key, (pairwise.get(key) ?? 0) + direction * share.amount);
        }
    }

    let count = 0;

    for (const amount of pairwise.values()) {
        if (amount !== 0) count++;
    }

    return count;
}
