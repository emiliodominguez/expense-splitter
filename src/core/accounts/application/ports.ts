import type { AccountId, SessionId } from "#core/shared/domain/identifiers";
import type { Lookup } from "#core/shared/domain/lookup";
import type { Result } from "#core/shared/domain/result";

import type { Account, ProfileChange } from "../domain/account";
import type { EmailAddress } from "../domain/email-address";
import type { NewPassword, PasswordAttempt, PasswordHash } from "../domain/password";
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
	extend(id: SessionId, expiresAt: Date): void;
	delete(id: SessionId): void;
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
 * Turns passwords into hashes that are slow to guess, and checks attempts against them.
 */
export interface PasswordHasher {
	hash(password: NewPassword): Promise<PasswordHash>;
	verify(attempt: PasswordAttempt, passwordHash: PasswordHash): Promise<boolean>;
}

/**
 * Mints session tokens nobody can guess, and hashes them for storage.
 */
export interface SessionTokens {
	mint(): SessionToken;
	hash(token: SessionToken): SessionTokenHash;
}
