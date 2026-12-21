import type { Locale } from "#locales/types";

/**
 * Today where the person is, as `YYYY-MM-DD`.
 *
 * @returns The day.
 */
export function today(): string {
	return dayOf(new Date().toISOString());
}

/**
 * The calendar day a moment falls on where the person is.
 *
 * @param moment - The moment, as ISO 8601 text.
 * @returns The day as `YYYY-MM-DD`.
 */
export function dayOf(moment: string): string {
	const at = new Date(moment);

	return [String(at.getFullYear()), String(at.getMonth() + 1).padStart(2, "0"), String(at.getDate()).padStart(2, "0")].join("-");
}

/**
 * Show a calendar day the way the reader's language writes dates, leaving the year out when it is this one.
 *
 * @param day - The day as `YYYY-MM-DD`.
 * @param locale - The reader's language.
 * @returns The date, such as "15 ene".
 */
export function formatDay(day: string, locale: Locale): string {
	const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
	const sameYear = year === new Date().getFullYear();

	return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) }).format(
		new Date(year, month - 1, date),
	);
}
