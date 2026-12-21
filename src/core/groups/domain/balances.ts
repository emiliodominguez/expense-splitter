import type { MemberId } from "#core/shared/domain/identifiers";

import { sharesOf } from "./expense";
import type { Ledger } from "./ledger";

/**
 * Where one member stands: more than zero means the group owes them, less means they owe the group.
 */
export interface Balance {
	readonly member: MemberId;
	readonly amount: bigint;
}

/**
 * Work out where every member stands from the group's records. Paying an expense puts a member ahead by its amount and
 * each share puts its member behind; a payment puts whoever paid ahead and whoever received behind. The balances always
 * add up to zero.
 *
 * @param ledger - The group's records.
 * @returns One balance per member, in the members' order.
 */
export function balancesOf(ledger: Ledger): readonly Balance[] {
	const totals = new Map<MemberId, bigint>();

	/**
	 * Move a member's balance.
	 *
	 * @param member - Whose balance.
	 * @param amount - By how much.
	 */
	function move(member: MemberId, amount: bigint): void {
		totals.set(member, (totals.get(member) ?? 0n) + amount);
	}

	for (const expense of ledger.expenses) {
		move(expense.details.paidBy, expense.details.amount);

		for (const share of sharesOf(expense.details)) {
			move(share.member, -share.amount);
		}
	}

	for (const payment of ledger.payments) {
		move(payment.details.from, payment.details.amount);
		move(payment.details.to, 0n - payment.details.amount);
	}

	return ledger.members.map(function balanceOf(member) {
		return { member: member.id, amount: totals.get(member.id) ?? 0n };
	});
}

/**
 * One payment that would help settle a group.
 */
export interface Transfer {
	readonly from: MemberId;
	readonly to: MemberId;
	readonly amount: bigint;
}

// Up to this many people with a balance, the fewest possible payments are found by trying every way of grouping them.
// Past it the search space is too large, and a simpler pairing is used that is still never worse than one payment fewer
// than the people involved.
const exhaustiveLimit = 16;

/**
 * Split people into as many sets as possible that each settle among themselves. A set of n people needs n − 1 payments,
 * so every extra set saves one payment.
 *
 * @param open - People with a balance, adding up to zero.
 * @returns The sets.
 */
function closedSets(open: readonly Balance[]): readonly (readonly Balance[])[] {
	if (open.length > exhaustiveLimit) {
		return [open];
	}

	const size = 2 ** open.length;

	const sums = Array.from({ length: size }, function zero() {
		return 0n;
	});

	// For each set of people: the most closed sets it can be split into, counting itself when it adds up to zero.
	const best = Array.from({ length: size }, function none() {
		return 0;
	});

	// The person to take out of a set to get the smaller set that leads to that best split.
	const taken = Array.from({ length: size }, function first() {
		return 0;
	});

	for (let mask = 1; mask < size; mask += 1) {
		const lowest = Math.clz32(mask & -mask) ^ 31;

		sums[mask] = (sums[mask & (mask - 1)] ?? 0n) + (open[lowest]?.amount ?? 0n);

		for (let index = 0; index < open.length; index += 1) {
			const without = mask & ~(2 ** index);

			if (without !== mask && (best[without] ?? 0) >= (best[mask] ?? 0)) {
				best[mask] = best[without] ?? 0;
				taken[mask] = index;
			}
		}

		if (sums[mask] === 0n) {
			best[mask] = (best[mask] ?? 0) + 1;
		}
	}

	// Walk back from everyone to nobody. Each time what is left adds up to zero, the people taken out since the last such
	// point form a closed set.
	const sets: Balance[][] = [];
	let current: Balance[] = [];

	for (let mask = size - 1; mask > 0; mask &= ~(2 ** (taken[mask] ?? 0))) {
		const person = open[taken[mask] ?? 0];

		if (person) {
			current.push(person);
		}

		if (sums[mask & ~(2 ** (taken[mask] ?? 0))] === 0n) {
			sets.push(current);
			current = [];
		}
	}

	return sets;
}

/**
 * Settle one closed set by repeatedly having whoever owes the most pay whoever is owed the most. Each payment clears at
 * least one person, so n people take at most n − 1 payments.
 *
 * @param set - People whose balances add up to zero.
 * @returns The payments.
 */
function pairOff(set: readonly Balance[]): Transfer[] {
	const remaining = set.map(function copy(balance) {
		return { member: balance.member, amount: balance.amount };
	});

	const transfers: Transfer[] = [];

	for (;;) {
		const debtor = remaining.reduce(function lowest(left, right) {
			return right.amount < left.amount ? right : left;
		});

		const creditor = remaining.reduce(function highest(left, right) {
			return right.amount > left.amount ? right : left;
		});

		if (debtor.amount >= 0n || creditor.amount <= 0n) {
			return transfers;
		}

		const amount = -debtor.amount < creditor.amount ? -debtor.amount : creditor.amount;

		transfers.push({ from: debtor.member, to: creditor.member, amount });
		debtor.amount += amount;
		creditor.amount -= amount;
	}
}

/**
 * Suggest the payments that leave everyone even. For groups of up to sixteen people with a balance these are provably
 * the fewest payments possible; for larger ones, at most one fewer than the people involved.
 *
 * @param balances - Where every member stands, adding up to zero.
 * @returns The payments, largest first.
 */
export function settle(balances: readonly Balance[]): readonly Transfer[] {
	const open = balances.filter(function hasBalance(balance) {
		return balance.amount !== 0n;
	});

	if (open.length === 0) {
		return [];
	}

	return closedSets(open)
		.flatMap(pairOff)
		.toSorted(function largestFirst(left, right) {
			if (left.amount === right.amount) {
				return 0;
			}

			return left.amount > right.amount ? -1 : 1;
		});
}
