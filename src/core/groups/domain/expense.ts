import { allocate, toWeight, type Weight } from "#core/shared/domain/allocation";
import type { MemberId } from "#core/shared/domain/identifiers";
import type { Lookup } from "#core/shared/domain/lookup";
import { type Opaque, opaqueRecord } from "#core/shared/domain/opaque";
import { assertNever, fail, type Result, succeed } from "#core/shared/domain/result";

import type { Amount, CalendarDay, CurrencyCode } from "./money";
import type { Description, Note } from "./names";
import type { Category } from "./occasion";
import { isOnSchedule, type Repeat } from "./repeat";

/**
 * One line of a bill: what it was, what it cost, and who had it. Whoever had it shares it equally.
 */
export interface Item {
	readonly name: Description;
	readonly amount: bigint;
	readonly members: readonly MemberId[];
}

/**
 * Most lines a bill holds.
 */
export const maxItems = 100;

/**
 * How an expense is divided among the members it was for. Each way carries exactly what it needs:
 * equally among some members; an exact amount each; a percentage each, in hundredths of a percent; a number of parts
 * each, as when one person had two drinks and another one; or line by line, as a bill, where whatever the expense cost
 * beyond its lines (the tip, the tax, the cover) falls on each person in proportion to what they had.
 */
export type Split =
	| { readonly kind: "equal"; readonly members: readonly MemberId[] }
	| { readonly kind: "exact"; readonly entries: readonly { readonly member: MemberId; readonly amount: bigint }[] }
	| { readonly kind: "percent"; readonly entries: readonly { readonly member: MemberId; readonly basisPoints: bigint }[] }
	| { readonly kind: "shares"; readonly entries: readonly { readonly member: MemberId; readonly parts: bigint }[] }
	| { readonly kind: "items"; readonly items: readonly Item[] };

export const splitKinds = ["equal", "exact", "percent", "shares", "items"] as const;

/**
 * The ways of dividing that are a number per member, which is also how they are stored.
 */
export type PartSplitKind = Exclude<SplitKind, "items">;

export type SplitKind = Split["kind"];

/**
 * A whole expressed in hundredths of a percent.
 */
export const wholeBasisPoints = 10_000n;

/**
 * What an expense was paid in, when that was not the group's currency: the currency and the amount as paid. What it cost
 * the group is the expense's own amount, written down beside it at the rate of the day; the two are separate facts, and
 * neither is worked out from the other again.
 */
export interface Original {
	readonly currency: CurrencyCode;
	readonly amount: Amount;
}

/**
 * An expense as someone wrote it down, before it is checked against the group it is for.
 */
export interface ExpenseDraft {
	readonly description: Description;
	/**
	 * What it cost, in the group's currency. Balances and the split are in this.
	 */
	readonly amount: Amount;
	readonly original: Lookup<Original>;
	readonly paidBy: MemberId;
	readonly day: CalendarDay;
	readonly split: Split;
	readonly category: Category;
	readonly note: Lookup<Note>;
	/**
	 * How it comes back, when it does. The newest expense of a series carries this; once the next one is written down,
	 * that one does.
	 */
	readonly repeats: Lookup<Repeat>;
}

/**
 * An expense that holds together: who paid and everyone it is divided among are members of its group, nobody is listed
 * twice, every part is more than nothing, the parts account for the whole amount, an original currency is one other
 * than the group's, and one that comes back monthly is dated the day of the month it comes back on. Only
 * `toExpenseDetails` makes one, so dividing it never fails.
 */
export type ExpenseDetails = Opaque<ExpenseDraft, "ExpenseDetails">;

/**
 * Why a draft is not an expense.
 */
export type ExpenseFailure =
	| { readonly kind: "unknown-member" }
	| { readonly kind: "original-in-group-currency" }
	| { readonly kind: "repeat-off-schedule" }
	| { readonly kind: "split-empty" }
	| { readonly kind: "too-many-items"; readonly maximum: number }
	| { readonly kind: "split-duplicate-member" }
	| { readonly kind: "split-invalid-value" }
	| { readonly kind: "split-total-mismatch"; readonly expected: bigint; readonly actual: bigint }
	| { readonly kind: "split-percent-mismatch"; readonly actual: bigint };

/**
 * One member's part of a split: the member and a number in the split's own unit. This is also how a split is stored,
 * except a bill, which is stored line by line.
 */
export interface Part {
	readonly member: MemberId;
	readonly value: bigint;
}

/**
 * The parts of a split, each with its number in the split's own unit. An equal split is one part each. A bill's parts
 * are what each person had: their lines, and their equal part of the lines they had with others.
 *
 * @param split - How an expense is divided.
 * @returns Its parts, in order.
 */
export function partsOf(split: Split): readonly Part[] {
	switch (split.kind) {
		case "equal": {
			return split.members.map(function one(member) {
				return { member, value: 1n };
			});
		}

		case "exact": {
			return split.entries.map(function exact(entry) {
				return { member: entry.member, value: entry.amount };
			});
		}

		case "percent": {
			return split.entries.map(function percent(entry) {
				return { member: entry.member, value: entry.basisPoints };
			});
		}

		case "shares": {
			return split.entries.map(function shares(entry) {
				return { member: entry.member, value: entry.parts };
			});
		}

		case "items": {
			return hadOf(split.items);
		}

		default: {
			return assertNever(split);
		}
	}
}

/**
 * The largest number that divides two others.
 *
 * @param left - A number above zero.
 * @param right - A number above zero.
 * @returns Their greatest common divisor.
 */
function commonDivisor(left: bigint, right: bigint): bigint {
	return right === 0n ? left : commonDivisor(right, left % right);
}

/**
 * What each person had of a bill: an equal part of every line they had, added up per person. The numbers are in a unit
 * small enough that an equal part of any line is whole, so nothing is rounded here and two people who had the same owe
 * the same. A line nobody had, or that cost nothing, adds nothing; a checked expense has none.
 *
 * @param items - The lines of the bill.
 * @returns What each person had, in the order they first appear.
 */
function hadOf(items: readonly Item[]): readonly Part[] {
	const counted = items.filter(function isSomeones(item) {
		return item.members.length > 0 && item.amount > 0n;
	});

	// The smallest number every line's head count divides.
	const unit = counted.reduce(function widen(common, item) {
		const heads = BigInt(item.members.length);

		return (common * heads) / commonDivisor(common, heads);
	}, 1n);

	const had = new Map<MemberId, bigint>();

	for (const item of counted) {
		const each = item.amount * (unit / BigInt(item.members.length));

		for (const member of item.members) {
			had.set(member, (had.get(member) ?? 0n) + each);
		}
	}

	return [...had].map(function toPart([member, value]) {
		return { member, value };
	});
}

/**
 * Put a split back together from its kind and parts: the inverse of `partsOf`.
 *
 * @param kind - How the expense is divided.
 * @param parts - Its parts, in order.
 * @returns The split.
 */
export function splitFrom(kind: PartSplitKind, parts: readonly Part[]): Split {
	switch (kind) {
		case "equal": {
			return {
				kind,
				members: parts.map(function memberOf(part) {
					return part.member;
				}),
			};
		}

		case "exact": {
			return {
				kind,
				entries: parts.map(function exact(part) {
					return { member: part.member, amount: part.value };
				}),
			};
		}

		case "percent": {
			return {
				kind,
				entries: parts.map(function percent(part) {
					return { member: part.member, basisPoints: part.value };
				}),
			};
		}

		case "shares": {
			return {
				kind,
				entries: parts.map(function shares(part) {
					return { member: part.member, parts: part.value };
				}),
			};
		}

		default: {
			return assertNever(kind);
		}
	}
}

/**
 * The total a split's parts must add up to, when it has one.
 *
 * @param draft - The expense being checked.
 * @param total - What its parts add up to.
 * @returns The failure when the parts do not account for the whole, or undefined when they do.
 */
function totalFailure(draft: ExpenseDraft, total: bigint): ExpenseFailure | undefined {
	switch (draft.split.kind) {
		case "exact": {
			return total === draft.amount ? undefined : { kind: "split-total-mismatch", expected: draft.amount, actual: total };
		}

		case "percent": {
			return total === wholeBasisPoints ? undefined : { kind: "split-percent-mismatch", actual: total };
		}

		case "equal":
		case "shares": {
			return undefined;
		}

		case "items": {
			// A bill's parts are not in money: its lines are checked against the amount on their own.
			return undefined;
		}

		default: {
			return assertNever(draft.split);
		}
	}
}

/**
 * Check the lines of a bill: there are not too many, each cost something and was had by somebody, nobody twice, and
 * together they cost no more than the expense. What the expense cost beyond them is the tip and the tax.
 *
 * @param items - The lines.
 * @param amount - What the expense cost.
 * @returns The first reason they do not hold together, or undefined when they do.
 */
function itemsFailure(items: readonly Item[], amount: bigint): ExpenseFailure | undefined {
	if (items.length > maxItems) {
		return { kind: "too-many-items", maximum: maxItems };
	}

	for (const item of items) {
		if (item.members.length === 0) {
			return { kind: "split-empty" };
		}

		if (item.amount <= 0n) {
			return { kind: "split-invalid-value" };
		}

		if (new Set(item.members).size !== item.members.length) {
			return { kind: "split-duplicate-member" };
		}
	}

	const lines = items.reduce(function add(sum, item) {
		return sum + item.amount;
	}, 0n);

	return lines > amount ? { kind: "split-total-mismatch", expected: amount, actual: lines } : undefined;
}

/**
 * Check a draft against the group it is for.
 *
 * @param draft - The expense as written down.
 * @param members - Everyone in the group.
 * @param currency - The currency the group keeps its accounts in.
 * @returns The expense, or the first reason it does not hold together.
 */
export function toExpenseDetails(
	draft: ExpenseDraft,
	members: ReadonlySet<MemberId>,
	currency: CurrencyCode,
): Result<ExpenseDetails, ExpenseFailure> {
	if (draft.original.found && draft.original.value.currency === currency) {
		return fail({ kind: "original-in-group-currency" });
	}

	if (draft.repeats.found && !isOnSchedule(draft.repeats.value, draft.day)) {
		return fail({ kind: "repeat-off-schedule" });
	}

	const lines = draft.split.kind === "items" ? itemsFailure(draft.split.items, draft.amount) : undefined;

	if (lines) {
		return fail(lines);
	}

	const parts = partsOf(draft.split);

	if (parts.length === 0) {
		return fail({ kind: "split-empty" });
	}

	if (
		!members.has(draft.paidBy) ||
		parts.some(function isStranger(part) {
			return !members.has(part.member);
		})
	) {
		return fail({ kind: "unknown-member" });
	}

	if (
		new Set(
			parts.map(function memberOf(part) {
				return part.member;
			}),
		).size !== parts.length
	) {
		return fail({ kind: "split-duplicate-member" });
	}

	if (
		parts.some(function isNothing(part) {
			return part.value <= 0n;
		})
	) {
		return fail({ kind: "split-invalid-value" });
	}

	const mismatch = totalFailure(
		draft,
		parts.reduce(function add(sum, part) {
			return sum + part.value;
		}, 0n),
	);

	return mismatch ? fail(mismatch) : succeed(opaqueRecord<ExpenseDetails>(draft));
}

/**
 * What one member owes of an expense.
 */
export interface Share {
	readonly member: MemberId;
	readonly amount: bigint;
}

/**
 * A part's number as a weight. The parts of a checked expense are all more than zero.
 *
 * @param value - The part's number.
 * @returns The weight.
 */
function weightOf(value: bigint): Weight {
	const weight = toWeight(value);

	if (!weight.ok) {
		throw new Error("A checked expense holds a negative part.");
	}

	return weight.value;
}

/**
 * Divide an expense among the members it was for. The shares always add up to its amount: units that do not divide
 * evenly go one each to the members who lost the most to rounding. A bill is divided in proportion to what each person
 * had, which spreads whatever it cost beyond its lines the same way.
 *
 * @param details - The expense.
 * @returns One share per member of the split, in the split's order.
 */
export function sharesOf(details: ExpenseDetails): readonly Share[] {
	const parts = partsOf(details.split);

	if (details.split.kind === "exact") {
		return parts.map(function exact(part) {
			return { member: part.member, amount: part.value };
		});
	}

	const allocated = allocate(
		details.amount,
		parts.map(function weigh(part) {
			return weightOf(part.value);
		}),
	);

	if (!allocated.ok) {
		throw new Error("A checked expense has nobody to divide it among.");
	}

	return parts.map(function share(part, index) {
		return { member: part.member, amount: allocated.value[index] ?? 0n };
	});
}
