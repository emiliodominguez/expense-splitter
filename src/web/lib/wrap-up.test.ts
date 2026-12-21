import { describe, expect, test } from "vitest";

import { type Category, type GroupDto, groupSchema } from "#contracts/groups";
import { createTranslator } from "#locales/translator";

import { ledgerRows, toCsv } from "./csv";
import { budgetStanding, wrapUpOf, wrapUpText } from "./wrap-up";

/**
 * An expense shared equally by Ana and Beto.
 *
 * @param id - Its identifier.
 * @param amount - What it cost, an even number of minor units.
 * @param category - What it was.
 * @param paidBy - Who paid.
 * @param day - When.
 * @returns The expense as the server sends it.
 */
function expense(id: string, amount: number, category: Category, paidBy: string, day: string): GroupDto["expenses"][number] {
	return {
		id,
		description: `Expense ${id}`,
		amount: String(amount),
		original: null,
		paidBy,
		day,
		split: { kind: "equal", members: ["ana", "beto"] },
		category,
		note: null,
		repeats: null,
		shares: [
			{ member: "ana", amount: String(amount / 2) },
			{ member: "beto", amount: String(amount / 2) },
		],
	};
}

/**
 * A group of Ana, Beto and Caro, who shares nothing.
 *
 * @param expenses - Its expenses, newest first.
 * @param extra - Anything else a test sets.
 * @returns The group.
 */
function groupOf(expenses: GroupDto["expenses"], extra: Partial<GroupDto> = {}): GroupDto {
	return groupSchema.parse({
		id: "group-1",
		name: "Flat",
		currency: "ARS",
		occasion: "home",
		budget: null,
		inviteToken: "token",
		me: "ana",
		members: [
			{ id: "ana", name: "Ana", hasAccount: true, avatar: null, paymentAlias: null, balance: "0" },
			{ id: "beto", name: "Beto", hasAccount: false, avatar: null, paymentAlias: null, balance: "0" },
			{ id: "caro", name: "Caro", hasAccount: false, avatar: null, paymentAlias: null, balance: "0" },
		],
		expenses,
		payments: [],
		transfers: [],
		...extra,
	});
}

const flat = groupOf([
	expense("3", 30_000, "groceries", "beto", "2027-01-20"),
	expense("2", 100_000, "rent", "ana", "2027-01-05"),
	expense("1", 20_000, "groceries", "ana", "2027-01-02"),
]);

describe("a group's wrap-up", () => {
	const wrapUp = wrapUpOf(flat);

	test("adds up everything spent", () => {
		expect(wrapUp.total).toBe("150000");
		expect(wrapUp.count).toBe(3);
	});

	test("says what went to each category, the largest first, and leaves out the ones with nothing", () => {
		expect(wrapUp.byCategory).toEqual([
			{ category: "rent", amount: "100000", percent: 100 },
			{ category: "groceries", amount: "50000", percent: 50 },
		]);
	});

	test("says what each member paid and what was theirs, in the group's order, including whoever had nothing", () => {
		expect(wrapUp.byMember).toEqual([
			{ member: "ana", paid: "120000", share: "75000" },
			{ member: "beto", paid: "30000", share: "75000" },
			{ member: "caro", paid: "0", share: "0" },
		]);
	});

	test("what everyone paid and what was everyone's both come to the total", () => {
		const paid = wrapUp.byMember.reduce((sum, line) => sum + BigInt(line.paid), 0n);
		const shares = wrapUp.byMember.reduce((sum, line) => sum + BigInt(line.share), 0n);

		expect(String(paid)).toBe(wrapUp.total);
		expect(String(shares)).toBe(wrapUp.total);
	});

	test("names the largest expense, the newer of two equally large", () => {
		expect(wrapUp.biggest?.id).toBe("2");

		const tie = wrapUpOf(groupOf([expense("b", 500, "food", "ana", "2027-01-02"), expense("a", 500, "food", "ana", "2027-01-01")]));

		expect(tie.biggest?.id).toBe("b");
	});

	test("a group with nothing spent has nothing to say", () => {
		expect(wrapUpOf(groupOf([]))).toEqual({
			total: "0",
			count: 0,
			byCategory: [],
			byMember: [
				{ member: "ana", paid: "0", share: "0" },
				{ member: "beto", paid: "0", share: "0" },
				{ member: "caro", paid: "0", share: "0" },
			],
			biggest: undefined,
		});
	});

	test("amounts too large for a floating number are added and ordered exactly", () => {
		const huge = wrapUpOf(
			groupOf([expense("2", 900_000_000_000_000, "rent", "ana", "2027-01-02"), expense("1", 900_000_000_000_002, "food", "ana", "2027-01-01")]),
		);

		expect(huge.total).toBe("1800000000000002");
		expect(huge.byCategory[0]?.category).toBe("food");
	});
});

describe("spending against a budget", () => {
	test("no budget is nothing to show, and neither is one of nothing", () => {
		expect(budgetStanding(null, "150000")).toBeUndefined();
		expect(budgetStanding("0", "150000")).toBeUndefined();
	});

	test.each([
		["0", "200000", 0, "good"],
		["149999", "200000", 74, "good"],
		["150000", "200000", 75, "middling"],
		["200000", "200000", 100, "middling"],
		["200001", "200000", 100, "bad"],
		["500000", "200000", 250, "bad"],
	] as const)("%s spent of %s is %i%%, which reads %s", (spent, budget, percent, use) => {
		expect(budgetStanding(budget, spent)).toMatchObject({ percent, use });
	});

	test("says what is left, and how far over once it is", () => {
		expect(budgetStanding("200000", "150000")?.left).toBe("50000");
		expect(budgetStanding("200000", "230000")?.left).toBe("-30000");
	});
});

describe("the wrap-up as a message", () => {
	const t = createTranslator("en");

	test("says what was spent, what each one paid and owed of it, and that everyone is even", () => {
		const lines = wrapUpText(t, "en", flat, wrapUpOf(flat)).split("\n");

		expect(lines).toHaveLength(5);
		expect(lines[0]).toContain("Flat");
		expect(lines[0]).toContain("1,500.00");
		expect(lines[0]).toContain("3 expenses");
		expect(lines[1]).toContain("Ana");
		expect(lines[1]).toContain("1,200.00");
		expect(lines[1]).toContain("750.00");
		expect(lines[4]).toBe(t("group.settled"));
	});

	test("says who pays whom when the group is not even", () => {
		const owing = groupOf(flat.expenses, { transfers: [{ from: "beto", to: "ana", amount: "45000" }] });
		const lines = wrapUpText(t, "en", owing, wrapUpOf(owing)).split("\n");

		expect(lines.at(-1)).toContain("Beto");
		expect(lines.at(-1)).toContain("Ana");
		expect(lines.at(-1)).toContain("450.00");
	});
});

describe("a group as a spreadsheet", () => {
	const t = createTranslator("en");

	test("a cell with a comma, a quote or a line break is quoted, and quotes inside it doubled", () => {
		expect(toCsv([["plain", "a,b", 'say "hi"', "two\nlines"]])).toBe('plain,"a,b","say ""hi""","two\nlines"');
	});

	test("rows are separated the way spreadsheets expect", () => {
		expect(toCsv([["a"], ["b"]])).toBe("a\r\nb");
	});

	test.each(["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"])("a cell a spreadsheet would run, %j, is made inert", (text) => {
		expect(
			toCsv([[text]])
				.replaceAll('"', "")
				.startsWith("'"),
		).toBe(true);
	});

	test("lists every expense and payment, oldest first, with what each member owed", () => {
		const group = groupOf(
			[
				{ ...expense("2", 100_000, "rent", "ana", "2027-01-05"), note: "January, paid late", original: { currency: "USD", amount: "7000" } },
				expense("1", 20_000, "groceries", "beto", "2027-01-02"),
			],
			{ payments: [{ id: "p1", from: "beto", to: "ana", amount: "5000", day: "2027-01-03" }] },
		);

		const rows = ledgerRows(t, group);

		expect(rows[0]?.slice(-3)).toEqual(["Ana", "Beto", "Caro"]);

		expect(rows.slice(1)).toEqual([
			["2027-01-02", "Expense", "Expense 1", "Groceries", "200.00", "ARS", "Beto", "", "", "", "", "100.00", "100.00", "0.00"],
			["2027-01-03", "Payment", "", "", "50.00", "ARS", "Beto", "Ana", "", "", "", "", "", ""],
			[
				"2027-01-05",
				"Expense",
				"Expense 2",
				"Rent",
				"1000.00",
				"ARS",
				"Ana",
				"",
				"70.00",
				"USD",
				"January, paid late",
				"500.00",
				"500.00",
				"0.00",
			],
		]);

		expect(rows.every((row) => row.length === rows[0]?.length)).toBe(true);
	});

	test("expenses of one day stay in the order they were written", () => {
		const group = groupOf([expense("later", 200, "food", "ana", "2027-01-02"), expense("earlier", 200, "food", "ana", "2027-01-02")]);

		expect(
			ledgerRows(t, group)
				.slice(1)
				.map((row) => row[2]),
		).toEqual(["Expense earlier", "Expense later"]);
	});

	test("a currency without decimals is written without them", () => {
		const group = groupOf([expense("1", 2000, "food", "ana", "2027-01-02")], { currency: "CLP" });

		expect(ledgerRows(t, group)[1]?.[4]).toBe("2000");
	});
});
