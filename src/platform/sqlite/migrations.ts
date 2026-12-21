import type { DatabaseSync } from "node:sqlite";

import { fail, type Result, succeed } from "#core/shared/domain/result";

import { inTransaction } from "./database";

/**
 * One step of the schema's history. Steps are applied once, in order, and never edited after release: a change to the
 * schema is a new step.
 */
export interface Migration {
	/**
	 * Unique name that sorts after every earlier step's, such as `0001-accounts`.
	 */
	readonly id: string;
	/**
	 * Statements that take the schema from the previous step to this one.
	 */
	readonly sql: string;
}

/**
 * Why a database could not be brought up to date: it already holds steps this code does not know, so a newer version of
 * the app wrote to it. Running older code on it could corrupt what the newer code stored.
 */
export interface MigrationFailure {
	readonly kind: "database-ahead";
	readonly unknown: readonly string[];
}

/**
 * Bring a database up to date: apply every step it has not seen yet, each in its own transaction together with the record
 * that it ran, so a failed step leaves no trace and the next start retries it. A history whose ids repeat or are out of
 * order is a programming error and throws before anything is applied.
 *
 * @param database - Open connection.
 * @param migrations - The schema's whole history, in order.
 * @returns The ids of the steps applied by this call.
 */
export function migrate(database: DatabaseSync, migrations: readonly Migration[]): Result<string[], MigrationFailure> {
	for (const [index, migration] of migrations.entries()) {
		const previous = migrations[index - 1];

		if (previous && previous.id >= migration.id) {
			throw new Error(`Migration ${migration.id} must sort after ${previous.id}.`);
		}
	}

	database.exec("CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL) STRICT");

	const seen = new Set(
		database
			.prepare("SELECT id FROM schema_migrations")
			.all()
			.map(function idOf(row) {
				return String(row["id"]);
			}),
	);

	const known = new Set(
		migrations.map(function idOf(migration) {
			return migration.id;
		}),
	);

	const unknown = [...seen].filter(function isUnknown(id) {
		return !known.has(id);
	});

	if (unknown.length > 0) {
		return fail({ kind: "database-ahead", unknown: unknown.toSorted() });
	}

	const record = database.prepare("INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)");
	const applied: string[] = [];

	for (const migration of migrations) {
		if (seen.has(migration.id)) {
			continue;
		}

		inTransaction(database, function apply() {
			database.exec(migration.sql);
			record.run(migration.id, new Date().toISOString());
		});

		applied.push(migration.id);
	}

	return succeed(applied);
}
