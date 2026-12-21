import type { DatabaseSync } from "node:sqlite";

import type { Clock } from "#core/shared/application/ports";
import { type AccountId, asIdentifier, type SessionId } from "#core/shared/domain/identifiers";
import { absent, found } from "#core/shared/domain/lookup";
import { instant, text } from "#platform/sqlite/rows";

import type { SessionStore } from "../application/ports";

/**
 * Keep sessions in SQLite.
 *
 * @param database - Open connection.
 * @param clock - Tells when a session was first kept.
 * @returns The store.
 */
export function createSqliteSessions(database: DatabaseSync, clock: Clock): SessionStore {
	const insert = database.prepare("INSERT INTO sessions (id, account_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)");
	const byTokenHash = database.prepare("SELECT id, account_id, expires_at FROM sessions WHERE token_hash = ?");
	const extend = database.prepare("UPDATE sessions SET expires_at = ? WHERE id = ?");
	const remove = database.prepare("DELETE FROM sessions WHERE id = ?");
	const removeAll = database.prepare("DELETE FROM sessions WHERE account_id = ?");
	const removeOthers = database.prepare("DELETE FROM sessions WHERE account_id = ? AND id <> ?");
	const removeExpired = database.prepare("DELETE FROM sessions WHERE expires_at <= ?");

	return {
		insert(session, tokenHash) {
			insert.run(session.id, session.accountId, tokenHash, session.expiresAt.toISOString(), clock().toISOString());
		},

		findByTokenHash(tokenHash) {
			const row = byTokenHash.get(tokenHash);

			if (!row) {
				return absent;
			}

			return found({
				id: asIdentifier<SessionId>(text(row, "id")),
				accountId: asIdentifier<AccountId>(text(row, "account_id")),
				expiresAt: instant(row, "expires_at"),
			});
		},

		extend(id, expiresAt) {
			extend.run(expiresAt.toISOString(), id);
		},

		delete(id) {
			remove.run(id);
		},

		deleteAll(accountId) {
			removeAll.run(accountId);
		},

		deleteOthers(accountId, keep) {
			removeOthers.run(accountId, keep);
		},

		deleteExpired(now) {
			removeExpired.run(now.toISOString());
		},
	};
}
