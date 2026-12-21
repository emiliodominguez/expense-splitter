import { type Opaque, opaqueInteger } from "./opaque";
import { fail, type Result, succeed } from "./result";

/**
 * Relative size of one part of a division: never negative. Zero means the part gets nothing.
 */
export type Weight = Opaque<bigint, "Weight">;

/**
 * Check that a number can be a weight. This is the only way to make one, so a division never sees a negative weight.
 *
 * @param value - Relative size of a part.
 * @returns The weight, or the failure when the value is negative.
 */
export function toWeight(value: bigint): Result<Weight, { readonly kind: "negative-weight" }> {
	return value < 0n ? fail({ kind: "negative-weight" }) : succeed(opaqueInteger<Weight>(value));
}

/**
 * Why an amount could not be divided: there is no part with weight to give it to.
 */
export interface AllocationFailure {
	readonly kind: "no-weights";
}

/**
 * Divide an amount of minor units (cents) among weighted parts so the parts always add up to the amount exactly. Each part
 * gets its proportional share rounded down, and the units left over go one each to the parts that lost the largest
 * fraction, earlier parts first on a tie. A negative amount (a refund) divides the same way with the sign kept.
 *
 * @param total - Amount to divide, in minor units.
 * @param weights - Relative size of each part.
 * @returns One share per weight, in the same order.
 * @example
 * allocate(1000n, [one, one, one]); // 334, 333, 333
 */
export function allocate(total: bigint, weights: readonly Weight[]): Result<bigint[], AllocationFailure> {
	const sum = weights.reduce(function add(accumulated, weight) {
		return accumulated + weight;
	}, 0n);

	if (sum === 0n) {
		return fail({ kind: "no-weights" });
	}

	const sign = total < 0n ? -1n : 1n;
	const magnitude = total * sign;

	const parts = weights.map(function divide(weight, index) {
		const scaled = magnitude * weight;

		return { index, share: scaled / sum, remainder: scaled % sum };
	});

	const assigned = parts.reduce(function add(accumulated, part) {
		return accumulated + part.share;
	}, 0n);

	const byLoss = parts.toSorted(function largestRemainderFirst(left, right) {
		if (left.remainder === right.remainder) {
			return left.index - right.index;
		}

		return left.remainder > right.remainder ? -1 : 1;
	});

	const shares = parts.map(function shareOf(part) {
		return part.share;
	});

	// Fewer units are left over than there are parts, so each of the biggest losers gets exactly one.
	for (const part of byLoss.slice(0, Number(magnitude - assigned))) {
		shares[part.index] = part.share + 1n;
	}

	return succeed(
		shares.map(function signed(share) {
			return share * sign;
		}),
	);
}
