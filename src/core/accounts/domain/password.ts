import { type Opaque, opaqueText } from "#core/shared/domain/opaque";
import { fail, type Result, succeed } from "#core/shared/domain/result";

/**
 * A password someone wants to start using, already checked against the policy. It exists only between the request and
 * the hasher: it is never stored and never logged.
 */
export type NewPassword = Opaque<string, "NewPassword">;

/**
 * A password someone claims to hold, to compare against a stored hash. It was checked against no policy, so it can never
 * become an account's password; it is never stored and never logged.
 */
export type PasswordAttempt = Opaque<string, "PasswordAttempt">;

/**
 * A password after hashing, in the self-describing text form the hasher writes and reads. This is what is stored.
 */
export type PasswordHash = Opaque<string, "PasswordHash">;

export const passwordMinLength = 10;
// Long enough for any passphrase; a cap keeps a request from making the hasher work on megabytes.
export const passwordMaxLength = 200;

/**
 * Why text cannot be a new password.
 */
export type PasswordFailure =
	{ readonly kind: "password-too-short"; readonly minimum: number } | { readonly kind: "password-too-long"; readonly maximum: number };

/**
 * Check a new password against the policy: length only, since length is what makes a password hard to guess.
 *
 * @param text - What a person typed.
 * @returns The password, or the failure naming the limit it broke.
 */
export function toNewPassword(text: string): Result<NewPassword, PasswordFailure> {
	if (text.length < passwordMinLength) {
		return fail({ kind: "password-too-short", minimum: passwordMinLength });
	}

	if (text.length > passwordMaxLength) {
		return fail({ kind: "password-too-long", maximum: passwordMaxLength });
	}

	return succeed(opaqueText<NewPassword>(text));
}

/**
 * Take text as a password someone claims to hold. No policy applies: an account made under an older policy must still
 * sign in. Only the cap does, for the hasher's sake; text over it is no account's password.
 *
 * @param text - What a person typed.
 * @returns The attempt, or the failure when it is too long to be any account's password.
 */
export function toPasswordAttempt(text: string): Result<PasswordAttempt, { readonly kind: "password-too-long"; readonly maximum: number }> {
	return text.length > passwordMaxLength
		? fail({ kind: "password-too-long", maximum: passwordMaxLength })
		: succeed(opaqueText<PasswordAttempt>(text));
}
