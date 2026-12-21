import { describe, expect, test } from "vitest";

import { type GroupDto, groupSchema } from "#contracts/groups";
import { createTranslator } from "#locales/translator";

import { askText } from "./ask";

/**
 * A group where Beto owes Ana.
 *
 * @param paymentAlias - Where Ana wants to be paid, when she said.
 * @returns The group.
 */
function groupOf(paymentAlias: string | null): GroupDto {
	return groupSchema.parse({
		id: "group-1",
		name: "Bariloche",
		currency: "ARS",
		occasion: "trip",
		budget: null,
		inviteToken: "token",
		me: "ana",
		members: [
			{ id: "ana", name: "Ana", hasAccount: true, avatar: null, paymentAlias, balance: "123450" },
			{ id: "beto", name: "Beto", hasAccount: false, avatar: null, paymentAlias: null, balance: "-123450" },
		],
		expenses: [],
		payments: [],
		transfers: [{ from: "beto", to: "ana", amount: "123450" }],
	});
}

describe("asking for what one is owed", () => {
	const transfer = { from: "beto", to: "ana", amount: "123450" };
	const link = "https://app.example/groups/group-1";

	test("says who owes what for which group, where to pay, and the way back", () => {
		const lines = askText(createTranslator("en"), "en", groupOf("ana.banco"), transfer, link).split("\n");

		expect(lines).toHaveLength(3);
		expect(lines[0]).toContain("Beto");
		expect(lines[0]).toContain("1,234.50");
		expect(lines[0]).toContain("Bariloche");
		expect(lines[1]).toContain("ana.banco");
		expect(lines[2]).toBe(link);
	});

	test("says nothing about where to pay when the person has not said", () => {
		const lines = askText(createTranslator("es-AR"), "es-AR", groupOf(null), transfer, link).split("\n");

		expect(lines).toHaveLength(2);
		expect(lines[0]).toContain("1.234,50");
		expect(lines[1]).toBe(link);
	});
});
