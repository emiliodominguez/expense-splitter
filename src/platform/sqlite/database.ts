import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Where a database lives: a file that outlasts the process, or memory that lasts only as long as the connection.
 */
export type DatabaseLocation = { readonly kind: "file"; readonly path: string } | { readonly kind: "memory" };

/**
 * Open the SQLite database with the settings every connection needs: write-ahead logging so readers never block the
 * writer, enforced foreign keys, and a wait instead of an error when another connection holds the lock.
 *
 * @param location - Where the database lives.
 * @returns The open connection.
 */
export function openDatabase(location: DatabaseLocation): DatabaseSync {
	if (location.kind === "file") {
		mkdirSync(dirname(location.path), { recursive: true });
	}

	const database = new DatabaseSync(location.kind === "file" ? location.path : ":memory:");

	database.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;");

	return database;
}

/**
 * Run a unit of work in one transaction: everything it writes is kept together, or nothing is when it throws.
 *
 * @param database - Open connection.
 * @param work - What to do inside the transaction.
 * @returns Whatever the work returns.
 */
export function inTransaction<Value>(database: DatabaseSync, work: () => Value): Value {
	database.exec("BEGIN IMMEDIATE");

	try {
		const value = work();

		database.exec("COMMIT");

		return value;
	} catch (error) {
		database.exec("ROLLBACK");

		throw error;
	}
}

/**
 * Write a consistent copy of a live database to a new file while other connections keep using it.
 *
 * @param database - Open connection to the live database.
 * @param target - Path of the copy; it must not exist yet.
 */
export function writeSnapshot(database: DatabaseSync, target: string): void {
	database.prepare("VACUUM INTO ?").run(target);
}
