import { describe, expect, test } from "vitest";

import type { SplitDto } from "#contracts/groups";

import { newSplitForm, readSplit, splitFormOf } from "./split";

const members = ["ana", "beto", "caro"];

describe("readSplit", () => {
	test("a new expense is shared equally by everyone", () => {
		expect(readSplit(newSplitForm(members), members, "3000", 2, "es-AR")).toEqual({
			kind: "ready",
			beyond: 0n,
			split: { kind: "equal", members },
		});
	});

	test("nobody sharing is not a split", () => {
		expect(readSplit({ ...newSplitForm(members), included: [] }, members, "3000", 2, "es-AR")).toEqual({ kind: "nobody" });
		expect(readSplit({ ...newSplitForm(members), mode: "exact" }, members, "3000", 2, "es-AR")).toEqual({ kind: "nobody" });
	});

	test("exact amounts must add up to the expense", () => {
		const form = { ...newSplitForm(members), mode: "exact" as const, exact: { ana: "10", beto: "15,50" } };

		expect(readSplit(form, members, "2550", 2, "es-AR")).toEqual({
			kind: "ready",
			beyond: 0n,
			split: {
				kind: "exact",
				entries: [
					{ member: "ana", amount: "1000" },
					{ member: "beto", amount: "1550" },
				],
			},
		});

		expect(readSplit(form, members, "3000", 2, "es-AR")).toEqual({ kind: "off", remaining: 450n });
		expect(readSplit(form, members, "2000", 2, "es-AR")).toEqual({ kind: "off", remaining: -550n });
	});

	test("percentages must add up to a hundred", () => {
		const form = { ...newSplitForm(members), mode: "percent" as const, percent: { ana: "33,34", beto: "33,33", caro: "33,33" } };

		expect(readSplit(form, members, "1000", 2, "es-AR")).toEqual({
			kind: "ready",
			beyond: 0n,
			split: {
				kind: "percent",
				entries: [
					{ member: "ana", basisPoints: 3334 },
					{ member: "beto", basisPoints: 3333 },
					{ member: "caro", basisPoints: 3333 },
				],
			},
		});

		expect(readSplit({ ...form, percent: { ana: "60" } }, members, "1000", 2, "es-AR")).toEqual({ kind: "off", remaining: 4000n });
	});

	test("parts are whole numbers, and blanks and zeros leave a person out", () => {
		const form = { ...newSplitForm(members), mode: "shares" as const, shares: { ana: "2", beto: "0", caro: " " } };

		expect(readSplit(form, members, "1000", 2, "es-AR")).toEqual({
			kind: "ready",
			beyond: 0n,
			split: { kind: "shares", entries: [{ member: "ana", parts: 2 }] },
		});

		expect(readSplit({ ...form, shares: { ana: "1,5" } }, members, "1000", 2, "es-AR")).toEqual({ kind: "unreadable" });
	});

	test("an entry for someone no longer in the group is ignored", () => {
		const form = { ...newSplitForm(members), mode: "shares" as const, shares: { ana: "1", gone: "5" } };

		expect(readSplit(form, members, "1000", 2, "es-AR")).toEqual({
			kind: "ready",
			beyond: 0n,
			split: { kind: "shares", entries: [{ member: "ana", parts: 1 }] },
		});
	});
});

describe("splitFormOf", () => {
	test.each<[SplitDto]>([
		[{ kind: "equal", members: ["ana", "caro"] }],
		[
			{
				kind: "exact",
				entries: [
					{ member: "ana", amount: "1000" },
					{ member: "beto", amount: "5" },
				],
			},
		],
		[
			{
				kind: "percent",
				entries: [
					{ member: "ana", basisPoints: 2550 },
					{ member: "beto", basisPoints: 7450 },
				],
			},
		],
		[
			{
				kind: "shares",
				entries: [
					{ member: "ana", parts: 2 },
					{ member: "caro", parts: 1 },
				],
			},
		],
	])("editing a split and saving it untouched keeps it: %j", (split) => {
		for (const locale of ["es-AR", "en"] as const) {
			expect(readSplit(splitFormOf(split, members, 2, locale), members, "1005", 2, locale)).toEqual({ kind: "ready", beyond: 0n, split });
		}
	});
});

describe("a bill, line by line", () => {
	const bill = {
		...newSplitForm(members),
		mode: "items" as const,
		items: [
			{ key: "a", name: "Pizza", amount: "30", members: ["ana", "beto", "caro"] },
			{ key: "b", name: "Wine", amount: "12,50", members: ["beto"] },
		],
	};

	test("is ready when every line has a name, a cost and someone who had it, and says what the expense cost beyond its lines", () => {
		expect(readSplit(bill, members, "5000", 2, "es-AR")).toEqual({
			kind: "ready",
			beyond: 750n,
			split: {
				kind: "items",
				items: [
					{ name: "Pizza", amount: "3000", members: ["ana", "beto", "caro"] },
					{ name: "Wine", amount: "1250", members: ["beto"] },
				],
			},
		});

		expect(readSplit(bill, members, "4250", 2, "es-AR")).toMatchObject({ kind: "ready", beyond: 0n });
	});

	test("cannot cost less than its lines", () => {
		expect(readSplit(bill, members, "4000", 2, "es-AR")).toEqual({ kind: "off", remaining: -250n });
	});

	test("with no lines there is nothing to divide", () => {
		expect(readSplit({ ...bill, items: [] }, members, "5000", 2, "es-AR")).toEqual({ kind: "nobody" });
	});

	test.each([
		["no name", { name: "  " }],
		["no cost", { amount: "" }],
		["a cost of nothing", { amount: "0" }],
		["nobody who had it", { members: [] }],
		["only someone who is no longer in the group", { members: ["dani"] }],
	])("a line with %s is not finished", (_why, change) => {
		const items = [{ key: "a", name: "Pizza", amount: "30", members: ["ana"], ...change }];

		expect(readSplit({ ...bill, items }, members, "5000", 2, "es-AR")).toEqual({ kind: "incomplete" });
	});

	test("a cost that is not a number is said so", () => {
		const items = [{ key: "a", name: "Pizza", amount: "abc", members: ["ana"] }];

		expect(readSplit({ ...bill, items }, members, "5000", 2, "es-AR")).toEqual({ kind: "unreadable" });
	});

	test("someone who left the group no longer had their part of a line", () => {
		const items = [{ key: "a", name: "Pizza", amount: "30", members: ["ana", "dani"] }];

		expect(readSplit({ ...bill, items }, members, "3000", 2, "es-AR")).toMatchObject({
			kind: "ready",
			split: { kind: "items", items: [{ name: "Pizza", amount: "3000", members: ["ana"] }] },
		});
	});

	test("a written bill opens as it was written", () => {
		const split: SplitDto = { kind: "items", items: [{ name: "Pizza", amount: "3000", members: ["ana", "beto"] }] };
		const form = splitFormOf(split, members, 2, "es-AR");

		expect(form.mode).toBe("items");
		expect(form.items).toEqual([{ key: "written-0", name: "Pizza", amount: "30,00", members: ["ana", "beto"] }]);
		expect(readSplit(form, members, "3300", 2, "es-AR")).toEqual({ kind: "ready", beyond: 300n, split });
	});
});
