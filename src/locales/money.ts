import type { Locale } from "./types";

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
 * Write an amount of money the way a language does, wherever it is read: on a screen, in a notification.
 *
 * @param minorUnits - The amount, in digits, possibly negative.
 * @param currency - The code of its currency, such as "ARS".
 * @param decimals - How many decimals that currency writes.
 * @param locale - The reader's language.
 * @returns The amount, such as "$ 1.234,50".
 */
export function formatAmount(minorUnits: string, currency: string, decimals: number, locale: Locale): string {
	return new Intl.NumberFormat(locale, {
		style: "currency",
		currency,
		currencyDisplay: "narrowSymbol",
		minimumFractionDigits: decimals,
		maximumFractionDigits: decimals,
	}).format(toDecimal(minorUnits, decimals));
}
