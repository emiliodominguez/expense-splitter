import { type Currency, currencyDecimals, type GroupDto } from "#contracts/groups";
import type { Locale } from "#locales/types";

import { amountToInput } from "./money";

/**
 * How many decimals a rate is read with: enough that a weak currency priced in a strong one keeps its meaning.
 */
export const rateDecimals = 8;

/**
 * What an amount paid in one currency cost in another, at a rate, to the nearest minor unit.
 *
 * @param paid - The amount paid, in minor units of its currency.
 * @param from - The currency it was paid in.
 * @param to - The currency it is turned into.
 * @param rate - How much of `to` one unit of `from` is worth, as digits with `rateDecimals` decimals.
 * @returns The cost in minor units of `to`, or undefined when it rounds to nothing.
 */
export function costOf(paid: string, from: Currency, to: Currency, rate: string): string | undefined {
	const scale = 10n ** BigInt(currencyDecimals[from] + rateDecimals);
	const cost = (BigInt(paid) * BigInt(rate) * 10n ** BigInt(currencyDecimals[to]) + scale / 2n) / scale;

	return cost > 0n ? String(cost) : undefined;
}

/**
 * The rate an expense was written down at: what one unit of the currency it was paid in cost in the other.
 *
 * @param cost - What it cost, in minor units of `to`.
 * @param paid - What was paid, in minor units of `from`; more than zero.
 * @param from - The currency it was paid in.
 * @param to - The currency of the cost.
 * @returns The rate, as digits with `rateDecimals` decimals.
 */
export function rateOf(cost: string, paid: string, from: Currency, to: Currency): string {
	const divisor = BigInt(paid) * 10n ** BigInt(currencyDecimals[to]);

	return String((BigInt(cost) * 10n ** BigInt(currencyDecimals[from] + rateDecimals) + divisor / 2n) / divisor);
}

/**
 * The rate the group last used for a currency, to start the next expense in it from.
 *
 * @param group - The group.
 * @param currency - The currency.
 * @returns The rate, or undefined when the group never paid in it.
 */
export function lastRate(group: GroupDto, currency: Currency): string | undefined {
	// Expenses come newest first.
	for (const expense of group.expenses) {
		if (expense.original?.currency === currency) {
			return rateOf(expense.amount, expense.original.amount, currency, group.currency);
		}
	}

	return undefined;
}

/**
 * A rate as a person would type it: without the zeros that say nothing.
 *
 * @param rate - The rate, as digits with `rateDecimals` decimals.
 * @param locale - The language of the person typing.
 * @returns The text, such as "1450,5".
 */
export function rateToInput(rate: string, locale: Locale): string {
	return amountToInput(rate, rateDecimals, locale).replace(/0+$/u, "").replace(/\D$/u, "");
}
