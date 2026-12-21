import type { Clock } from "#core/shared/application/ports";

/**
 * How many attempts one client gets, and in how long.
 */
export interface RateLimit {
	readonly attempts: number;
	readonly windowMs: number;
}

/**
 * What a client asking to try again is told: go ahead, or wait this long.
 */
export type RateDecision = { readonly kind: "allowed" } | { readonly kind: "limited"; readonly retryAfterSeconds: number };

/**
 * Counts attempts per client.
 */
export interface RateLimiter {
	take(client: string): RateDecision;
}

/**
 * Limit how often one client may try something, such as guessing a password. Each client gets a number of attempts per
 * window; the window starts at its first attempt. Clients whose window has passed are forgotten, so memory stays bounded
 * by the clients active within one window.
 *
 * @param limit - Attempts per window.
 * @param clock - Tells the current time.
 * @returns The limiter.
 */
export function createRateLimiter(limit: RateLimit, clock: Clock): RateLimiter {
	const windows = new Map<string, { startedAt: number; taken: number }>();

	return {
		take(client) {
			const now = clock().getTime();

			for (const [key, window] of windows) {
				if (now - window.startedAt >= limit.windowMs) {
					windows.delete(key);
				}
			}

			const window = windows.get(client) ?? { startedAt: now, taken: 0 };

			if (window.taken >= limit.attempts) {
				return { kind: "limited", retryAfterSeconds: Math.max(1, Math.ceil((window.startedAt + limit.windowMs - now) / 1000)) };
			}

			windows.set(client, { startedAt: window.startedAt, taken: window.taken + 1 });

			return { kind: "allowed" };
		},
	};
}
