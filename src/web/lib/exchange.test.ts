import { describe, expect, test } from "vitest";

import { type ExpenseDto, type GroupDto, groupSchema } from "#contracts/groups";

import { costOf, lastRate, rateOf, rateToInput } from "./exchange";
import { parsePositiveAmount } from "./money";

describe("what something paid in another currency cost", () => {
	test.each([
		["10000", "USD", "ARS", "145050000000", "14505000", "100 dollars at 1450.50 pesos"],
		["950", "JPY", "ARS", "950000000", "902500", "950 yen, which have no decimals, at 9.50 pesos"],
		["1500000", "ARS", "USD", "68966", "1034", "15,000 pesos at 0.00068966 dollars"],
		["14505000", "ARS", "CLP", "65000000", "94283", "pesos into a currency with no decimals, rounded to the nearest"],
		["1", "USD", "ARS", "50000000", "1", "half a minor unit rounds up"],
	] as const)("%s %s in %s at %s is %s (%s)", (paid, from, to, rate, cost, _why) => {
		expect(costOf(paid, from, to, rate)).toBe(cost);
	});

	test("something that rounds to nothing cost nothing that can be written down", () => {
		expect(costOf("1", "USD", "ARS", "49999999")).toBeUndefined();
	});

	test("amounts beyond what a number holds stay exact", () => {
		expect(costOf("999999999999", "USD", "ARS", "99999999999999")).toBe("999999999998990000");
	});
});

describe("the rate an expense was written down at", () => {
	test.each([
		["14505000", "10000", "USD", "ARS", "145050000000"],
		["902500", "950", "JPY", "ARS", "950000000"],
		["1034", "1500000", "ARS", "USD", "68933"],
	] as const)("%s for %s %s in %s was at %s", (cost, paid, from, to, rate) => {
		expect(rateOf(cost, paid, from, to)).toBe(rate);
	});

	test.each([
		["145050000000", "es-AR", "1450,5"],
		["145000000000", "en", "1450"],
		["68966", "en", "0.00068966"],
		["100000000", "pt-BR", "1"],
	] as const)("%s reads %s as a person types it", (rate, locale, text) => {
		expect(rateToInput(rate, locale)).toBe(text);
		expect(parsePositiveAmount(text, 8, locale)).toBe(rate);
	});
});

/**
 * An expense Ana paid for herself.
 *
 * @param id - Its identifier.
 * @param amount - What it cost the group.
 * @param original - What it was paid in, when not the group's currency.
 * @returns The expense.
 */
function expenseOf(id: string, amount: string, original: ExpenseDto["original"]): ExpenseDto {
	return {
		id,
		description: "Dinner",
		amount,
		original,
		paidBy: "ana",
		day: "2027-01-15",
		split: { kind: "equal", members: ["ana"] },
		category: "food",
		note: null,
		repeats: null,
		shares: [{ member: "ana", amount }],
	};
}

describe("the rate a group last used", () => {
	const group: GroupDto = groupSchema.parse({
		id: "group-1",
		name: "Trip",
		currency: "ARS",
		occasion: "trip",
		budget: null,
		inviteToken: "token",
		me: "ana",
		members: [{ id: "ana", name: "Ana", hasAccount: true, avatar: null, paymentAlias: null, balance: "0" }],
		expenses: [
			expenseOf("expense-0", "9000", null),
			expenseOf("expense-1", "15000000", { currency: "USD", amount: "10000" }),
			expenseOf("expense-2", "14000000", { currency: "USD", amount: "10000" }),
		],
		payments: [],
		transfers: [],
	});

	test("is the newest one in that currency, and none for a currency never paid in", () => {
		expect(lastRate(group, "USD")).toBe("150000000000");
		expect(lastRate(group, "EUR")).toBeUndefined();
	});
});
