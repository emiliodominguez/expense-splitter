import { describe, expect, test } from "vitest";

import type { Lookup } from "#core/shared/domain/lookup";

import { type CalendarDay, toCalendarDay } from "./money";
import { dayOf, dueDays, isOnSchedule, maxCatchUp, nextDay, type Repeat } from "./repeat";

/**
 * A day a test knows exists.
 *
 * @param text - The day as `YYYY-MM-DD`.
 * @returns The day.
 */
function day(text: string): CalendarDay {
	const parsed = toCalendarDay(text);

	if (!parsed.ok) {
		throw new Error(`${text} is not a day.`);
	}

	return parsed.value;
}

/**
 * What a lookup found, as plain text, or nothing.
 *
 * @param lookup - The lookup.
 * @returns The day, or undefined.
 */
function textOf(lookup: Lookup<CalendarDay>): string | undefined {
	return lookup.found ? lookup.value : undefined;
}

const weekly: Repeat = { cadence: "weekly" };

/**
 * An expense that comes back every month on a day.
 *
 * @param dayOfMonth - The day of the month.
 * @returns The repeat.
 */
function monthly(dayOfMonth: number): Repeat {
	return { cadence: "monthly", dayOfMonth };
}

describe("when an expense comes back next", () => {
	test.each([
		["2027-01-15", "2027-01-22"],
		["2027-01-29", "2027-02-05"],
		["2027-12-28", "2028-01-04"],
		["2028-02-25", "2028-03-03"],
	])("weekly, %s comes back on %s", (from, next) => {
		expect(textOf(nextDay(weekly, day(from)))).toBe(next);
	});

	test.each([
		[1, "2027-01-01", "2027-02-01"],
		[15, "2027-12-15", "2028-01-15"],
		[31, "2027-01-31", "2027-02-28"],
		[31, "2027-02-28", "2027-03-31"],
		[31, "2027-03-31", "2027-04-30"],
		[30, "2028-01-30", "2028-02-29"],
		[29, "2027-01-29", "2027-02-28"],
		[29, "2027-02-28", "2027-03-29"],
	])("monthly on the %i, %s comes back on %s", (dayOfMonth, from, next) => {
		expect(textOf(nextDay(monthly(dayOfMonth), day(from)))).toBe(next);
	});

	test("there is no next day beyond the days the app keeps", () => {
		expect(nextDay(weekly, day("2100-12-28")).found).toBe(false);
		expect(nextDay(monthly(15), day("2100-12-15")).found).toBe(false);
	});
});

describe("the day a repeating expense can be dated", () => {
	test("a weekly one is dated any day", () => {
		expect(isOnSchedule(weekly, day("2027-02-28"))).toBe(true);
	});

	test.each([
		[15, "2027-01-15", true],
		[15, "2027-01-16", false],
		[31, "2027-02-28", true],
		[31, "2028-02-29", true],
		[31, "2028-02-28", false],
		[31, "2027-04-30", true],
		[30, "2027-03-31", false],
		[0, "2027-01-01", false],
		[32, "2027-01-31", false],
		[1.5, "2027-01-01", false],
		[30.5, "2027-02-28", false],
	])("monthly on the %s, dated %s: %s", (dayOfMonth, dated, expected) => {
		expect(isOnSchedule(monthly(dayOfMonth), day(dated))).toBe(expected);
	});

	test("every day a monthly one comes back on is a day it can be dated", () => {
		for (const dayOfMonth of [1, 28, 29, 30, 31]) {
			let current = day(`2027-01-${String(dayOfMonth).padStart(2, "0")}`);

			for (let month = 0; month < 30; month += 1) {
				const next = nextDay(monthly(dayOfMonth), current);

				if (!next.found) {
					throw new Error("A day within the app's years has no next one.");
				}

				expect(isOnSchedule(monthly(dayOfMonth), next.value)).toBe(true);
				current = next.value;
			}
		}
	});
});

describe("what is due by today", () => {
	test("nothing while the next day is still ahead", () => {
		expect(dueDays(weekly, day("2027-01-15"), day("2027-01-21"))).toEqual([]);
		expect(dueDays(monthly(15), day("2027-01-15"), day("2027-02-14"))).toEqual([]);
	});

	test("the day itself is due", () => {
		expect(dueDays(weekly, day("2027-01-15"), day("2027-01-22"))).toEqual(["2027-01-22"]);
	});

	test("every day missed, oldest first, and never the one it is dated now", () => {
		expect(dueDays(monthly(31), day("2027-01-31"), day("2027-05-01"))).toEqual(["2027-02-28", "2027-03-31", "2027-04-30"]);
	});

	test("a long absence is caught up a bounded number at a time", () => {
		const due = dueDays(weekly, day("2020-01-01"), day("2027-01-01"));

		expect(due).toHaveLength(maxCatchUp);
		expect(due[0]).toBe("2020-01-08");
	});
});

describe("the day an instant falls on", () => {
	test("is the day in universal time", () => {
		expect(textOf(dayOf(new Date("2027-03-01T23:59:59.999Z")))).toBe("2027-03-01");
		expect(textOf(dayOf(new Date("2027-03-02T00:00:00.000Z")))).toBe("2027-03-02");
	});

	test("is nothing outside the days the app keeps", () => {
		expect(dayOf(new Date("1999-12-31T12:00:00.000Z")).found).toBe(false);
	});
});
