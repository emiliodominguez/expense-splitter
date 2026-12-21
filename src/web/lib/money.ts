import { type Currency, currencyDecimals } from "#contracts/groups";
import type { Locale } from "#locales/types";

/**
 * The mark a language writes between units and decimals.
 *
 * @param locale - The language.
 * @returns "," or ".".
 */
function decimalMark(locale: Locale): "," | "." {
	return new Intl.NumberFormat(locale).format(1.5).includes(",") ? "," : ".";
}

/**
 * Read an amount a person typed as a whole number of minor units. People write the same amount in many ways, so this
 * reads generously and never guesses silently: the language's own decimal mark is always a decimal mark; the other mark
 * groups thousands when it is followed by groups of exactly three digits, and otherwise is taken as the decimal mark it
 * was surely meant to be ("12.50" typed on a keypad in Spanish is twelve and a half, "1.500" is fifteen hundred).
 *
 * @param text - What was typed.
 * @param decimals - How many decimals the amount may have.
 * @param locale - The language of the person typing.
 * @returns The minor units in digits, or undefined when the text is not an amount.
 * @example
 * parseAmount("1.234,5", 2, "es-AR"); // "123450"
 */
export function parseAmount(text: string, decimals: number, locale: Locale): string | undefined {
	const mark = decimalMark(locale);
	const other = mark === "," ? "." : ",";
	const compact = text.replaceAll(/[\s'’\u00A0\u202F]/gu, "");
	const grouped = new RegExp(`^\\d{1,3}(?:[${other}]\\d{3})+(?:[${mark}]\\d*)?$`, "u");
	const plain = compact.includes(mark) || grouped.test(compact) ? compact.replaceAll(other, "") : compact.replaceAll(other, mark);
	const match = new RegExp(`^(\\d{1,12})(?:[${mark}](\\d{0,${decimals}}))?$`, "u").exec(plain);

	if (!match) {
		return undefined;
	}

	return String(BigInt((match[1] ?? "") + (match[2] ?? "").padEnd(decimals, "0")));
}

/**
 * Read an amount a form is about to send: one that is more than nothing.
 *
 * @param text - What was typed.
 * @param decimals - How many decimals the amount may have.
 * @param locale - The language of the person typing.
 * @returns The minor units in digits, or undefined when the text is not an amount or is zero.
 */
export function parsePositiveAmount(text: string, decimals: number, locale: Locale): string | undefined {
	const amount = parseAmount(text, decimals, locale);

	return amount === undefined || amount === "0" ? undefined : amount;
}

/**
 * Whether text is a number the way a formatter reads one exactly.
 *
 * @param text - Digits, with an optional sign and decimals.
 * @returns True when it is.
 */
function isDecimal(text: string): text is `${number}` {
	return /^-?\d+(?:\.\d+)?$/u.test(text);
}

/**
 * Write minor units as a decimal number in digits: "-123450" with two decimals is "-1234.50". Digits only, so nothing is
 * rounded.
 *
 * @param minorUnits - The amount, in digits, possibly negative.
 * @param decimals - How many decimals the currency writes.
 * @returns The decimal number.
 */
export function toDecimal(minorUnits: string, decimals: number): `${number}` {
	const negative = minorUnits.startsWith("-");
	const digits = (negative ? minorUnits.slice(1) : minorUnits).padStart(decimals + 1, "0");
	const whole = digits.slice(0, digits.length - decimals);
	const text = `${negative ? "-" : ""}${whole}${decimals > 0 ? `.${digits.slice(-decimals)}` : ""}`;

	if (!isDecimal(text)) {
		throw new TypeError("An amount is not written in digits.");
	}

	return text;
}

/**
 * Show an amount the way the reader's language writes money.
 *
 * @param minorUnits - The amount, in digits, possibly negative.
 * @param currency - Its currency.
 * @param locale - The reader's language.
 * @returns The amount, such as "$ 1.234,50".
 */
export function formatMoney(minorUnits: string, currency: Currency, locale: Locale): string {
	const decimals = currencyDecimals[currency];

	return new Intl.NumberFormat(locale, {
		style: "currency",
		currency,
		currencyDisplay: "narrowSymbol",
		minimumFractionDigits: decimals,
		maximumFractionDigits: decimals,
	}).format(toDecimal(minorUnits, decimals));
}

/**
 * Write an amount the way a person would type it into a field, to edit it.
 *
 * @param minorUnits - The amount, in digits.
 * @param decimals - How many decimals it has.
 * @param locale - The language of the person typing.
 * @returns The text, such as "1234,50".
 */
export function amountToInput(minorUnits: string, decimals: number, locale: Locale): string {
	return toDecimal(minorUnits, decimals).replace(".", decimalMark(locale));
}

/**
 * The amount without its sign.
 *
 * @param minorUnits - The amount, in digits, possibly negative.
 * @returns The same amount, never negative.
 */
export function magnitude(minorUnits: string): string {
	return minorUnits.startsWith("-") ? minorUnits.slice(1) : minorUnits;
}

/**
 * Which way an amount points: someone is owed it, owes it, or it is nothing.
 *
 * @param minorUnits - The amount, in digits, possibly negative.
 * @returns The direction.
 */
export function standing(minorUnits: string): "owed" | "owes" | "even" {
	if (/^-?0+$/u.test(minorUnits)) {
		return "even";
	}

	return minorUnits.startsWith("-") ? "owes" : "owed";
}
