import { describe, expect, test } from "vitest";

import { createRateLimiter } from "./rate-limiter";

/**
 * A limiter of three attempts a minute, with a clock the test moves.
 *
 * @returns The limiter and the way to move its clock.
 */
function limiterWithClock(): { take: (client: string) => string; advance: (milliseconds: number) => void } {
	let time = 0;
	const limiter = createRateLimiter({ attempts: 3, windowMs: 60_000 }, () => new Date(time));

	return {
		take(client) {
			const decision = limiter.take(client);

			return decision.kind === "allowed" ? "allowed" : `wait ${decision.retryAfterSeconds}s`;
		},
		advance(milliseconds) {
			time += milliseconds;
		},
	};
}

describe("rate limiter", () => {
	test("allows a client its attempts, then tells it how long to wait", () => {
		const { take, advance } = limiterWithClock();

		expect([take("a"), take("a"), take("a")]).toEqual(["allowed", "allowed", "allowed"]);
		expect(take("a")).toBe("wait 60s");

		advance(45_500);

		expect(take("a")).toBe("wait 15s");
	});

	test("counts each client on its own", () => {
		const { take } = limiterWithClock();

		take("a");
		take("a");
		take("a");

		expect(take("a")).toBe("wait 60s");
		expect(take("b")).toBe("allowed");
	});

	test("gives a client its attempts back once its window has passed", () => {
		const { take, advance } = limiterWithClock();

		take("a");
		take("a");
		take("a");
		advance(60_000);

		expect([take("a"), take("a"), take("a"), take("a")]).toEqual(["allowed", "allowed", "allowed", "wait 60s"]);
	});

	test("does not let refused attempts push the wait back", () => {
		const { take, advance } = limiterWithClock();

		take("a");
		take("a");
		take("a");
		advance(30_000);
		take("a");
		take("a");
		advance(30_000);

		expect(take("a")).toBe("allowed");
	});
});
