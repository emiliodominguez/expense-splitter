import type { AccountId, SessionId } from "#core/shared/domain/identifiers";
import type { Lookup } from "#core/shared/domain/lookup";
import type { Result } from "#core/shared/domain/result";

import type { Account, ProfileChange } from "../domain/account";
import type { Avatar, AvatarKey } from "../domain/avatar";
import type { EmailAddress } from "../domain/email-address";
import type { Ceremony, Challenge, CredentialId, Passkey, PasskeyAlgorithm } from "../domain/passkey";
import type { NewPassword, PasswordAttempt, PasswordHash } from "../domain/password";
import type { PasswordReset, ResetToken, ResetTokenHash } from "../domain/reset";
import type { Session, SessionToken, SessionTokenHash } from "../domain/session";

/**
 * An account together with what proves its owner: the two are stored and read as one.
 */
export interface StoredAccount {
	readonly account: Account;
	readonly passwordHash: PasswordHash;
}

/**
 * Where accounts are kept.
 */
export interface AccountStore {
	findByEmail(email: EmailAddress): Lookup<StoredAccount>;
	findById(id: AccountId): Lookup<StoredAccount>;
	/**
	 * Keep a new account. Two people asking for the same address at once cannot both get it.
	 */
	insert(stored: StoredAccount): Result<void, { readonly kind: "email-taken" }>;
	updateProfile(id: AccountId, change: ProfileChange): void;
	updatePasswordHash(id: AccountId, passwordHash: PasswordHash): void;
	/**
	 * Remove an account and every session it has.
	 */
	delete(id: AccountId): void;
}

/**
 * Where sessions are kept, by the hash of their token.
 */
export interface SessionStore {
	insert(session: Session, tokenHash: SessionTokenHash): void;
	findByTokenHash(tokenHash: SessionTokenHash): Lookup<Session>;
	findById(id: SessionId): Lookup<Session>;
	extend(id: SessionId, expiresAt: Date): void;
	delete(id: SessionId): void;
	/**
	 * End every session of an account: whoever held its old password is signed out everywhere.
	 */
	deleteAll(accountId: AccountId): void;
	/**
	 * End every session of an account but one: the device that asked stays signed in.
	 */
	deleteOthers(accountId: AccountId, keep: SessionId): void;
	/**
	 * Remove the sessions that ended before a moment and nobody presented since.
	 */
	deleteExpired(now: Date): void;
}

/**
 * Where the pictures accounts wear are kept. An account has at most one, and it goes with the account.
 */
export interface AvatarStore {
	/**
	 * Keep an account's picture under a new key, in place of the one it had.
	 */
	replace(accountId: AccountId, key: AvatarKey, avatar: Avatar): void;
	delete(accountId: AccountId): void;
	findByKey(key: AvatarKey): Lookup<Avatar>;
}

/**
 * Mints the keys pictures are fetched by, which nobody can guess.
 */
export interface AvatarKeys {
	mint(): AvatarKey;
}

/**
 * Turns passwords into hashes that are slow to guess, and checks attempts against them.
 */
export interface PasswordHasher {
	hash(password: NewPassword): Promise<PasswordHash>;
	verify(attempt: PasswordAttempt, passwordHash: PasswordHash): Promise<boolean>;
}

/**
 * Where requests for a new password are kept, by the hash of their token. An account has at most one.
 */
export interface ResetStore {
	/**
	 * Keep an account's request, in place of the one it had.
	 */
	replace(reset: PasswordReset, tokenHash: ResetTokenHash): void;
	findByAccount(accountId: AccountId): Lookup<PasswordReset>;
	findByTokenHash(tokenHash: ResetTokenHash): Lookup<PasswordReset>;
	/**
	 * Use up the request a token belongs to: it is handed over and forgotten in one step, so a link works once even when
	 * it is followed twice at the same moment.
	 */
	take(tokenHash: ResetTokenHash): Lookup<PasswordReset>;
	delete(accountId: AccountId): void;
	/**
	 * Remove the requests whose link stopped working before a moment.
	 */
	deleteExpired(now: Date): void;
}

/**
 * Carries a reset link to its account's mailbox. Delivery happens in the background and never fails the request: the
 * person asking is told the same thing whether or not a mail goes out.
 */
export interface ResetCourier {
	deliver(account: Account, token: ResetToken): void;
}

/**
 * Mints secret tokens nobody can guess, and hashes them for storage.
 */
export interface SecretTokens<Token, Hash> {
	mint(): Token;
	hash(token: Token): Hash;
}

export type SessionTokens = SecretTokens<SessionToken, SessionTokenHash>;

export type ResetTokens = SecretTokens<ResetToken, ResetTokenHash>;

/**
 * Where passkeys are kept.
 */
export interface PasskeyStore {
	/**
	 * Keep a new passkey. One already kept, by anyone, is not kept twice.
	 */
	insert(passkey: Passkey): Result<void, { readonly kind: "passkey-taken" }>;
	/**
	 * An account's passkeys, oldest first.
	 */
	listOf(accountId: AccountId): readonly Passkey[];
	findById(id: CredentialId): Lookup<Passkey>;
	/**
	 * Note that a passkey signed someone in: when, and what its counter showed.
	 */
	markUsed(id: CredentialId, counter: number, at: Date): void;
	deleteOf(accountId: AccountId, id: CredentialId): void;
	/**
	 * Remove every passkey of an account: whoever held one no longer gets in with it.
	 */
	deleteAll(accountId: AccountId): void;
}

/**
 * Where started ceremonies wait to be answered.
 */
export interface CeremonyStore {
	insert(ceremony: Ceremony): void;
	/**
	 * Use up the ceremony a challenge belongs to: it is handed over and forgotten in one step, so an answer works once.
	 */
	take(challenge: Challenge): Lookup<Ceremony>;
	/**
	 * Remove the ceremonies nobody answered in time.
	 */
	deleteExpired(now: Date): void;
}

/**
 * Mints the challenges ceremonies answer, which nobody can guess.
 */
export interface Challenges {
	mint(): Challenge;
}

/**
 * What a browser hands over after making a passkey, as bytes.
 */
export interface PasskeyOffer {
	readonly clientData: Uint8Array;
	readonly authenticatorData: Uint8Array;
	readonly publicKey: Uint8Array;
	/**
	 * The number browsers know the key's algorithm by.
	 */
	readonly algorithm: number;
}

/**
 * What a browser hands over to prove a passkey is held, as bytes.
 */
export interface PasskeyProof {
	readonly clientData: Uint8Array;
	readonly authenticatorData: Uint8Array;
	readonly signature: Uint8Array;
}

/**
 * A new passkey whose ceremony was checked.
 */
export interface CheckedPasskey {
	readonly id: CredentialId;
	readonly publicKey: Uint8Array;
	readonly algorithm: PasskeyAlgorithm;
	readonly counter: number;
}

/**
 * Checks what browsers hand over in a ceremony, for the site the app is.
 */
export interface PasskeyVerifier {
	/**
	 * The site passkeys are made for.
	 */
	readonly site: string;
	/**
	 * The numbers of the key algorithms taken, the preferred one first.
	 */
	readonly algorithms: readonly number[];
	/**
	 * The challenge an answer says it answers, before anything about it is checked.
	 */
	challengeOf(clientData: Uint8Array): Lookup<Challenge>;
	checkOffer(offer: PasskeyOffer, challenge: Challenge): Result<CheckedPasskey, { readonly kind: "invalid-passkey" }>;
	/**
	 * Check a proof against the passkey it claims to come from. On success it says what the authenticator's counter shows
	 * after this use.
	 */
	checkProof(
		proof: PasskeyProof,
		passkey: Passkey,
		challenge: Challenge,
	): Result<{ readonly counter: number }, { readonly kind: "invalid-passkey" }>;
}
