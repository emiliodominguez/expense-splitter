import type { Locale } from "#locales/types";

/**
 * Today where the person is, as `YYYY-MM-DD`.
 *
 * @returns The day.
 */
export function today(): string {
	const now = new Date();

	return [String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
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
