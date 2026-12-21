import type { DatabaseSync } from "node:sqlite";

import type { Clock, UnitOfWork } from "#core/shared/application/ports";
import type { AccountId, IdentifierSource } from "#core/shared/domain/identifiers";
import type { Lookup } from "#core/shared/domain/lookup";

import { type AccountService, createAccountService } from "./application/account-service";
import type { PasswordHasher, ResetCourier } from "./application/ports";
import { toNewPassword } from "./domain/password";
import { randomAvatarKeys, randomResetTokens, randomSessionTokens } from "./infrastructure/random-tokens";
import { createSqliteAccounts } from "./infrastructure/sqlite-accounts";
import { createSqliteAvatars } from "./infrastructure/sqlite-avatars";
import { createSqliteResets } from "./infrastructure/sqlite-resets";
import { createSqliteSessions } from "./infrastructure/sqlite-sessions";

export type { AccountService, Authenticated, SignedIn, SignUp } from "./application/account-service";
export type { ResetCourier } from "./application/ports";
export { type Account, type AccountLocale, accountLocales, type ProfileChange } from "./domain/account";
export { type Avatar, type AvatarKey, avatarMaxBytes, type AvatarType, avatarTypes, toAvatar } from "./domain/avatar";
export { type DisplayName, displayNameMaxLength, toDisplayName } from "./domain/display-name";
export { type EmailAddress, toEmailAddress } from "./domain/email-address";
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
	 * Told an account is being deleted, inside the step that deletes it.
	 */
	readonly onAccountDeleted: (accountId: AccountId) => void;
}

/**
 * Assemble the accounts context on SQLite.
 *
 * @param parts - The database, hasher, identifier source, clock and unit of work.
 * @returns The account service.
 */
export async function createAccounts(parts: AccountsParts): Promise<AccountService> {
	// A random password nobody knows; its hash is made with the same cost as real ones.
	const decoy = toNewPassword(randomSessionTokens.mint());

	if (!decoy.ok) {
		throw new Error("A minted token is not a valid password.");
	}

	return createAccountService({
		accounts: createSqliteAccounts(parts.database),
		sessions: createSqliteSessions(parts.database, parts.clock),
		resets: createSqliteResets(parts.database),
		avatars: createSqliteAvatars(parts.database),
		avatarKeys: randomAvatarKeys,
		hasher: parts.hasher,
		tokens: randomSessionTokens,
		resetTokens: randomResetTokens,
		courier: parts.courier,
		ids: parts.ids,
		clock: parts.clock,
		unitOfWork: parts.unitOfWork,
		onAccountDeleted: parts.onAccountDeleted,
		decoyHash: await parts.hasher.hash(decoy.value),
	});
}
