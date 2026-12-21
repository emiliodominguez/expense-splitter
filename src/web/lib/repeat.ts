import { cadences, type ExpenseDto, type RepeatDto } from "#contracts/groups";

/**
 * What a person can choose about an expense coming back: never, or one of the ways it can.
 */
export const repeatChoices = ["never", ...cadences] as const;

export type RepeatChoice = (typeof repeatChoices)[number];

/**
 * What the form shows for an expense as it is written down.
 *
 * @param expense - The expense being changed; none when writing a new one.
 * @returns The choice.
 */
export function repeatChoiceOf(expense: Pick<ExpenseDto, "repeats"> | undefined): RepeatChoice {
	return expense?.repeats?.cadence ?? "never";
}

/**
 * How an expense comes back, from what a person chose. A monthly one comes back on the day of the month it is dated;
 * one already written down keeps its day while its date is left alone, so rent on the 31st that fell on 28 February
 * stays on the 31st.
 *
 * @param choice - What the person chose.
 * @param day - The date of the expense, as `YYYY-MM-DD`.
 * @param written - The expense being changed; none when writing a new one.
 * @returns What to send: nothing when it never comes back, or when the date cannot be read.
 */
export function repeatFor(choice: RepeatChoice, day: string, written: Pick<ExpenseDto, "day" | "repeats"> | undefined): RepeatDto | null {
	if (choice === "never") {
		return null;
	}

	if (choice === "weekly") {
		return { cadence: "weekly" };
	}

	if (written?.repeats?.cadence === "monthly" && written.day === day) {
		return written.repeats;
	}

	const dayOfMonth = /^\d{4}-\d{2}-(?<date>\d{2})$/u.exec(day)?.groups?.["date"];

	return dayOfMonth === undefined ? null : { cadence: "monthly", dayOfMonth: Number(dayOfMonth) };
}
