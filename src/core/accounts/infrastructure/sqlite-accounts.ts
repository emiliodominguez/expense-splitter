import type { DatabaseSync } from "node:sqlite";

import { type AccountId, asIdentifier } from "#core/shared/domain/identifiers";
import { absent, found, type Lookup } from "#core/shared/domain/lookup";
import { opaqueText } from "#core/shared/domain/opaque";
import { fail, succeed } from "#core/shared/domain/result";
import { instant, isUniqueViolation, optionalText, type Row, text } from "#platform/sqlite/rows";

import type { AccountStore, StoredAccount } from "../application/ports";
import { type AccountLocale, accountLocales } from "../domain/account";
import type { AvatarKey } from "../domain/avatar";
import type { DisplayName } from "../domain/display-name";
import type { EmailAddress } from "../domain/email-address";
import type { PasswordHash } from "../domain/password";
import type { PaymentAlias } from "../domain/payment-alias";

/**
 * Read a stored language, which only ever holds one the app wrote.
 *
 * @param row - Row of the accounts table.
 * @returns The language.
 */
function localeOf(row: Row): AccountLocale {
	const value = text(row, "locale");
	const locale = accountLocales.find((candidate) => candidate === value);

	if (!locale) {
		throw new TypeError("Column locale holds a language the app does not speak.");
	}

	return locale;
}

/**
 * Read where an account wants to be paid.
 *
 * @param row - Row of the accounts table.
 * @returns The alias, or that the person has not said.
 */
function aliasOf(row: Row): Lookup<PaymentAlias> {
	const alias = optionalText(row, "payment_alias");

	return alias.found ? found(opaqueText<PaymentAlias>(alias.value)) : absent;
}

/**
 * Read the key of the picture an account wears.
 *
 * @param row - Row of the accounts table, with its picture's key beside it.
 * @returns The key, or that the account wears none.
 */
function avatarOf(row: Row): Lookup<AvatarKey> {
	const key = optionalText(row, "avatar_key");

	return key.found ? found(opaqueText<AvatarKey>(key.value)) : absent;
}

/**
 * Turn a row into an account with its password hash. Stored values were checked when they were written, so reading
 * them back is where they regain their types.
 *
 * @param row - Row of the accounts table, or undefined when the query matched none.
 * @returns The stored account, or that there is none.
 */
function toStored(row: Row | undefined): Lookup<StoredAccount> {
	if (!row) {
		return absent;
	}

	return found({
		account: {
			id: asIdentifier<AccountId>(text(row, "id")),
			email: opaqueText<EmailAddress>(text(row, "email")),
			name: opaqueText<DisplayName>(text(row, "name")),
			locale: localeOf(row),
			paymentAlias: aliasOf(row),
			avatar: avatarOf(row),
			createdAt: instant(row, "created_at"),
		},
		passwordHash: opaqueText<PasswordHash>(text(row, "password_hash")),
	});
}

/**
 * Keep accounts in SQLite.
 *
 * @param database - Open connection.
 * @returns The store.
 */
export function createSqliteAccounts(database: DatabaseSync): AccountStore {
	const withAvatar = "SELECT accounts.*, avatars.key AS avatar_key FROM accounts LEFT JOIN avatars ON avatars.account_id = accounts.id";
	const byEmail = database.prepare(`${withAvatar} WHERE accounts.email = ?`);
	const byId = database.prepare(`${withAvatar} WHERE accounts.id = ?`);
	const insert = database.prepare("INSERT INTO accounts (id, email, name, locale, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)");
	const updateProfile = database.prepare("UPDATE accounts SET name = ?, locale = ?, payment_alias = ? WHERE id = ?");
	const updatePasswordHash = database.prepare("UPDATE accounts SET password_hash = ? WHERE id = ?");
	const remove = database.prepare("DELETE FROM accounts WHERE id = ?");

	return {
		findByEmail(email) {
			return toStored(byEmail.get(email));
		},

		findById(id) {
			return toStored(byId.get(id));
		},

		insert({ account, passwordHash }) {
			try {
				insert.run(account.id, account.email, account.name, account.locale, passwordHash, account.createdAt.toISOString());
			} catch (error) {
				if (isUniqueViolation(error)) {
					return fail({ kind: "email-taken" });
				}

				throw error;
			}

			return succeed(undefined);
		},

		updateProfile(id, change) {
			updateProfile.run(change.name, change.locale, change.paymentAlias.found ? change.paymentAlias.value : null, id);
		},

		updatePasswordHash(id, passwordHash) {
			updatePasswordHash.run(passwordHash, id);
		},

		delete(id) {
			remove.run(id);
		},
	};
}
