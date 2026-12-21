import type { DatabaseSync } from "node:sqlite";

import type { Clock, UnitOfWork } from "#core/shared/application/ports";
import type { AccountId, IdentifierSource } from "#core/shared/domain/identifiers";

import { type AccountService, createAccountService } from "./application/account-service";
import type { PasswordHasher } from "./application/ports";
import { toNewPassword } from "./domain/password";
import { randomSessionTokens } from "./infrastructure/random-session-tokens";
import { createSqliteAccounts } from "./infrastructure/sqlite-accounts";
import { createSqliteSessions } from "./infrastructure/sqlite-sessions";

export type { AccountService, Authenticated, SignedIn, SignUp } from "./application/account-service";
export { type Account, type AccountLocale, accountLocales, type ProfileChange } from "./domain/account";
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
		hasher: parts.hasher,
		tokens: randomSessionTokens,
		ids: parts.ids,
		clock: parts.clock,
		unitOfWork: parts.unitOfWork,
		onAccountDeleted: parts.onAccountDeleted,
		decoyHash: await parts.hasher.hash(decoy.value),
	});
}
