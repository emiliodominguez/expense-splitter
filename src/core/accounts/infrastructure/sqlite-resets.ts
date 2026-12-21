import type { DatabaseSync } from "node:sqlite";

import { type AccountId, asIdentifier } from "#core/shared/domain/identifiers";
import { absent, found, type Lookup } from "#core/shared/domain/lookup";
import { instant, type Row, text } from "#platform/sqlite/rows";

import type { ResetStore } from "../application/ports";
import type { PasswordReset } from "../domain/reset";

/**
 * Read a stored request for a new password.
 *
 * @param row - Row of the password_resets table, if there is one.
 * @returns The request, or that there is none.
 */
function resetOf(row: Row | undefined): Lookup<PasswordReset> {
	if (!row) {
		return absent;
	}

	return found({
		accountId: asIdentifier<AccountId>(text(row, "account_id")),
		requestedAt: instant(row, "requested_at"),
		expiresAt: instant(row, "expires_at"),
	});
}

/**
 * Keep requests for a new password in SQLite.
 *
 * @param database - Open connection.
 * @returns The store.
 */
export function createSqliteResets(database: DatabaseSync): ResetStore {
	const replace = database.prepare(
		"INSERT INTO password_resets (account_id, token_hash, requested_at, expires_at) VALUES (?, ?, ?, ?) " +
			"ON CONFLICT (account_id) DO UPDATE SET token_hash = excluded.token_hash, requested_at = excluded.requested_at, expires_at = excluded.expires_at",
	);

	const byAccount = database.prepare("SELECT account_id, requested_at, expires_at FROM password_resets WHERE account_id = ?");
	const byTokenHash = database.prepare("SELECT account_id, requested_at, expires_at FROM password_resets WHERE token_hash = ?");
	const take = database.prepare("DELETE FROM password_resets WHERE token_hash = ? RETURNING account_id, requested_at, expires_at");
	const remove = database.prepare("DELETE FROM password_resets WHERE account_id = ?");
	const removeExpired = database.prepare("DELETE FROM password_resets WHERE expires_at <= ?");

	return {
		replace(reset, tokenHash) {
			replace.run(reset.accountId, tokenHash, reset.requestedAt.toISOString(), reset.expiresAt.toISOString());
		},

		findByAccount(accountId) {
			return resetOf(byAccount.get(accountId));
		},

		findByTokenHash(tokenHash) {
			return resetOf(byTokenHash.get(tokenHash));
		},

		take(tokenHash) {
			return resetOf(take.get(tokenHash));
		},

		delete(accountId) {
			remove.run(accountId);
		},

		deleteExpired(now) {
			removeExpired.run(now.toISOString());
		},
	};
}
