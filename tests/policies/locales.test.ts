import { describe, expect, test } from "vitest";

import { catalogMessages } from "#locales/translator";
import { locales } from "#locales/types";

/**
 * Placeholders of a message, sorted.
 *
 * @param message - Message template.
 * @returns Placeholder names.
 */
function placeholdersOf(message: string): string[] {
	return [...message.matchAll(/\{(\w+)\}/gu)].map((match) => match[1]!).toSorted();
}

const reference = catalogMessages("en");

describe.each(locales)("%s catalog", (locale) => {
	const messages = catalogMessages(locale);

	test("has exactly the keys English declares", () => {
		expect([...messages.keys()].toSorted()).toEqual([...reference.keys()].toSorted());
	});

	test("has no empty message", () => {
		for (const [key, message] of messages) {
			expect(message.trim(), key).not.toBe("");
		}
	});

	test("uses the same placeholders as English in every message", () => {
		for (const [key, message] of messages) {
			expect(new Set(placeholdersOf(message)), key).toEqual(new Set(placeholdersOf(reference.get(key) ?? "")));
		}
	});

	test("has as many plural forms as English in every message", () => {
		for (const [key, message] of messages) {
			expect(message.split("|").length, key).toBe((reference.get(key) ?? "").split("|").length);
		}
	});
});
