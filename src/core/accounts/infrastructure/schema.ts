import type { Migration } from "#platform/sqlite/migrations";

/**
 * Tables of the accounts context. Addresses are stored in their one normalized form, so the unique index is the rule
 * that no two accounts share one. Deleting an account deletes its sessions with it.
 */
export const accountsMigrations: readonly Migration[] = [
	{
		id: "0001-accounts",
		sql: `
			CREATE TABLE accounts (
				id TEXT PRIMARY KEY,
				email TEXT NOT NULL UNIQUE,
				name TEXT NOT NULL,
				locale TEXT NOT NULL,
				password_hash TEXT NOT NULL,
				created_at TEXT NOT NULL
			) STRICT;

			CREATE TABLE sessions (
				id TEXT PRIMARY KEY,
				account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
				token_hash TEXT NOT NULL UNIQUE,
				expires_at TEXT NOT NULL,
				created_at TEXT NOT NULL
			) STRICT;

			CREATE INDEX sessions_by_account ON sessions (account_id);
		`,
	},
	{
		// Where a person wants to be paid. Empty means they have not said.
		id: "0003-payment-alias",
		sql: `
			ALTER TABLE accounts ADD COLUMN payment_alias TEXT CHECK (payment_alias IS NULL OR length(payment_alias) > 0);
		`,
	},
	{
		// A standing request to choose a new password: one per account, found by the hash of the mailed token.
		id: "0007-password-resets",
		sql: `
			CREATE TABLE password_resets (
				account_id TEXT PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
				token_hash TEXT NOT NULL UNIQUE,
				requested_at TEXT NOT NULL,
				expires_at TEXT NOT NULL
			) STRICT;
		`,
	},
	{
		// The picture an account wears: one per account, fetched by a key that changes with the picture.
		id: "0008-avatars",
		sql: `
			CREATE TABLE avatars (
				account_id TEXT PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
				key TEXT NOT NULL UNIQUE,
				content_type TEXT NOT NULL CHECK (content_type IN ('image/webp', 'image/jpeg', 'image/png')),
				bytes BLOB NOT NULL CHECK (length(bytes) > 0)
			) STRICT;
		`,
	},
	{
		// Passkeys, by what their authenticator calls them, and the ceremonies started and not yet answered: one that adds
		// a passkey names its account, one that signs in names none.
		id: "0010-passkeys",
		sql: `
			CREATE TABLE passkeys (
				id TEXT PRIMARY KEY CHECK (length(id) > 0),
				account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
				public_key BLOB NOT NULL CHECK (length(public_key) > 0),
				algorithm TEXT NOT NULL CHECK (algorithm IN ('ES256', 'RS256')),
				counter INTEGER NOT NULL CHECK (counter >= 0),
				name TEXT NOT NULL CHECK (length(name) > 0),
				sequence INTEGER NOT NULL UNIQUE,
				created_at TEXT NOT NULL,
				last_used_at TEXT
			) STRICT;

			CREATE INDEX passkeys_by_account ON passkeys (account_id);

			CREATE TABLE passkey_ceremonies (
				challenge TEXT PRIMARY KEY,
				account_id TEXT REFERENCES accounts (id) ON DELETE CASCADE,
				expires_at TEXT NOT NULL
			) STRICT;
		`,
	},
];
