import type { Migration } from "#platform/sqlite/migrations";

/**
 * Tables of the notifications context. A device is kept once, by its address, for the account that subscribed it last
 * and the session it was signed in with. `account_id` and `session_id` name them without a foreign key: accounts and
 * their sessions belong to another context, which says when an account is deleted and whether a session is still good.
 * The server's own pair of keys is one row that is made once and never replaced: devices that subscribed take messages
 * signed with that key only.
 */
export const notificationsMigrations: readonly Migration[] = [
	{
		id: "0009-push",
		sql: `
			CREATE TABLE push_subscriptions (
				endpoint TEXT PRIMARY KEY,
				account_id TEXT NOT NULL,
				session_id TEXT NOT NULL,
				public_key BLOB NOT NULL CHECK (length(public_key) = 65),
				secret BLOB NOT NULL CHECK (length(secret) = 16),
				sequence INTEGER NOT NULL UNIQUE,
				created_at TEXT NOT NULL
			) STRICT;

			CREATE INDEX push_subscriptions_by_account ON push_subscriptions (account_id, sequence);

			CREATE TABLE push_keys (
				id INTEGER PRIMARY KEY CHECK (id = 1),
				private_key TEXT NOT NULL,
				public_key TEXT NOT NULL
			) STRICT;
		`,
	},
];
