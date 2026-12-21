import type { Category, ExpenseDto, GroupDto } from "#contracts/groups";
import type { Translator } from "#locales/translator";
import type { Locale } from "#locales/types";

import { memberName } from "./members";
import { formatMoney } from "./money";

/**
 * What a group spent, seen whole: how much, on what, who put the money in and whose it was to pay.
 */
export interface WrapUp {
	/**
	 * Everything spent, in minor units. Payments between members are not spending.
	 */
	readonly total: string;
	readonly count: number;
	/**
	 * What went to each category that has something, the largest first.
	 */
	readonly byCategory: readonly {
		readonly category: Category;
		readonly amount: string;
		/**
		 * How it compares to the largest category, in whole percent: the largest is a hundred.
		 */
		readonly percent: number;
	}[];
	/**
	 * Per member, in the group's order: what they paid for and what was theirs to pay.
	 */
	readonly byMember: readonly { readonly member: string; readonly paid: string; readonly share: string }[];
	/**
	 * The largest expense, when there is one. Of two equally large, the newer.
	 */
	readonly biggest: ExpenseDto | undefined;
}

/**
 * Add to what a table holds under a key.
 *
 * @param sums - The table.
 * @param key - The key.
 * @param amount - What to add, in minor units as digits.
 */
function add<Key>(sums: Map<Key, bigint>, key: Key, amount: string): void {
	sums.set(key, (sums.get(key) ?? 0n) + BigInt(amount));
}

/**
 * Work out a group's wrap-up from its expenses.
 *
 * @param group - The group.
 * @returns The wrap-up.
 */
export function wrapUpOf(group: GroupDto): WrapUp {
	const categories = new Map<Category, bigint>();
	const paid = new Map<string, bigint>();
	const shares = new Map<string, bigint>();
	let total = 0n;
	let biggest: ExpenseDto | undefined;

	for (const expense of group.expenses) {
		total += BigInt(expense.amount);
		add(categories, expense.category, expense.amount);
		add(paid, expense.paidBy, expense.amount);

		for (const share of expense.shares) {
			add(shares, share.member, share.amount);
		}

		if (biggest === undefined || BigInt(expense.amount) > BigInt(biggest.amount)) {
			biggest = expense;
		}
	}

	const sorted = [...categories].toSorted(function largestFirst(left, right) {
		return Number(right[1] - left[1]);
	});

	// Every category listed has something, so the largest is more than nothing.
	const largest = sorted[0]?.[1] ?? 1n;

	return {
		total: String(total),
		count: group.expenses.length,
		byCategory: sorted.map(function toLine([category, amount]) {
			return { category, amount: String(amount), percent: Number((amount * BigInt(wholePercent)) / largest) };
		}),
		byMember: group.members.map(function toLine(member) {
			return { member: member.id, paid: String(paid.get(member.id) ?? 0n), share: String(shares.get(member.id) ?? 0n) };
		}),
		biggest,
	};
}

/**
 * How spending stands against what a group meant to spend at most: well within it, close to it, or over it.
 */
export type BudgetUse = "good" | "middling" | "bad";

/**
 * A group's spending against its budget.
 */
export interface BudgetStanding {
	readonly budget: string;
	/**
	 * What is left, in minor units; negative when the group went over.
	 */
	readonly left: string;
	/**
	 * How much of the budget is spent, in whole percent, rounded down. Over a hundred when the group went over.
	 */
	readonly percent: number;
	readonly use: BudgetUse;
}

// From this much of the budget spent, the group is told it is getting close.
const closePercent = 75;
const wholePercent = 100;

/**
 * Where a group's spending stands against its budget.
 *
 * @param budget - What the group means to spend at most, in minor units; null when it set no limit.
 * @param total - What it spent, in minor units.
 * @returns The standing, or undefined when there is no budget.
 */
export function budgetStanding(budget: string | null, total: string): BudgetStanding | undefined {
	// The server keeps no budget of nothing; a saved copy that somehow held one is read as none.
	if (budget === null || BigInt(budget) <= 0n) {
		return undefined;
	}

	const limit = BigInt(budget);
	const spent = BigInt(total);
	const percent = Number((spent * BigInt(wholePercent)) / limit);

	/**
	 * How the spending reads.
	 *
	 * @returns Bad once over the budget, middling when close, good otherwise.
	 */
	function reading(): BudgetUse {
		if (spent > limit) {
			return "bad";
		}

		return percent >= closePercent ? "middling" : "good";
	}

	return { budget, left: String(limit - spent), percent, use: reading() };
}

/**
 * A group's wrap-up as a message to send the others: what was spent, what each one paid and owed of it, and who pays
 * whom to be even.
 *
 * @param t - The translator.
 * @param locale - The language of the person sending.
 * @param group - The group.
 * @param wrapUp - Its wrap-up.
 * @returns The message, one fact per line.
 */
export function wrapUpText(t: Translator, locale: Locale, group: GroupDto, wrapUp: WrapUp): string {
	/**
	 * Money in the group's currency, as the person reads it.
	 *
	 * @param amount - Minor units.
	 * @returns The text.
	 */
	function money(amount: string): string {
		return formatMoney(amount, group.currency, locale);
	}

	return [
		t("wrap-up.text-total", { group: group.name, amount: money(wrapUp.total), count: wrapUp.count }),
		...wrapUp.byMember.map(function toLine(line) {
			return t("wrap-up.text-member", { name: memberName(group, line.member), paid: money(line.paid), share: money(line.share) });
		}),
		...(group.transfers.length === 0
			? [t("group.settled")]
			: group.transfers.map(function toLine(transfer) {
					return t("wrap-up.text-transfer", {
						from: memberName(group, transfer.from),
						to: memberName(group, transfer.to),
						amount: money(transfer.amount),
					});
				})),
	].join("\n");
}
