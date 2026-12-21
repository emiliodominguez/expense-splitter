import { describe, expect, test } from "vitest";

import { expenseInputSchema, paymentInputSchema } from "#contracts/groups";

import { toCsv } from "./csv";
import { importCalls, minorUnitsOf, parseCsv, readSplitwise } from "./import";

const heading = ["Date", "Description", "Category", "Cost", "Currency", "Ana", "Beto", "Caro"];

/**
 * A Splitwise export with the usual heading.
 *
 * @param rows - Its rows.
 * @returns The file's text.
 */
function exportOf(...rows: readonly (readonly string[])[]): string {
	return [heading, ...rows].map((row) => row.join(",")).join("\n");
}

describe("reading comma-separated text", () => {
	test("reads quoted cells with commas, quotes and line breaks", () => {
		expect(parseCsv('a,"b, c","say ""hi""","two\nlines"\r\nd,,e')).toEqual([
			["a", "b, c", 'say "hi"', "two\nlines"],
			["d", "", "e"],
		]);
	});

	test("leaves empty lines out and keeps a row of empty cells", () => {
		expect(parseCsv("a,b\n\n\r\n,\nc,d\n")).toEqual([
			["a", "b"],
			["", ""],
			["c", "d"],
		]);
	});

	test("drops the mark a spreadsheet puts before the first cell", () => {
		expect(parseCsv("\uFEFFDate,Cost")).toEqual([["Date", "Cost"]]);
	});

	test("reads back what the app itself writes", () => {
		const rows = [
			["plain", "with, comma", 'with "quotes"'],
			["two\nlines", "", "ñandú"],
		];

		expect(parseCsv(toCsv(rows))).toEqual(rows);
	});
});

describe("reading an amount written with a point", () => {
	test.each([
		["12.50", 2, 1250n],
		["12.5", 2, 1250n],
		["12", 2, 1200n],
		["-3.07", 2, -307n],
		[" 0.00 ", 2, 0n],
		["1500", 0, 1500n],
		["1500.00", 0, 1500n],
		["12.500", 2, 1250n],
	])("%j with %d decimals is %d", (text, decimals, units) => {
		expect(minorUnitsOf(text, decimals)).toBe(units);
	});

	test.each([
		["12.505", 2],
		["1500.5", 0],
		["1,250.00", 2],
		["12,50", 2],
		["", 2],
		["abc", 2],
		["1e3", 2],
		["--1", 2],
	])("%j with %d decimals is not read", (text, decimals) => {
		expect(minorUnitsOf(text, decimals)).toBeUndefined();
	});
});

describe("reading a group's export from Splitwise", () => {
	test("an expense one person paid becomes that person's expense, with everyone's part", () => {
		const plan = readSplitwise(exportOf(["2026-01-05", "Cena", "Dining out", "90.00", "USD", "60.00", "-30.00", "-30.00"]), "USD");

		expect(plan).toEqual({
			people: ["Ana", "Beto", "Caro"],
			entries: [
				{
					kind: "expense",
					day: "2026-01-05",
					description: "Cena",
					category: "food",
					amount: 9000n,
					paidBy: 0,
					shares: [
						{ person: 0, amount: 3000n },
						{ person: 1, amount: 3000n },
						{ person: 2, amount: 3000n },
					],
				},
			],
			skipped: [],
		});
	});

	test("an expense paid entirely for others leaves the payer without a part", () => {
		const plan = readSplitwise(exportOf(["2026-01-05", "Regalo", "Gifts", "50.00", "USD", "0.00", "50.00", "-50.00"]), "USD");

		expect(plan?.entries).toEqual([
			{
				kind: "expense",
				day: "2026-01-05",
				description: "Regalo",
				category: "gifts",
				amount: 5000n,
				paidBy: 1,
				shares: [{ person: 2, amount: 5000n }],
			},
		]);
	});

	test.each(["Payment", "Pago", " payment "])("a row in the category %j between two people is a payment", (category) => {
		const plan = readSplitwise(exportOf(["2026-01-06", "Beto paid Ana", category, "30.00", "USD", "-30.00", "30.00", "0.00"]), "USD");

		expect(plan?.entries).toEqual([{ kind: "payment", day: "2026-01-06", amount: 3000n, from: 1, to: 0 }]);
	});

	test("the closing row with everyone's balance is left out without a word", () => {
		const plan = readSplitwise(
			exportOf(
				["2026-01-05", "Cena", "Dining out", "90.00", "USD", "60.00", "-30.00", "-30.00"],
				["2026-02-01", "Total balance", " ", " ", "USD", "60.00", "-30.00", "-30.00"],
			),
			"USD",
		);

		expect(plan?.entries).toHaveLength(1);
		expect(plan?.skipped).toEqual([]);
	});

	test.each([
		["in another currency", ["2026-01-05", "Taxi", "Taxi", "20.00", "EUR", "10.00", "-10.00", "0.00"], "other-currency"],
		["paid by two people", ["2026-01-05", "Hotel", "Hotel", "90.00", "USD", "30.00", "30.00", "-60.00"], "several-payers"],
		["where nobody is owed", ["2026-01-05", "Nada", "General", "10.00", "USD", "0.00", "0.00", "0.00"], "unreadable"],
		["whose columns do not cancel out", ["2026-01-05", "Raro", "General", "10.00", "USD", "10.00", "-4.00", "0.00"], "unreadable"],
		["whose payer is owed more than it cost", ["2026-01-05", "Raro", "General", "10.00", "USD", "20.00", "-20.00", "0.00"], "unreadable"],
		["with a date that is not one", ["05/01/2026", "Cena", "General", "10.00", "USD", "5.00", "-5.00", "0.00"], "unreadable"],
		["with a cost that is not an amount", ["2026-01-05", "Cena", "General", "diez", "USD", "5.00", "-5.00", "0.00"], "unreadable"],
		["with a column missing", ["2026-01-05", "Cena", "General", "10.00", "USD", "5.00", "-5.00"], "unreadable"],
		["with more decimals than the currency has", ["2026-01-05", "Cena", "General", "10.005", "USD", "5.005", "-5.005", "0.00"], "unreadable"],
		["with no description", ["2026-01-05", "  ", "General", "10.00", "USD", "5.00", "-5.00", "0.00"], "unreadable"],
	] as const)("a row %s is left out, by its line", (_case, row, reason) => {
		const plan = readSplitwise(exportOf(["2026-01-04", "Antes", "General", "10.00", "USD", "5.00", "-5.00", "0.00"], row), "USD");

		expect(plan?.entries).toHaveLength(1);
		expect(plan?.skipped).toEqual([{ line: 3, description: row[1].trim(), reason }]);
	});

	test.each([
		["Groceries", "groceries"],
		["Dining out", "food"],
		["Liquor", "drinks"],
		["Taxi", "transport"],
		["Car", "transport"],
		["Childcare", "services"],
		["Medical expenses", "health"],
		["Rent", "rent"],
		["Parents", "other"],
		["Electricity", "utilities"],
		["Games", "fun"],
		["General", "other"],
		["", "other"],
	])("the category %j becomes %s", (category, expected) => {
		const plan = readSplitwise(exportOf(["2026-01-05", "Algo", category, "10.00", "USD", "5.00", "-5.00", "0.00"]), "USD");

		expect(plan?.entries[0]).toMatchObject({ kind: "expense", category: expected });
	});

	test("a currency without decimals reads whole amounts", () => {
		const plan = readSplitwise(exportOf(["2026-01-05", "Asado", "General", "9000", "CLP", "6000", "-3000", "-3000"]), "CLP");

		expect(plan?.entries[0]).toMatchObject({ amount: 9000n });
	});

	test("a description longer than the app takes is cut to fit", () => {
		const plan = readSplitwise(exportOf(["2026-01-05", "x".repeat(300), "General", "10.00", "USD", "5.00", "-5.00", "0.00"]), "USD");

		expect(plan?.entries[0]).toMatchObject({ description: "x".repeat(120) });
	});

	test.each([
		["text that is no table", "hello"],
		["a table with no people", "Date,Description,Category,Cost,Currency\n2026-01-05,Cena,General,10.00,USD"],
		["two people with the same name", "Date,Description,Category,Cost,Currency,Ana,Ana"],
		["a person with no name", "Date,Description,Category,Cost,Currency,Ana, "],
		["nothing", ""],
	])("%s is not an export", (_case, text) => {
		expect(readSplitwise(text, "USD")).toBeUndefined();
	});
});

describe("the calls that bring a file into a group", () => {
	const plan = readSplitwise(
		exportOf(
			["2026-01-06", "Beto paid Ana", "Payment", "30.00", "USD", "-30.00", "30.00", "0.00"],
			["2026-01-05", "Cena", "Dining out", "90.00", "USD", "60.00", "-30.00", "-30.00"],
		),
		"USD",
	);

	if (!plan) {
		throw new Error("The test's export was not read.");
	}

	test("are in the order things happened, each a valid input naming its own operation", () => {
		const calls = importCalls(plan, "group-1", ["m-ana", "m-beto", "m-caro"], ["operation-payment", "operation-expense"]);

		expect(calls).toEqual([
			{
				name: "expenses/add",
				input: {
					operationId: "operation-expense",
					groupId: "group-1",
					expense: {
						description: "Cena",
						amount: "9000",
						original: null,
						paidBy: "m-ana",
						day: "2026-01-05",
						split: {
							kind: "exact",
							entries: [
								{ member: "m-ana", amount: "3000" },
								{ member: "m-beto", amount: "3000" },
								{ member: "m-caro", amount: "3000" },
							],
						},
						category: "food",
						note: null,
						repeats: null,
					},
					quiet: true,
				},
			},
			{
				name: "payments/add",
				input: {
					operationId: "operation-payment",
					groupId: "group-1",
					payment: { from: "m-beto", to: "m-ana", amount: "3000", day: "2026-01-06" },
					quiet: true,
				},
			},
		]);

		for (const call of calls ?? []) {
			expect(
				(call.name === "expenses/add" ? expenseInputSchema.safeParse(call.input.expense) : paymentInputSchema.safeParse(call.input.payment))
					.success,
			).toBe(true);
		}
	});

	test.each([
		["a person with no member", ["m-ana", undefined, "m-caro"], ["operation-1", "operation-2"]],
		["an entry with no operation", ["m-ana", "m-beto", "m-caro"], ["operation-1"]],
	])("%s yields no calls at all", (_case, members, operations) => {
		expect(importCalls(plan, "group-1", members, operations)).toBeUndefined();
	});
});
