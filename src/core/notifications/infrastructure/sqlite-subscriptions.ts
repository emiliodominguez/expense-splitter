import type { DatabaseSync } from "node:sqlite";

import { asIdentifier, type SessionId } from "#core/shared/domain/identifiers";
import { opaqueText } from "#core/shared/domain/opaque";
import { type Row, text } from "#platform/sqlite/rows";

import type { KeptDevice, SubscriptionStore } from "../application/ports";
import type { PushEndpoint } from "../domain/subscription";

/**
 * Read a column of bytes.
 *
 * @param row - Row read from the database.
 * @param column - Column name.
 * @returns The bytes.
 */
function bytes(row: Row, column: string): Uint8Array {
	const value = row[column];

	if (!(value instanceof Uint8Array)) {
		throw new TypeError(`Column ${column} is not bytes.`);
	}

	return value;
}

/**
 * Read a stored device. What it holds was checked when it was written.
 *
 * @param row - Row of the push_subscriptions table.
 * @returns The device.
 */
function deviceOf(row: Row): KeptDevice {
	return {
		sessionId: asIdentifier<SessionId>(text(row, "session_id")),
		subscription: {
			endpoint: opaqueText<PushEndpoint>(text(row, "endpoint")),
			publicKey: bytes(row, "public_key"),
			secret: bytes(row, "secret"),
		},
	};
}

/**
 * Keep the devices to notify in SQLite. Each one gets the next number as it subscribes, so which came later never
 * depends on a clock.
 *
 * @param database - Open connection.
 * @returns The store.
 */
export function createSqliteSubscriptions(database: DatabaseSync): SubscriptionStore {
	const save = database.prepare(
		"INSERT INTO push_subscriptions (endpoint, account_id, session_id, public_key, secret, sequence, created_at) " +
			"VALUES (?, ?, ?, ?, ?, (SELECT coalesce(max(sequence), 0) + 1 FROM push_subscriptions), ?) " +
			"ON CONFLICT (endpoint) DO UPDATE SET account_id = excluded.account_id, session_id = excluded.session_id, public_key = excluded.public_key, secret = excluded.secret, " +
			"sequence = excluded.sequence, created_at = excluded.created_at",
	);

	const keepNewest = database.prepare(
		"DELETE FROM push_subscriptions WHERE account_id = ?1 AND endpoint NOT IN " +
			"(SELECT endpoint FROM push_subscriptions WHERE account_id = ?1 ORDER BY sequence DESC LIMIT ?2)",
	);

	const listOf = database.prepare("SELECT endpoint, session_id, public_key, secret FROM push_subscriptions WHERE account_id = ? ORDER BY sequence");
	const removeOf = database.prepare("DELETE FROM push_subscriptions WHERE account_id = ? AND endpoint = ?");
	const remove = database.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?");
	const removeAll = database.prepare("DELETE FROM push_subscriptions WHERE account_id = ?");

	return {
		save(accountId, sessionId, subscription, now) {
			save.run(subscription.endpoint, accountId, sessionId, subscription.publicKey, subscription.secret, now.toISOString());
		},

		keepNewest(accountId, count) {
			keepNewest.run(accountId, count);
		},

		listOf(accountId) {
			return listOf.all(accountId).map(deviceOf);
		},

		deleteOf(accountId, endpoint) {
			removeOf.run(accountId, endpoint);
		},

		delete(endpoint) {
			remove.run(endpoint);
		},

		deleteAll(accountId) {
			removeAll.run(accountId);
		},
	};
}
