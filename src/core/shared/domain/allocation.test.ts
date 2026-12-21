import { describe, expect, test } from "vitest";

import { allocate, toWeight, type Weight } from "./allocation";

/**
 * Weights from plain numbers known to be valid.
 *
 * @param values - Relative sizes, none negative.
 * @returns The weights.
 */
function weightsOf(values: readonly bigint[]): Weight[] {
	return values.map((value) => {
		const weight = toWeight(value);

		if (!weight.ok) {
			throw new Error(`Expected a weight, got ${weight.error.kind}`);
		}

		return weight.value;
	});
}

/**
 * Shares of a successful allocation.
 *
 * @param total - Amount to divide.
 * @param weights - Relative size of each part.
 * @returns The shares.
 */
function sharesOf(total: bigint, weights: readonly bigint[]): bigint[] {
	const result = allocate(total, weightsOf(weights));

	if (!result.ok) {
		throw new Error(`Expected shares, got ${result.error.kind}`);
	}

	return result.value;
}

const cases = [
	{ name: "1000 in thirds", total: 1000n, weights: [1n, 1n, 1n] },
	{ name: "one unit among four", total: 1n, weights: [1n, 1n, 1n, 1n] },
	{ name: "nothing", total: 0n, weights: [3n, 2n] },
	{ name: "a huge amount by primes", total: 999_999_999_999n, weights: [7n, 11n, 13n] },
	{ name: "100 by percentages", total: 100n, weights: [50n, 30n, 20n] },
	{ name: "101 with a zero weight", total: 101n, weights: [1n, 0n, 1n] },
	{ name: "a refund in thirds", total: -1000n, weights: [1n, 1n, 1n] },
	{ name: "17 by growing weights", total: 17n, weights: [1n, 2n, 3n, 4n, 5n, 6n, 7n] },
];

describe("toWeight", () => {
	test.each([0n, 1n, 10n ** 30n])("accepts %d", (value) => {
		expect(toWeight(value)).toEqual({ ok: true, value });
	});

	test("rejects a negative number", () => {
		expect(toWeight(-1n)).toEqual({ ok: false, error: { kind: "negative-weight" } });
	});
});

describe("allocate", () => {
	test.each(cases)("shares of $name add up to the amount", ({ total, weights }) => {
		const sum = sharesOf(total, weights).reduce((accumulated, share) => accumulated + share, 0n);

		expect(sum).toBe(total);
	});

	test.each(cases)("no share of $name is more than one unit from its exact proportion", ({ total, weights }) => {
		const sum = weights.reduce((accumulated, weight) => accumulated + weight, 0n);
		const magnitude = total < 0n ? -total : total;

		for (const [index, share] of sharesOf(total, weights).entries()) {
			const floor = (magnitude * weights[index]!) / sum;
			const size = share < 0n ? -share : share;

			expect(size === floor || size === floor + 1n).toBe(true);
		}
	});

	test("gives the leftover units to earlier parts on a tie", () => {
		expect(sharesOf(1000n, [1n, 1n, 1n])).toEqual([334n, 333n, 333n]);
	});

	test("gives the leftover unit to the part that lost the largest fraction", () => {
		expect(sharesOf(10n, [1n, 2n])).toEqual([3n, 7n]);
	});

	test("gives nothing to a zero weight", () => {
		expect(sharesOf(101n, [1n, 0n, 1n])).toEqual([51n, 0n, 50n]);
	});

	test("keeps the sign of a refund", () => {
		expect(sharesOf(-1000n, [1n, 1n, 1n])).toEqual([-334n, -333n, -333n]);
	});

	test.each([{ weights: [] }, { weights: [0n, 0n] }])("fails when no part has weight: $weights", ({ weights }) => {
		expect(allocate(100n, weightsOf(weights))).toEqual({ ok: false, error: { kind: "no-weights" } });
	});
});
