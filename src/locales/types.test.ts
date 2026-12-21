import { describe, expect, test } from "vitest";

import { createTranslator } from "./translator";
import { resolveLocale } from "./types";

describe("resolveLocale", () => {
	test.each([
		[["es-AR"], "es-AR"],
		[["es-MX", "en"], "es-AR"],
		[["pt-PT"], "pt-BR"],
		[["en-GB"], "en"],
		[["fr", "pt"], "pt-BR"],
		[["de", "ja"], "es-AR"],
		[[], "es-AR"],
	])("%j reads %s", (preferred, expected) => {
		expect(resolveLocale(preferred)).toBe(expected);
	});
});

describe("translator", () => {
	test("fills placeholders", () => {
		expect(createTranslator("en")("account.open", { name: "Ana" })).toBe("Your account, Ana");
	});

	test("leaves a placeholder nobody filled", () => {
		expect(createTranslator("en")("account.open")).toBe("Your account, {name}");
	});
});
