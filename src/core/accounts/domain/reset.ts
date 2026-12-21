import type { AccountId } from "#core/shared/domain/identifiers";
import type { Opaque } from "#core/shared/domain/opaque";

/**
 * The secret in a link that lets its holder choose a new password. It travels once, by mail, and is never stored: only
 * its hash is.
 */
export type ResetToken = Opaque<string, "ResetToken">;

/**
 * What is stored of a reset token: enough to recognize it, not enough to recreate it.
 */
export type ResetTokenHash = Opaque<string, "ResetTokenHash">;

/**
 * A person's standing request to choose a new password. An account has at most one: asking again replaces it.
 */
export interface PasswordReset {
	readonly accountId: AccountId;
	readonly requestedAt: Date;
	readonly expiresAt: Date;
}

const minute = 60 * 1000;

/**
 * How long a reset link works after it is mailed.
 */
export const resetLifetimeMs = 30 * minute;

/**
 * How long an account waits between two reset mails, so nobody can fill another person's inbox.
 */
export const resetPauseMs = 2 * minute;

/**
 * The request a person makes at a moment.
 *
 * @param accountId - Whose password it is.
 * @param now - The current time.
 * @returns The request, with when its link stops working.
 */
export function resetRequestedAt(accountId: AccountId, now: Date): PasswordReset {
	return { accountId, requestedAt: now, expiresAt: new Date(now.getTime() + resetLifetimeMs) };
}

/**
 * Whether a reset link still works at a moment.
 *
 * @param reset - The request the link belongs to.
 * @param now - The current time.
 * @returns Whether it has not run out.
 */
export function isResetLive(reset: PasswordReset, now: Date): boolean {
	return now.getTime() < reset.expiresAt.getTime();
}

/**
 * Whether an account that already asked may be mailed again at a moment.
 *
 * @param last - Its standing request.
 * @param now - The current time.
 * @returns Whether the pause since that request is over.
 */
export function mayMailAgain(last: PasswordReset, now: Date): boolean {
	return now.getTime() - last.requestedAt.getTime() >= resetPauseMs;
}
