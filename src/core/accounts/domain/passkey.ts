import type { AccountId } from "#core/shared/domain/identifiers";
import { toLine } from "#core/shared/domain/line";
import type { Lookup } from "#core/shared/domain/lookup";
import { type Opaque, opaqueText } from "#core/shared/domain/opaque";
import { fail, type Result, succeed } from "#core/shared/domain/result";

/**
 * What an authenticator calls a passkey it holds, written in base64url.
 */
export type CredentialId = Opaque<string, "CredentialId">;

/**
 * What a person calls one of their passkeys, to tell it from the others: never blank, never longer than a line.
 */
export type PasskeyName = Opaque<string, "PasskeyName">;

/**
 * The kinds of key a passkey may sign with. The domain keeps its own list; a policy test keeps it equal to the ones the
 * verifier and the stored rows know.
 */
export const passkeyAlgorithms = ["ES256", "RS256"] as const;

export type PasskeyAlgorithm = (typeof passkeyAlgorithms)[number];

export const passkeyNameMaxLength = 40;

/**
 * Most passkeys one account holds.
 */
export const maxPasskeysPerAccount = 10;

/**
 * How long a person has to finish a ceremony once it is started.
 */
export const ceremonyLifetimeMs = 5 * 60 * 1000;

/**
 * A key kept on one of a person's devices, or in their password manager, that signs them in without a password. Only
 * its public half is known here.
 */
export interface Passkey {
	readonly id: CredentialId;
	readonly accountId: AccountId;
	readonly publicKey: Uint8Array;
	readonly algorithm: PasskeyAlgorithm;
	/**
	 * How many times its authenticator says it signed. Many never count and stay at zero.
	 */
	readonly counter: number;
	readonly name: PasskeyName;
	readonly createdAt: Date;
	readonly lastUsedAt: Lookup<Date>;
}

/**
 * The random text a ceremony must answer. It is handed out once and works once.
 */
export type Challenge = Opaque<string, "PasskeyChallenge">;

/**
 * What a started ceremony is for: adding a passkey to an account whose password was just checked, or signing in.
 */
export type CeremonyPurpose = { readonly kind: "add"; readonly accountId: AccountId } | { readonly kind: "sign-in" };

/**
 * A ceremony that was started and not yet finished.
 */
export interface Ceremony {
	readonly challenge: Challenge;
	readonly purpose: CeremonyPurpose;
	readonly expiresAt: Date;
}

/**
 * The ceremony a person starts at a moment.
 *
 * @param challenge - The challenge handed out for it.
 * @param purpose - What it is for.
 * @param now - The current time.
 * @returns The ceremony, with when it stops being answerable.
 */
export function ceremonyStartedAt(challenge: Challenge, purpose: CeremonyPurpose, now: Date): Ceremony {
	return { challenge, purpose, expiresAt: new Date(now.getTime() + ceremonyLifetimeMs) };
}

/**
 * Whether a ceremony can still be answered at a moment.
 *
 * @param ceremony - The ceremony.
 * @param now - The current time.
 * @returns Whether it has not run out.
 */
export function isCeremonyLive(ceremony: Ceremony, now: Date): boolean {
	return now.getTime() < ceremony.expiresAt.getTime();
}

/**
 * Check that text can name a passkey, with the space around it and runs of space inside it removed.
 *
 * @param text - What a person typed.
 * @returns The name, or the failure when it is blank or too long.
 */
export function toPasskeyName(text: string): Result<PasskeyName, { readonly kind: "invalid-passkey-name" }> {
	const line = toLine(text, passkeyNameMaxLength);

	return line.found ? succeed(opaqueText<PasskeyName>(line.value)) : fail({ kind: "invalid-passkey-name" });
}

/**
 * Whether an authenticator's counter is what an honest one shows after a use. One that counts always moves forward: a
 * count that stood still or went back means the passkey was copied, and the copy is not let in. One that never counts
 * says zero every time.
 *
 * @param kept - The count after the passkey's last use.
 * @param shown - The count it shows now.
 * @returns Whether the count is believable.
 */
export function counterHolds(kept: number, shown: number): boolean {
	return (kept === 0 && shown === 0) || shown > kept;
}
