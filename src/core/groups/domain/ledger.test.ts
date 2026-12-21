import { describe, expect, test } from "vitest";

import { asIdentifier, type ExpenseId, type GroupId, type MemberId, type PaymentId } from "#core/shared/domain/identifiers";
import { absent } from "#core/shared/domain/lookup";
import { opaqueText } from "#core/shared/domain/opaque";
import type { Result } from "#core/shared/domain/result";

import { type Balance, balancesOf, settle, type Transfer } from "./balances";
import { type ExpenseDraft, type ExpenseFailure, type Item, maxItems, sharesOf, type Split, toExpenseDetails } from "./expense";
import { type Ledger, toPaymentDetails } from "./ledger";
import { maxAmount, toAmount, toCalendarDay } from "./money";
import { toDescription, toGroupName, toMemberName } from "./names";

/**
 * The value of a result a test knows succeeded.
 *
 * @param result - Outcome of an operation.
 * @returns Its value; throws naming the failure otherwise.
 */
function valueOf<Value, Failure>(result: Result<Value, Failure>): Value {
	if (!result.ok) {
		throw new Error(
			`Expected success, got ${JSON.stringify(result.error, (_key, value: unknown) => (typeof value === "bigint" ? String(value) : value))}`,
		);
	}

	return result.value;
}

const ana = asIdentifier<MemberId>("ana");
const beto = asIdentifier<MemberId>("beto");
const caro = asIdentifier<MemberId>("caro");
const dani = asIdentifier<MemberId>("dani");
const eli = asIdentifier<MemberId>("eli");

const everyone = new Set([ana, beto, caro, dani, eli]);

/**
 * An expense draft with defaults a test overrides.
 *
 * @param amount - Its amount in minor units.
 * @param split - How it is divided.
 * @param paidBy - Who paid.
 * @returns The draft.
 */
function draft(amount: bigint, split: Split, paidBy: MemberId = ana): ExpenseDraft {
	return {
		description: valueOf(toDescription("Dinner")),
		amount: valueOf(toAmount(amount)),
		original: absent,
		paidBy,
		day: valueOf(toCalendarDay("2027-01-15")),
		split,
		category: "food",
		note: absent,
		repeats: absent,
	};
}

/**
 * A ledger holding the given expenses and payments among everyone.
 *
 * @param expenses - Expense drafts, all valid.
 * @param payments - Payments as from, to and amount.
 * @returns The ledger.
 */
function ledgerOf(expenses: readonly ExpenseDraft[], payments: readonly (readonly [MemberId, MemberId, bigint])[] = []): Ledger {
	return {
		group: {
			id: asIdentifier<GroupId>("group"),
			name: valueOf(toGroupName("Trip")),
			currency: "ARS",
			occasion: "trip",
			budget: absent,
			inviteToken: opaqueText("token"),
			createdAt: new Date(0),
		},
		members: [...everyone].map((id) => ({ id, name: valueOf(toMemberName(id)), account: absent })),
		expenses: expenses.map((expense, index) => ({
			id: asIdentifier<ExpenseId>(`expense-${index}`),
			details: valueOf(toExpenseDetails(expense, everyone, "ARS")),
			createdAt: new Date(0),
		})),
		payments: payments.map(([from, to, amount], index) => ({
			id: asIdentifier<PaymentId>(`payment-${index}`),
			details: valueOf(toPaymentDetails({ from, to, amount: valueOf(toAmount(amount)), day: valueOf(toCalendarDay("2027-01-16")) }, everyone)),
			createdAt: new Date(0),
		})),
	};
}

/**
 * Where everyone stands after some transfers are paid.
 *
 * @param balances - Where they stood.
 * @param transfers - What was paid.
 * @returns The amounts left, by member.
 */
function after(balances: readonly Balance[], transfers: readonly Transfer[]): Map<MemberId, bigint> {
	const left = new Map(balances.map((balance) => [balance.member, balance.amount]));

	for (const transfer of transfers) {
		left.set(transfer.from, (left.get(transfer.from) ?? 0n) + transfer.amount);
		left.set(transfer.to, (left.get(transfer.to) ?? 0n) - transfer.amount);
	}

	return left;
}

describe("what people type", () => {
	test.each([
		{ text: "  Bariloche   2027 ", name: "Bariloche 2027" },
		{ text: "👨‍👩‍👧".repeat(60), name: "👨‍👩‍👧".repeat(60) },
	])("becomes a group name with its spacing tidied, counting what a person sees as one character", ({ text, name }) => {
		expect(toGroupName(text)).toEqual({ ok: true, value: name });
	});

	test.each(["", "   ", "x".repeat(61)])("is not a group or member name when blank or longer than 60: %j", (text) => {
		expect(toGroupName(text)).toEqual({ ok: false, error: { kind: "invalid-group-name" } });
		expect(toMemberName(text)).toEqual({ ok: false, error: { kind: "invalid-member-name" } });
	});

	test("describes an expense in up to 120 characters", () => {
		expect(toDescription("x".repeat(120)).ok).toBe(true);
		expect(toDescription("x".repeat(121))).toEqual({ ok: false, error: { kind: "invalid-description" } });
	});

	test.each([0n, -1n, maxAmount + 1n])("is not an amount when it is %s minor units", (minorUnits) => {
		expect(toAmount(minorUnits)).toEqual({ ok: false, error: { kind: "invalid-amount" } });
	});

	test("is an amount from one minor unit up to the largest", () => {
		expect(toAmount(1n).ok).toBe(true);
		expect(toAmount(maxAmount).ok).toBe(true);
	});

	test.each(["2027-02-30", "2027-13-01", "27-01-01", "2027-1-1", "1999-12-31", "2101-01-01", "tomorrow", ""])("is not a day: %j", (text) => {
		expect(toCalendarDay(text)).toEqual({ ok: false, error: { kind: "invalid-date" } });
	});

	test.each(["2028-02-29", "2000-01-01", "2100-12-31"])("is a day: %s", (text) => {
		expect(toCalendarDay(text)).toEqual({ ok: true, value: text });
	});
});

describe("an expense", () => {
	test.each<{ why: string; expense: ExpenseDraft; failure: ExpenseFailure }>([
		{ why: "nobody shares it", expense: draft(100n, { kind: "equal", members: [] }), failure: { kind: "split-empty" } },
		{
			why: "someone outside the group shares it",
			expense: draft(100n, { kind: "equal", members: [ana, asIdentifier("stranger")] }),
			failure: { kind: "unknown-member" },
		},
		{
			why: "someone outside the group paid it",
			expense: draft(100n, { kind: "equal", members: [ana] }, asIdentifier("stranger")),
			failure: { kind: "unknown-member" },
		},
		{
			why: "someone shares it twice",
			expense: draft(100n, { kind: "equal", members: [ana, beto, ana] }),
			failure: { kind: "split-duplicate-member" },
		},
		{
			why: "a part is nothing",
			expense: draft(100n, {
				kind: "shares",
				entries: [
					{ member: ana, parts: 1n },
					{ member: beto, parts: 0n },
				],
			}),
			failure: { kind: "split-invalid-value" },
		},
		{
			why: "a part is negative",
			expense: draft(100n, {
				kind: "exact",
				entries: [
					{ member: ana, amount: 150n },
					{ member: beto, amount: -50n },
				],
			}),
			failure: { kind: "split-invalid-value" },
		},
		{
			why: "exact amounts fall short of the total",
			expense: draft(100n, {
				kind: "exact",
				entries: [
					{ member: ana, amount: 60n },
					{ member: beto, amount: 39n },
				],
			}),
			failure: { kind: "split-total-mismatch", expected: 100n, actual: 99n },
		},
		{
			why: "percentages go over the whole",
			expense: draft(100n, {
				kind: "percent",
				entries: [
					{ member: ana, basisPoints: 5000n },
					{ member: beto, basisPoints: 5001n },
				],
			}),
			failure: { kind: "split-percent-mismatch", actual: 10_001n },
		},
	])("is refused when $why", ({ expense, failure }) => {
		expect(toExpenseDetails(expense, everyone, "ARS")).toEqual({ ok: false, error: failure });
	});

	test.each<{ how: string; amount: bigint; split: Split; shares: bigint[] }>([
		{
			how: "equally, leftover units going to the first",
			amount: 1000n,
			split: { kind: "equal", members: [ana, beto, caro] },
			shares: [334n, 333n, 333n],
		},
		{
			how: "equally when a single unit cannot be divided",
			amount: 1n,
			split: { kind: "equal", members: [ana, beto, caro] },
			shares: [1n, 0n, 0n],
		},
		{
			how: "by exact amounts",
			amount: 1000n,
			split: {
				kind: "exact",
				entries: [
					{ member: ana, amount: 1n },
					{ member: beto, amount: 999n },
				],
			},
			shares: [1n, 999n],
		},
		{
			how: "by percentages, to a hundredth of a percent",
			amount: 999n,
			split: {
				kind: "percent",
				entries: [
					{ member: ana, basisPoints: 3333n },
					{ member: beto, basisPoints: 3333n },
					{ member: caro, basisPoints: 3334n },
				],
			},
			shares: [333n, 333n, 333n],
		},
		{
			how: "by parts",
			amount: 1000n,
			split: {
				kind: "shares",
				entries: [
					{ member: ana, parts: 2n },
					{ member: beto, parts: 1n },
				],
			},
			shares: [667n, 333n],
		},
	])("is divided $how, and the shares add up to it", ({ amount, split, shares }) => {
		const divided = sharesOf(valueOf(toExpenseDetails(draft(amount, split), everyone, "ARS")));

		expect(divided.map((share) => share.amount)).toEqual(shares);
		expect(divided.reduce((sum, share) => sum + share.amount, 0n)).toBe(amount);
	});
});

/**
 * A line of a bill.
 *
 * @param amount - What it cost.
 * @param members - Who had it.
 * @returns The line.
 */
function line(amount: bigint, members: readonly MemberId[]): Item {
	return { name: valueOf(toDescription("Something")), amount, members };
}

/**
 * What each person owes of a bill.
 *
 * @param amount - What the expense cost.
 * @param items - Its lines.
 * @returns Each person's share, by person.
 */
function owed(amount: bigint, items: readonly Item[]): Record<string, bigint> {
	const shares = sharesOf(valueOf(toExpenseDetails(draft(amount, { kind: "items", items }), everyone, "ARS")));

	expect(shares.reduce((sum, share) => sum + share.amount, 0n)).toBe(amount);

	return Object.fromEntries(shares.map((share) => [share.member, share.amount]));
}

describe("a bill, line by line", () => {
	test("each person owes what they had, and a line several had is shared equally among them", () => {
		expect(owed(4250n, [line(3000n, [ana, beto, caro]), line(1250n, [beto])])).toEqual({ ana: 1000n, beto: 2250n, caro: 1000n });
	});

	test("what it cost beyond its lines falls on each in proportion to what they had", () => {
		// Lines of 3000 and 1000, and 400 of tip: three quarters of it is Ana's.
		expect(owed(4400n, [line(3000n, [ana]), line(1000n, [beto])])).toEqual({ ana: 3300n, beto: 1100n });
	});

	test("no unit is lost when lines and tip do not divide evenly", () => {
		// 100 among three is 34, 33 and 33; the 1 beyond goes to whoever lost the most to rounding.
		expect(owed(101n, [line(100n, [ana, beto, caro])])).toEqual({ ana: 34n, beto: 34n, caro: 33n });
		expect(owed(1000n, [line(333n, [ana]), line(333n, [beto]), line(333n, [caro])])).toEqual({ ana: 334n, beto: 333n, caro: 333n });
	});

	test("lines shared by different numbers of people keep their weight", () => {
		// Half of one line and a third of another is 250 for Ana and Beto; Caro only had a third of the second.
		expect(owed(600n, [line(300n, [ana, beto]), line(300n, [ana, beto, caro])])).toEqual({ ana: 250n, beto: 250n, caro: 100n });
	});

	test("a small line shared by many counts in full beside a large one", () => {
		// The tip is ten times the bill: a third of 10 must weigh 3.33 and not 3, or Dani would pay for the others.
		expect(owed(10_100n, [line(10n, [ana, beto, caro]), line(1000n, [dani])])).toEqual({ ana: 34n, beto: 33n, caro: 33n, dani: 10_000n });
	});

	test("someone who had nothing owes nothing", () => {
		expect(owed(500n, [line(500n, [ana])])).toEqual({ ana: 500n });
	});

	test.each<{ why: string; amount: bigint; items: readonly Item[]; failure: ExpenseFailure }>([
		{ why: "it has no lines", amount: 100n, items: [], failure: { kind: "split-empty" } },
		{ why: "nobody had one of its lines", amount: 100n, items: [line(50n, [ana]), line(50n, [])], failure: { kind: "split-empty" } },
		{ why: "a line cost nothing", amount: 100n, items: [line(0n, [ana])], failure: { kind: "split-invalid-value" } },
		{
			why: "a line cost less than nothing",
			amount: 100n,
			items: [line(200n, [ana]), line(-100n, [beto])],
			failure: { kind: "split-invalid-value" },
		},
		{ why: "someone had a line twice", amount: 100n, items: [line(100n, [ana, ana])], failure: { kind: "split-duplicate-member" } },
		{
			why: "someone outside the group had a line",
			amount: 100n,
			items: [line(100n, [asIdentifier<MemberId>("stranger")])],
			failure: { kind: "unknown-member" },
		},
		{
			why: "its lines cost more than it did",
			amount: 100n,
			items: [line(60n, [ana]), line(60n, [beto])],
			failure: { kind: "split-total-mismatch", expected: 100n, actual: 120n },
		},
		{
			why: "it has more lines than a bill holds",
			amount: 1000n,
			items: Array.from({ length: maxItems + 1 }, () => line(1n, [ana])),
			failure: { kind: "too-many-items", maximum: maxItems },
		},
	])("is refused when $why", ({ amount, items, failure }) => {
		expect(toExpenseDetails(draft(amount, { kind: "items", items }), everyone, "ARS")).toEqual({ ok: false, error: failure });
	});

	test("holds as many lines as a bill may", () => {
		const items = Array.from({ length: maxItems }, () => line(1n, [ana]));

		expect(toExpenseDetails(draft(1000n, { kind: "items", items }), everyone, "ARS").ok).toBe(true);
	});
});

describe("a payment", () => {
	const amount = valueOf(toAmount(100n));
	const day = valueOf(toCalendarDay("2027-01-16"));

	test("goes between two different members of the group", () => {
		expect(toPaymentDetails({ from: ana, to: ana, amount, day }, everyone)).toEqual({ ok: false, error: { kind: "same-member" } });
		expect(toPaymentDetails({ from: ana, to: asIdentifier("stranger"), amount, day }, everyone)).toEqual({
			ok: false,
			error: { kind: "unknown-member" },
		});

		expect(toPaymentDetails({ from: asIdentifier("stranger"), to: ana, amount, day }, everyone)).toEqual({
			ok: false,
			error: { kind: "unknown-member" },
		});

		expect(toPaymentDetails({ from: ana, to: beto, amount, day }, everyone).ok).toBe(true);
	});
});

describe("balances", () => {
	test("put whoever paid ahead and whoever shared behind, and a payment moves them back", () => {
		const ledger = ledgerOf(
			[draft(900n, { kind: "equal", members: [ana, beto, caro] }), draft(100n, { kind: "equal", members: [ana] }, beto)],
			[[caro, ana, 200n]],
		);

		expect(balancesOf(ledger)).toEqual([
			{ member: ana, amount: 300n },
			{ member: beto, amount: -200n },
			{ member: caro, amount: -100n },
			{ member: dani, amount: 0n },
			{ member: eli, amount: 0n },
		]);
	});

	test("are all zero in a group with nothing on record", () => {
		expect(balancesOf(ledgerOf([])).every((balance) => balance.amount === 0n)).toBe(true);
	});
});

describe("settling up", () => {
	test("asks nothing of a group that is even", () => {
		expect(settle(balancesOf(ledgerOf([])))).toEqual([]);
	});

	test("finds the fewest payments, where pairing the largest amounts first would take one more", () => {
		// Two sets settle among themselves: 7 with 4 and 3, and 6 with 6. That is three payments. Pairing the 7 owed with
		// the 6 owing breaks both sets apart and takes four.
		const balances: Balance[] = [
			{ member: ana, amount: 7n },
			{ member: beto, amount: 6n },
			{ member: caro, amount: -6n },
			{ member: dani, amount: -4n },
			{ member: eli, amount: -3n },
		];

		const transfers = settle(balances);

		expect(transfers).toHaveLength(3);
		expect(transfers).toContainEqual({ from: caro, to: beto, amount: 6n });
		expect([...after(balances, transfers).values()]).toEqual([0n, 0n, 0n, 0n, 0n]);
	});

	test("lists the largest payment first", () => {
		const transfers = settle([
			{ member: ana, amount: 10n },
			{ member: beto, amount: -1n },
			{ member: caro, amount: -9n },
		]);

		expect(transfers.map((transfer) => transfer.amount)).toEqual([9n, 1n]);
	});

	test("leaves everyone even with fewer payments than people, for any balances", () => {
		// A fixed sequence of pseudo-random numbers, so a failure can be reproduced.
		let seed = 12_345;

		/**
		 * The next number of the sequence.
		 *
		 * @returns A whole number from 0 to 2^31.
		 */
		function next(): number {
			seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;

			return seed;
		}

		for (let round = 0; round < 300; round += 1) {
			const size = 2 + (next() % 17);
			const amounts = Array.from({ length: size - 1 }, () => BigInt((next() % 2001) - 1000));

			const balances = [...amounts, -amounts.reduce((sum, amount) => sum + amount, 0n)].map((amount, index) => ({
				member: asIdentifier<MemberId>(`member-${index}`),
				amount,
			}));

			const transfers = settle(balances);
			const open = balances.filter((balance) => balance.amount !== 0n).length;

			expect([...after(balances, transfers).values()].every((amount) => amount === 0n)).toBe(true);
			expect(transfers.every((transfer) => transfer.amount > 0n && transfer.from !== transfer.to)).toBe(true);
			expect(transfers.length).toBeLessThanOrEqual(Math.max(0, open - 1));
		}
	});
});
