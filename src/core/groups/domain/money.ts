import { type Opaque, opaqueInteger, opaqueText } from "#core/shared/domain/opaque";
import { fail, type Result, succeed } from "#core/shared/domain/result";

/**
 * Money that changed hands: a whole number of minor units (cents), more than zero and small enough that any sum of them
 * stays exact everywhere it travels.
 */
export type Amount = Opaque<bigint, "Amount">;

/**
 * The largest single amount: ten digits before the decimals of a two-decimal currency.
 */
export const maxAmount = 999_999_999_999n;

/**
 * Check that a number of minor units can be an amount.
 *
 * @param minorUnits - The number.
 * @returns The amount, or the failure when it is zero, negative or too large.
 */
export function toAmount(minorUnits: bigint): Result<Amount, { readonly kind: "invalid-amount" }> {
	return minorUnits > 0n && minorUnits <= maxAmount ? succeed(opaqueInteger<Amount>(minorUnits)) : fail({ kind: "invalid-amount" });
}

/**
 * Currencies a group can keep its accounts in, with how many decimals each one writes.
 */
export const currencies = {
	ARS: 2,
	AUD: 2,
	BOB: 2,
	BRL: 2,
	CAD: 2,
	CHF: 2,
	CLP: 0,
	COP: 2,
	EUR: 2,
	GBP: 2,
	JPY: 0,
	MXN: 2,
	PEN: 2,
	PYG: 0,
	USD: 2,
	UYU: 2,
} as const;

export type CurrencyCode = keyof typeof currencies;

/**
 * A calendar day, as `YYYY-MM-DD`: when an expense happened for the people who shared it, wherever a server may be.
 */
export type CalendarDay = Opaque<string, "CalendarDay">;

/**
 * Check that text names a real day.
 *
 * @param text - A date as `YYYY-MM-DD`.
 * @returns The day, or the failure when the text is not a date that exists.
 */
export function toCalendarDay(text: string): Result<CalendarDay, { readonly kind: "invalid-date" }> {
	const parsed = /^\d{4}-\d{2}-\d{2}$/u.test(text) ? new Date(`${text}T00:00:00.000Z`) : new Date(Number.NaN);

	// A day that does not exist, like 30 February, either fails to parse or rolls over to another date.
	return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(text) && text >= "2000-01-01" && text <= "2100-12-31"
		? succeed(opaqueText<CalendarDay>(text))
		: fail({ kind: "invalid-date" });
}
