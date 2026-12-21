import { describe, expect, test } from "vitest";

import { amountToInput, formatMoney, magnitude, parseAmount, parsePositiveAmount, standing } from "./money";

describe("parseAmount", () => {
	test.each([
		["12", "es-AR", "1200"],
		["12,5", "es-AR", "1250"],
		["12.50", "es-AR", "1250"],
		["1.500", "es-AR", "150000"],
		["1.234,5", "es-AR", "123450"],
		["1.234.567,89", "es-AR", "123456789"],
		["1 234,50", "es-AR", "123450"],
		["12.5", "en", "1250"],
		["12,50", "en", "1250"],
		["1,500", "en", "150000"],
		["1,234.56", "en", "123456"],
		["0,07", "pt-BR", "7"],
		["007", "en", "700"],
		["12,", "en", "1200"],
	] as const)("%s typed in %s is %s minor units", (text, locale, expected) => {
		expect(parseAmount(text, 2, locale)).toBe(expected);
	});

	test.each([
		["", "es-AR"],
		["abc", "es-AR"],
		["-5", "es-AR"],
		["1,234", "es-AR"],
		["1.500", "en"],
		["1,2,3", "en"],
		["1e3", "en"],
		["1234567890123", "en"],
	] as const)("%j typed in %s is not an amount", (text, locale) => {
		expect(parseAmount(text, 2, locale)).toBeUndefined();
	});

	test("a currency without decimals takes none", () => {
		expect(parseAmount("1.500", 0, "es-AR")).toBe("1500");
		expect(parseAmount("1500,5", 0, "es-AR")).toBeUndefined();
	});
});

describe("parsePositiveAmount", () => {
	test("an amount a form sends is more than nothing", () => {
		expect(parsePositiveAmount("0", 2, "en")).toBeUndefined();
		expect(parsePositiveAmount("0,00", 2, "es-AR")).toBeUndefined();
		expect(parsePositiveAmount("nothing", 2, "en")).toBeUndefined();
		expect(parsePositiveAmount("0.01", 2, "en")).toBe("1");
	});
});

describe("showing amounts", () => {
	test("money is written the reader's way, without rounding", () => {
		expect(formatMoney("123450", "ARS", "es-AR").replaceAll(/\s/gu, " ")).toBe("$ 1.234,50");
		expect(formatMoney("-123450", "USD", "en")).toBe("-$1,234.50");
		expect(formatMoney("999999999999", "USD", "en")).toBe("$9,999,999,999.99");
		expect(formatMoney("5", "USD", "en")).toBe("$0.05");
	});

	test("an amount goes back into a field as it would be typed", () => {
		expect(amountToInput("123450", 2, "es-AR")).toBe("1234,50");
		expect(amountToInput("7", 2, "en")).toBe("0.07");
		expect(amountToInput("1500", 0, "es-AR")).toBe("1500");
	});

	test("what was shown reads back as the same amount", () => {
		for (const amount of ["1", "99", "100", "123456789", "999999999999"]) {
			expect(parseAmount(amountToInput(amount, 2, "es-AR"), 2, "es-AR")).toBe(amount);
			expect(parseAmount(amountToInput(amount, 2, "en"), 2, "en")).toBe(amount);
		}
	});

	test("an amount has a direction and a size", () => {
		expect([standing("150"), standing("-150"), standing("0"), standing("-0")]).toEqual(["owed", "owes", "even", "even"]);
		expect([magnitude("-150"), magnitude("150")]).toEqual(["150", "150"]);
	});
});
