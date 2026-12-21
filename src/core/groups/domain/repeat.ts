import { absent, found, type Lookup } from "#core/shared/domain/lookup";

import { type CalendarDay, toCalendarDay } from "./money";

/**
 * How often an expense comes back.
 */
export const cadences = ["weekly", "monthly"] as const;

export type Cadence = (typeof cadences)[number];

/**
 * An expense that comes back: every week on the same weekday, or every month on a day of the month. A month too short
 * for that day has it on its last one, and the month after is back on the day: rent on the 31st is due on 28 February
 * and on 31 March.
 */
export type Repeat = { readonly cadence: "weekly" } | { readonly cadence: "monthly"; readonly dayOfMonth: number };

const millisecondsPerDay = 86_400_000;
const daysPerWeek = 7;
const longestMonth = 31;

/**
 * A day as the instant it starts, in universal time.
 *
 * @param day - The day.
 * @returns The instant.
 */
function startOf(day: CalendarDay): Date {
	return new Date(`${day}T00:00:00.000Z`);
}

/**
 * The day an instant falls on, in universal time.
 *
 * @param instant - The instant.
 * @returns The day, or nothing when it is beyond the days the app keeps.
 */
export function dayOf(instant: Date): Lookup<CalendarDay> {
	const day = toCalendarDay(instant.toISOString().slice(0, "YYYY-MM-DD".length));

	return day.ok ? found(day.value) : absent;
}

/**
 * The last day a month has.
 *
 * @param year - The year.
 * @param month - The month, from zero.
 * @returns 28 to 31.
 */
function lengthOf(year: number, month: number): number {
	return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

/**
 * Whether a repeating expense can be dated a day: a weekly one any day, a monthly one only its day of the month, or the
 * month's last day when the month is too short for it.
 *
 * @param repeat - How it comes back.
 * @param day - The day it is dated.
 * @returns True when the two agree.
 */
export function isOnSchedule(repeat: Repeat, day: CalendarDay): boolean {
	if (repeat.cadence === "weekly") {
		return true;
	}

	const start = startOf(day);

	return (
		Number.isInteger(repeat.dayOfMonth) &&
		repeat.dayOfMonth >= 1 &&
		repeat.dayOfMonth <= longestMonth &&
		start.getUTCDate() === Math.min(repeat.dayOfMonth, lengthOf(start.getUTCFullYear(), start.getUTCMonth()))
	);
}

/**
 * When a repeating expense comes back next.
 *
 * @param repeat - How it comes back.
 * @param day - The day it is dated now.
 * @returns The next day, or nothing when that is beyond the days the app keeps.
 */
export function nextDay(repeat: Repeat, day: CalendarDay): Lookup<CalendarDay> {
	const start = startOf(day);

	if (repeat.cadence === "weekly") {
		return dayOf(new Date(start.getTime() + daysPerWeek * millisecondsPerDay));
	}

	const year = start.getUTCFullYear();
	const month = start.getUTCMonth() + 1;

	return dayOf(new Date(Date.UTC(year, month, Math.min(repeat.dayOfMonth, lengthOf(year, month)))));
}

/**
 * Most times one expense comes back in one go, when the server was away for a long while: what is still due after that
 * comes back on the next go. It is also how far back an expense that comes back may start: one that would be due this
 * many times already is refused, so a mistyped year never floods a group.
 */
export const maxCatchUp = 24;

/**
 * The days a repeating expense is due again, up to today.
 *
 * @param repeat - How it comes back.
 * @param day - The day it is dated now.
 * @param today - Today.
 * @returns The days, oldest first; none when the next one is still ahead.
 */
export function dueDays(repeat: Repeat, day: CalendarDay, today: CalendarDay): readonly CalendarDay[] {
	const days: CalendarDay[] = [];
	let next = nextDay(repeat, day);

	while (next.found && next.value <= today && days.length < maxCatchUp) {
		days.push(next.value);
		next = nextDay(repeat, next.value);
	}

	return days;
}
