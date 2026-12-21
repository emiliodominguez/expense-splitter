import type { DatabaseSync } from "node:sqlite";

import {
	type Account,
	type AccountService,
	accountsMigrations,
	createAccounts,
	createScryptHasher,
	type DisplayName,
	type EmailAddress,
	type NewPassword,
	type PasskeyService,
	type PasswordAttempt,
	type ResetToken,
	type SignUp,
	toDisplayName,
	toEmailAddress,
	toNewPassword,
	toPasswordAttempt,
} from "#core/accounts/index";
import { absent, found } from "#core/shared/domain/lookup";
import type { Result } from "#core/shared/domain/result";
import { randomIdentifiers } from "#platform/identifiers";
import { openDatabase } from "#platform/sqlite/database";
import { migrate } from "#platform/sqlite/migrations";
import { createUnitOfWork } from "#platform/sqlite/unit-of-work";

/**
 * The value of a result a test knows succeeded.
 *
 * @param result - Outcome of an operation.
 * @returns Its value; throws naming the failure otherwise.
 */
export function valueOf<Value, Failure>(result: Result<Value, Failure>): Value {
	if (!result.ok) {
		throw new Error(`Expected success, got ${JSON.stringify(result.error)}`);
	}

	return result.value;
}

/**
 * An email address a test knows is valid.
 *
 * @param text - The address.
 * @returns The typed address.
 */
export function email(text: string): EmailAddress {
	return valueOf(toEmailAddress(text));
}

/**
 * A display name a test knows is valid.
 *
 * @param text - The name.
 * @returns The typed name.
 */
export function displayName(text: string): DisplayName {
	return valueOf(toDisplayName(text));
}

/**
 * A new password a test knows meets the policy.
 *
 * @param text - The password.
 * @returns The typed password.
 */
export function newPassword(text: string): NewPassword {
	return valueOf(toNewPassword(text));
}

/**
 * A password attempt.
 *
 * @param text - What is typed at sign-in.
 * @returns The typed attempt.
 */
export function attempt(text: string): PasswordAttempt {
	return valueOf(toPasswordAttempt(text));
}

/**
 * What a person gives to open an account, with defaults a test overrides.
 *
 * @param overrides - Fields that matter to the test.
 * @returns The sign-up.
 */
export function signUpOf(overrides: Partial<SignUp> = {}): SignUp {
	return {
		email: email("ana@example.com"),
		name: displayName("Ana"),
		password: newPassword("correct horse battery"),
		locale: "es-AR",
		...overrides,
	};
}

/**
 * The site the tests' passkeys are made for.
 */
export const testSite = { id: "localhost", origins: ["http://localhost:5173"] } as const;

/**
 * The accounts context on a database of its own, with a clock the test moves and a hasher cheap enough to run often.
 */
export interface AccountsHarness {
	readonly accounts: AccountService;
	readonly passkeys: PasskeyService;
	readonly database: DatabaseSync;
	/**
	 * Every reset link handed to the courier, oldest first.
	 */
	readonly mailed: readonly { readonly account: Account; readonly token: ResetToken }[];
	/**
	 * Move the clock forward.
	 */
	advance(milliseconds: number): void;
	now(): Date;
}

/**
 * Assemble the accounts context as the app does, on an in-memory database.
 *
 * @param mail - Whether the server can send mail.
 * @returns The harness.
 */
export async function createAccountsHarness(mail: "mail" | "no-mail" = "mail"): Promise<AccountsHarness> {
	const database = openDatabase({ kind: "memory" });
	let time = new Date("2026-06-01T12:00:00.000Z").getTime();

	valueOf(migrate(database, accountsMigrations));

	const mailed: { account: Account; token: ResetToken }[] = [];

	const { accounts, passkeys } = await createAccounts({
		database,
		hasher: createScryptHasher({ cost: 2 ** 4, blockSize: 8, parallelism: 1 }),
		ids: randomIdentifiers,
		clock: () => new Date(time),
		unitOfWork: createUnitOfWork(database),
		courier:
			mail === "mail"
				? found({
						deliver(account, token) {
							mailed.push({ account, token });
						},
					})
				: absent,
		site: testSite,
		onAccountDeleted: () => undefined,
	});

	return {
		accounts,
		passkeys,
		database,
		mailed,
		advance(milliseconds) {
			time += milliseconds;
		},
		now() {
			return new Date(time);
		},
	};
}
