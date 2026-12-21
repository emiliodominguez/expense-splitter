import { type SplitDto, splitKinds } from "#contracts/groups";
import { limits } from "#contracts/limits";
import type { Locale } from "#locales/types";

import { amountToInput, parseAmount } from "./money";

/**
 * The ways an expense can be divided.
 */
export const splitModes = splitKinds;

export type SplitMode = SplitDto["kind"];

/**
 * One line of a bill as a person is typing it.
 */
export interface LineForm {
	/**
	 * Tells this line from the others while the form is open. It is never sent.
	 */
	readonly key: string;
	readonly name: string;
	readonly amount: string;
	/**
	 * Who had it.
	 */
	readonly members: readonly string[];
}

/**
 * What a person has entered about how to divide an expense. Each way of dividing keeps its own entries, so trying
 * another way and coming back loses nothing.
 */
export interface SplitForm {
	readonly mode: SplitMode;
	/**
	 * Who shares it, when it is divided equally.
	 */
	readonly included: readonly string[];
	/**
	 * What was typed per member, when each pays an exact amount.
	 */
	readonly exact: Readonly<Record<string, string>>;
	/**
	 * What was typed per member, when each pays a percentage.
	 */
	readonly percent: Readonly<Record<string, string>>;
	/**
	 * What was typed per member, when each pays a number of parts.
	 */
	readonly shares: Readonly<Record<string, string>>;
	/**
	 * The lines of the bill, when it is divided by what each person had.
	 */
	readonly items: readonly LineForm[];
}

// Percentages are entered with up to two decimals and travel as hundredths of a percent.
const percentDecimals = 2;

/**
 * A whole in hundredths of a percent.
 */
const wholePercent = BigInt(limits.wholeBasisPoints);

/**
 * The form for a new expense: divided equally among everyone.
 *
 * @param members - Everyone in the group.
 * @returns The form.
 */
export function newSplitForm(members: readonly string[]): SplitForm {
	return { mode: "equal", included: members, exact: {}, percent: {}, shares: {}, items: [] };
}

/**
 * The form for an expense that exists, showing how it is divided now.
 *
 * @param split - How it is divided.
 * @param members - Everyone in the group.
 * @param decimals - How many decimals the group's currency writes.
 * @param locale - The language of the person editing.
 * @returns The form.
 */
export function splitFormOf(split: SplitDto, members: readonly string[], decimals: number, locale: Locale): SplitForm {
	const blank = newSplitForm(members);

	switch (split.kind) {
		case "equal": {
			return { ...blank, included: split.members };
		}

		case "exact": {
			return {
				...blank,
				mode: "exact",
				exact: Object.fromEntries(
					split.entries.map(function toText(entry) {
						return [entry.member, amountToInput(entry.amount, decimals, locale)];
					}),
				),
			};
		}

		case "percent": {
			return {
				...blank,
				mode: "percent",
				percent: Object.fromEntries(
					split.entries.map(function toText(entry) {
						return [entry.member, amountToInput(String(entry.basisPoints), percentDecimals, locale).replace(/[.,]00$/u, "")];
					}),
				),
			};
		}

		case "shares": {
			return {
				...blank,
				mode: "shares",
				shares: Object.fromEntries(
					split.entries.map(function toText(entry) {
						return [entry.member, String(entry.parts)];
					}),
				),
			};
		}

		case "items": {
			return {
				...blank,
				mode: "items",
				items: split.items.map(function toLine(item, index) {
					return { key: `written-${index}`, name: item.name, amount: amountToInput(item.amount, decimals, locale), members: item.members };
				}),
			};
		}

		default: {
			return split satisfies never;
		}
	}
}

/**
 * What a split form amounts to: a split ready to send; one that is not finished, with what is still missing where that
 * can be said; or entries that cannot be read.
 */
export type SplitReading =
	| {
			readonly kind: "ready";
			readonly split: SplitDto;
			/**
			 * What the expense cost beyond the lines of its bill, which is spread in proportion to what each person had.
			 * Nothing for every other way of dividing.
			 */
			readonly beyond: bigint;
	  }
	| { readonly kind: "nobody" }
	/**
	 * A line of the bill misses its name, or nobody is said to have had it.
	 */
	| { readonly kind: "incomplete" }
	| { readonly kind: "unreadable" }
	| {
			readonly kind: "off";
			/**
			 * What is left to assign, in minor units or hundredths of a percent; negative when too much was assigned.
			 */
			readonly remaining: bigint;
	  };

/**
 * The entries of a form that say something, each read as a whole number.
 *
 * @param texts - What was typed per member.
 * @param members - Everyone in the group, in order.
 * @param read - Reads one entry, or answers undefined when it is not a number.
 * @returns The members with a number above zero, or undefined when an entry cannot be read.
 */
function readEntries(
	texts: Readonly<Record<string, string>>,
	members: readonly string[],
	read: (text: string) => string | undefined,
): readonly { readonly member: string; readonly value: bigint }[] | undefined {
	const entries: { member: string; value: bigint }[] = [];

	for (const member of members) {
		const text = (texts[member] ?? "").trim();

		if (text !== "") {
			const value = read(text);

			if (value === undefined) {
				return undefined;
			}

			if (BigInt(value) > 0n) {
				entries.push({ member, value: BigInt(value) });
			}
		}
	}

	return entries;
}

/**
 * Read a split form against the amount it divides.
 *
 * @param form - What was entered.
 * @param members - Everyone in the group, in order.
 * @param total - The expense's amount in minor units, or undefined while it is not a valid amount.
 * @param decimals - How many decimals the group's currency writes.
 * @param locale - The language of the person typing.
 * @returns What the form amounts to.
 */
export function readSplit(form: SplitForm, members: readonly string[], total: string | undefined, decimals: number, locale: Locale): SplitReading {
	if (form.mode === "equal") {
		const included = members.filter(function isIncluded(member) {
			return form.included.includes(member);
		});

		return included.length === 0 ? { kind: "nobody" } : { kind: "ready", split: { kind: "equal", members: included }, beyond: 0n };
	}

	if (form.mode === "items") {
		return readBill(form.items, members, total, decimals, locale);
	}

	const { mode } = form;

	const entries = readEntries(form[mode], members, function read(text) {
		if (mode === "shares") {
			return /^\d{1,6}$/u.test(text) ? text : undefined;
		}

		return parseAmount(text, mode === "exact" ? decimals : percentDecimals, locale);
	});

	if (entries === undefined) {
		return { kind: "unreadable" };
	}

	if (entries.length === 0) {
		return { kind: "nobody" };
	}

	const sum = entries.reduce(function add(accumulated, entry) {
		return accumulated + entry.value;
	}, 0n);

	switch (mode) {
		case "exact": {
			const remaining = BigInt(total ?? "0") - sum;

			return remaining === 0n
				? {
						kind: "ready",
						beyond: 0n,
						split: {
							kind: "exact",
							entries: entries.map(function toEntry(entry) {
								return { member: entry.member, amount: String(entry.value) };
							}),
						},
					}
				: { kind: "off", remaining };
		}

		case "percent": {
			return sum === wholePercent
				? {
						kind: "ready",
						beyond: 0n,
						split: {
							kind: "percent",
							entries: entries.map(function toEntry(entry) {
								return { member: entry.member, basisPoints: Number(entry.value) };
							}),
						},
					}
				: { kind: "off", remaining: wholePercent - sum };
		}

		case "shares": {
			return {
				kind: "ready",
				beyond: 0n,
				split: {
					kind: "shares",
					entries: entries.map(function toEntry(entry) {
						return { member: entry.member, parts: Number(entry.value) };
					}),
				},
			};
		}

		default: {
			return mode satisfies never;
		}
	}
}

/**
 * Read the lines of a bill against the amount it adds up to.
 *
 * @param lines - What was typed, line by line.
 * @param members - Everyone in the group, in order.
 * @param total - The expense's amount in minor units, or undefined while it is not a valid amount.
 * @param decimals - How many decimals the group's currency writes.
 * @param locale - The language of the person typing.
 * @returns What the lines amount to.
 */
function readBill(lines: readonly LineForm[], members: readonly string[], total: string | undefined, decimals: number, locale: Locale): SplitReading {
	if (lines.length === 0) {
		return { kind: "nobody" };
	}

	const items: { name: string; amount: string; members: string[] }[] = [];

	for (const line of lines) {
		const amount = parseAmount(line.amount, decimals, locale);

		if (line.amount.trim() !== "" && amount === undefined) {
			return { kind: "unreadable" };
		}

		// Someone who left the group since the line was written no longer had it.
		const had = members.filter(function hadIt(member) {
			return line.members.includes(member);
		});

		if (amount === undefined || BigInt(amount) === 0n || line.name.trim() === "" || had.length === 0) {
			return { kind: "incomplete" };
		}

		items.push({ name: line.name, amount, members: had });
	}

	const beyond =
		BigInt(total ?? "0") -
		items.reduce(function add(sum, item) {
			return sum + BigInt(item.amount);
		}, 0n);

	return beyond >= 0n ? { kind: "ready", split: { kind: "items", items }, beyond } : { kind: "off", remaining: beyond };
}
