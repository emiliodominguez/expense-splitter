import type { AccountId, SessionId } from "#core/shared/domain/identifiers";
import type { Opaque } from "#core/shared/domain/opaque";

/**
 * The secret a signed-in device holds. It is shown once, to that device, and never stored: only its hash is.
 */
export type SessionToken = Opaque<string, "SessionToken">;

/**
 * What is stored of a session token: enough to recognize the token, not enough to recreate it.
 */
export type SessionTokenHash = Opaque<string, "SessionTokenHash">;

/**
 * One sign-in of an account on one device.
 */
export interface Session {
	readonly id: SessionId;
	readonly accountId: AccountId;
	readonly expiresAt: Date;
}

const day = 24 * 60 * 60 * 1000;

/**
 * How long a session lasts from the last time it was extended.
 */
export const sessionLifetimeMs = 30 * day;

/**
 * When a session that starts or is extended now ends.
 *
 * @param now - The current time.
 * @returns The moment it expires.
 */
export function sessionExpiry(now: Date): Date {
	return new Date(now.getTime() + sessionLifetimeMs);
}

/**
 * What to do with a session when its device shows up: it has ended, it carries on as it is, or it is given a fresh
 * lifetime. A session in use is extended once half its lifetime has passed, so an active device stays signed in without
 * a write on every request.
 */
export type SessionCheck = { readonly kind: "expired" } | { readonly kind: "valid" } | { readonly kind: "extend"; readonly expiresAt: Date };

/**
 * Decide what to do with a session at a moment.
 *
 * @param session - The session its device presented.
 * @param now - The current time.
 * @returns The decision.
 */
export function checkSession(session: Session, now: Date): SessionCheck {
	const remaining = session.expiresAt.getTime() - now.getTime();

	if (remaining <= 0) {
		return { kind: "expired" };
	}

	return remaining < sessionLifetimeMs / 2 ? { kind: "extend", expiresAt: sessionExpiry(now) } : { kind: "valid" };
}
