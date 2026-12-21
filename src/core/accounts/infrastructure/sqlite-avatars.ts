import type { DatabaseSync } from "node:sqlite";

import { absent, found, type Lookup } from "#core/shared/domain/lookup";
import { type Row, text } from "#platform/sqlite/rows";

import type { AvatarStore } from "../application/ports";
import { type Avatar, avatarTypes } from "../domain/avatar";

/**
 * Read a stored picture. Its bytes and kind were checked when they were written.
 *
 * @param row - Row of the avatars table, if there is one.
 * @returns The picture, or that there is none.
 */
function avatarOf(row: Row | undefined): Lookup<Avatar> {
	if (!row) {
		return absent;
	}

	const stored = text(row, "content_type");
	const type = avatarTypes.find((candidate) => candidate === stored);
	const { bytes } = row;

	if (!type || !(bytes instanceof Uint8Array)) {
		throw new TypeError("A stored picture is of no kind the app shows.");
	}

	return found({ type, bytes });
}

/**
 * Keep the pictures accounts wear in SQLite.
 *
 * @param database - Open connection.
 * @returns The store.
 */
export function createSqliteAvatars(database: DatabaseSync): AvatarStore {
	const replace = database.prepare(
		"INSERT INTO avatars (account_id, key, content_type, bytes) VALUES (?, ?, ?, ?) " +
			"ON CONFLICT (account_id) DO UPDATE SET key = excluded.key, content_type = excluded.content_type, bytes = excluded.bytes",
	);

	const remove = database.prepare("DELETE FROM avatars WHERE account_id = ?");
	const byKey = database.prepare("SELECT content_type, bytes FROM avatars WHERE key = ?");

	return {
		replace(accountId, key, avatar) {
			replace.run(accountId, key, avatar.type, avatar.bytes);
		},

		delete(accountId) {
			remove.run(accountId);
		},

		findByKey(key) {
			return avatarOf(byKey.get(key));
		},
	};
}
