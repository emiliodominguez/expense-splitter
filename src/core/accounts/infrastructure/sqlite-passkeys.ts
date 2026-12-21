import type { DatabaseSync } from "node:sqlite";

import { type AccountId, asIdentifier } from "#core/shared/domain/identifiers";
import { absent, found, type Lookup } from "#core/shared/domain/lookup";
import { opaqueText } from "#core/shared/domain/opaque";
import { fail, succeed } from "#core/shared/domain/result";
import { bytes, instant, isUniqueViolation, optionalText, type Row, text } from "#platform/sqlite/rows";

import type { CeremonyStore, PasskeyStore } from "../application/ports";
import {
	type Ceremony,
	type CeremonyPurpose,
	type Challenge,
	type CredentialId,
	type Passkey,
	type PasskeyAlgorithm,
	passkeyAlgorithms,
	type PasskeyName,
} from "../domain/passkey";

/**
 * Read the kind of key a stored passkey signs with.
 *
 * @param row - Row of the passkeys table.
 * @returns The kind.
 */
function algorithmOf(row: Row): PasskeyAlgorithm {
	const name = text(row, "algorithm");
	const algorithm = passkeyAlgorithms.find((one) => one === name);

	if (algorithm === undefined) {
		throw new TypeError(`A stored passkey signs with ${name}, which is no kind of key taken.`);
	}

	return algorithm;
}

/**
 * Read how many times a stored passkey says it signed.
 *
 * @param row - Row of the passkeys table.
 * @returns The count.
 */
function counterOf(row: Row): number {
	const value = row["counter"];

	if (typeof value !== "number" && typeof value !== "bigint") {
		throw new TypeError("Column counter is not a whole number.");
	}

	return Number(value);
}

/**
 * Read a stored passkey.
 *
 * @param row - Row of the passkeys table.
 * @returns The passkey.
 */
function passkeyOf(row: Row): Passkey {
	const lastUsedAt = optionalText(row, "last_used_at");

	return {
		id: opaqueText<CredentialId>(text(row, "id")),
		accountId: asIdentifier<AccountId>(text(row, "account_id")),
		publicKey: bytes(row, "public_key"),
		algorithm: algorithmOf(row),
		counter: counterOf(row),
		name: opaqueText<PasskeyName>(text(row, "name")),
		createdAt: instant(row, "created_at"),
		lastUsedAt: lastUsedAt.found ? found(instant(row, "last_used_at")) : absent,
	};
}

/**
 * Keep passkeys in SQLite. Each one gets the next number as it is added, so their order never depends on a clock.
 *
 * @param database - Open connection.
 * @returns The store.
 */
export function createSqlitePasskeys(database: DatabaseSync): PasskeyStore {
	const insert = database.prepare(
		"INSERT INTO passkeys (id, account_id, public_key, algorithm, counter, name, sequence, created_at) " +
			"VALUES (?, ?, ?, ?, ?, ?, (SELECT coalesce(max(sequence), 0) + 1 FROM passkeys), ?)",
	);

	const listOf = database.prepare("SELECT * FROM passkeys WHERE account_id = ? ORDER BY sequence");
	const byId = database.prepare("SELECT * FROM passkeys WHERE id = ?");
	const markUsed = database.prepare("UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?");
	const removeOf = database.prepare("DELETE FROM passkeys WHERE account_id = ? AND id = ?");
	const removeAll = database.prepare("DELETE FROM passkeys WHERE account_id = ?");

	return {
		insert(passkey) {
			try {
				insert.run(
					passkey.id,
					passkey.accountId,
					passkey.publicKey,
					passkey.algorithm,
					passkey.counter,
					passkey.name,
					passkey.createdAt.toISOString(),
				);
			} catch (error) {
				if (isUniqueViolation(error)) {
					return fail({ kind: "passkey-taken" });
				}

				throw error;
			}

			return succeed(undefined);
		},

		listOf(accountId) {
			return listOf.all(accountId).map(passkeyOf);
		},

		findById(id) {
			const row = byId.get(id);

			return row ? found(passkeyOf(row)) : absent;
		},

		markUsed(id, counter, at) {
			markUsed.run(counter, at.toISOString(), id);
		},

		deleteOf(accountId, id) {
			removeOf.run(accountId, id);
		},

		deleteAll(accountId) {
			removeAll.run(accountId);
		},
	};
}

/**
 * Read what a stored ceremony is for.
 *
 * @param row - Row of the passkey_ceremonies table.
 * @returns Its purpose.
 */
function purposeOf(row: Row): CeremonyPurpose {
	const accountId = optionalText(row, "account_id");

	return accountId.found ? { kind: "add", accountId: asIdentifier<AccountId>(accountId.value) } : { kind: "sign-in" };
}

/**
 * Read a stored ceremony.
 *
 * @param row - Row of the passkey_ceremonies table, if there is one.
 * @returns The ceremony, or that there is none.
 */
function ceremonyOf(row: Row | undefined): Lookup<Ceremony> {
	if (!row) {
		return absent;
	}

	return found({ challenge: opaqueText<Challenge>(text(row, "challenge")), purpose: purposeOf(row), expiresAt: instant(row, "expires_at") });
}

/**
 * Keep started ceremonies in SQLite. One that adds a passkey names its account; one that signs in names none.
 *
 * @param database - Open connection.
 * @returns The store.
 */
export function createSqliteCeremonies(database: DatabaseSync): CeremonyStore {
	const insert = database.prepare("INSERT INTO passkey_ceremonies (challenge, account_id, expires_at) VALUES (?, ?, ?)");
	const take = database.prepare("DELETE FROM passkey_ceremonies WHERE challenge = ? RETURNING challenge, account_id, expires_at");
	const removeExpired = database.prepare("DELETE FROM passkey_ceremonies WHERE expires_at <= ?");

	return {
		insert(ceremony) {
			insert.run(ceremony.challenge, ceremony.purpose.kind === "add" ? ceremony.purpose.accountId : null, ceremony.expiresAt.toISOString());
		},

		take(challenge) {
			return ceremonyOf(take.get(challenge));
		},

		deleteExpired(now) {
			removeExpired.run(now.toISOString());
		},
	};
}
