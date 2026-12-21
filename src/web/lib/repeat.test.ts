import { describe, expect, test } from "vitest";

import { repeatChoiceOf, repeatFor } from "./repeat";

describe("how an expense comes back, from what a person chose", () => {
	test("never is nothing to send", () => {
		expect(repeatFor("never", "2027-01-31", { day: "2027-01-31", repeats: { cadence: "weekly" } })).toBeNull();
	});

	test("weekly carries no day", () => {
		expect(repeatFor("weekly", "2027-01-31", undefined)).toEqual({ cadence: "weekly" });
	});

	test("monthly comes back on the day of the month the expense is dated", () => {
		expect(repeatFor("monthly", "2027-01-31", undefined)).toEqual({ cadence: "monthly", dayOfMonth: 31 });
		expect(repeatFor("monthly", "2027-02-05", undefined)).toEqual({ cadence: "monthly", dayOfMonth: 5 });
	});

	test("one written down keeps its day while its date is left alone", () => {
		const rent = { day: "2027-02-28", repeats: { cadence: "monthly", dayOfMonth: 31 } } as const;

		expect(repeatFor("monthly", "2027-02-28", rent)).toEqual({ cadence: "monthly", dayOfMonth: 31 });
	});

	test("moving its date moves the day it comes back on", () => {
		const rent = { day: "2027-02-28", repeats: { cadence: "monthly", dayOfMonth: 31 } } as const;

		expect(repeatFor("monthly", "2027-02-10", rent)).toEqual({ cadence: "monthly", dayOfMonth: 10 });
	});

	test("one that came back weekly and now comes back monthly takes the day it is dated", () => {
		expect(repeatFor("monthly", "2027-02-28", { day: "2027-02-28", repeats: { cadence: "weekly" } })).toEqual({
			cadence: "monthly",
			dayOfMonth: 28,
		});
	});

	test("a date that cannot be read sends nothing, and the date is what gets refused", () => {
		expect(repeatFor("monthly", "", undefined)).toBeNull();
	});
});

describe("what the form shows", () => {
	test("never for a new expense and for one that does not come back", () => {
		expect(repeatChoiceOf(undefined)).toBe("never");
		expect(repeatChoiceOf({ repeats: null })).toBe("never");
	});

	test("the way one comes back", () => {
		expect(repeatChoiceOf({ repeats: { cadence: "monthly", dayOfMonth: 3 } })).toBe("monthly");
	});
});
