import type { DatabaseSync } from "node:sqlite";

import type { Clock, UnitOfWork } from "#core/shared/application/ports";
import type { AccountId, IdentifierSource } from "#core/shared/domain/identifiers";
import type { Lookup } from "#core/shared/domain/lookup";

import { type AccountService, createAccountService } from "./application/account-service";
import { createPasskeyService, type PasskeyService } from "./application/passkey-service";
import type { PasswordHasher, ResetCourier } from "./application/ports";
import { createSessionOpener } from "./application/sessions";
import { toNewPassword } from "./domain/password";
import { randomAvatarKeys, randomChallenges, randomResetTokens, randomSessionTokens } from "./infrastructure/random-tokens";
import { createSqliteAccounts } from "./infrastructure/sqlite-accounts";
import { createSqliteAvatars } from "./infrastructure/sqlite-avatars";
import { createSqliteCeremonies, createSqlitePasskeys } from "./infrastructure/sqlite-passkeys";
import { createSqliteResets } from "./infrastructure/sqlite-resets";
import { createSqliteSessions } from "./infrastructure/sqlite-sessions";
import { createWebAuthnVerifier } from "./infrastructure/webauthn-verifier";

export type { AccountService, Authenticated, SignedIn, SignUp } from "./application/account-service";
export type { AddStarted, PasskeyService } from "./application/passkey-service";
export type { PasskeyOffer, PasskeyProof, ResetCourier } from "./application/ports";
export { type Account, type AccountLocale, accountLocales, type ProfileChange } from "./domain/account";
export { type Avatar, type AvatarKey, avatarMaxBytes, type AvatarType, avatarTypes, toAvatar } from "./domain/avatar";
export { type DisplayName, displayNameMaxLength, toDisplayName } from "./domain/display-name";
export { type EmailAddress, toEmailAddress } from "./domain/email-address";
export {
	ceremonyLifetimeMs,
	type CredentialId,
	maxPasskeysPerAccount,
	type Passkey,
	type PasskeyAlgorithm,
	passkeyAlgorithms,
	type PasskeyName,
	passkeyNameMaxLength,
	toPasskeyName,
} from "./domain/passkey";
export {
	type NewPassword,
	type PasswordAttempt,
	type PasswordFailure,
	passwordMaxLength,
	passwordMinLength,
	toNewPassword,
	toPasswordAttempt,
} from "./domain/password";
export { type PaymentAlias, paymentAliasMaxLength, toPaymentAlias } from "./domain/payment-alias";
export { resetLifetimeMs, type ResetToken } from "./domain/reset";
export { sessionLifetimeMs, type SessionToken } from "./domain/session";
export { accountsMigrations } from "./infrastructure/schema";
export { createScryptHasher, defaultScryptCost, type ScryptCost } from "./infrastructure/scrypt-hasher";

/**
 * What the accounts context needs from the app that assembles it.
 */
export interface AccountsParts {
	readonly database: DatabaseSync;
	readonly hasher: PasswordHasher;
	readonly ids: IdentifierSource;
	readonly clock: Clock;
	readonly unitOfWork: UnitOfWork;
	/**
	 * How reset links reach their mailbox, when the server can send mail.
	 */
	readonly courier: Lookup<ResetCourier>;
	/**
	 * The site passkeys are made for: its host name, and the addresses its pages are opened from.
	 */
	readonly site: { readonly id: string; readonly origins: readonly string[] };
	/**
	 * Told an account is being deleted, inside the step that deletes it.
	 */
	readonly onAccountDeleted: (accountId: AccountId) => void;
}

/**
 * The accounts context, assembled: accounts and their sessions, and the passkeys that sign in to them.
 */
export interface Accounts {
	readonly accounts: AccountService;
	readonly passkeys: PasskeyService;
}

/**
 * Assemble the accounts context on SQLite.
 *
 * @param parts - The database, hasher, identifier source, clock, unit of work and site.
 * @returns The account service and the passkey service.
 */
export async function createAccounts(parts: AccountsParts): Promise<Accounts> {
	// A random password nobody knows; its hash is made with the same cost as real ones.
	const decoy = toNewPassword(randomSessionTokens.mint());

	if (!decoy.ok) {
		throw new Error("A minted token is not a valid password.");
	}

	const accounts = createSqliteAccounts(parts.database);
	const sessions = createSqliteSessions(parts.database, parts.clock);
	const passkeys = createSqlitePasskeys(parts.database);
	const ceremonies = createSqliteCeremonies(parts.database);
	const openSession = createSessionOpener({ sessions, tokens: randomSessionTokens, ids: parts.ids, clock: parts.clock });

	return {
		accounts: createAccountService({
			accounts,
			sessions,
			resets: createSqliteResets(parts.database),
			avatars: createSqliteAvatars(parts.database),
			avatarKeys: randomAvatarKeys,
			passkeys,
			ceremonies,
			hasher: parts.hasher,
			tokens: randomSessionTokens,
			openSession,
			resetTokens: randomResetTokens,
			courier: parts.courier,
			ids: parts.ids,
			clock: parts.clock,
			unitOfWork: parts.unitOfWork,
			onAccountDeleted: parts.onAccountDeleted,
			decoyHash: await parts.hasher.hash(decoy.value),
		}),
		passkeys: createPasskeyService({
			accounts,
			passkeys,
			ceremonies,
			challenges: randomChallenges,
			verifier: createWebAuthnVerifier(parts.site),
			hasher: parts.hasher,
			openSession,
			clock: parts.clock,
			unitOfWork: parts.unitOfWork,
		}),
	};
}
