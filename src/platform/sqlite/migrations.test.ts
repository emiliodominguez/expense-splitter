import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, test } from "vitest";

import { openDatabase, writeSnapshot } from "./database";
import { migrate, type Migration } from "./migrations";

const notes: Migration = { id: "0001-notes", sql: "CREATE TABLE notes (id TEXT PRIMARY KEY) STRICT" };
const tags: Migration = { id: "0002-tags", sql: "CREATE TABLE tags (id TEXT PRIMARY KEY) STRICT" };
const broken: Migration = { id: "0003-broken", sql: "CREATE TABLE halfway (id TEXT PRIMARY KEY) STRICT; CREATE TABLE notes (id TEXT) STRICT" };

/**
 * Names of the tables a database holds.
 *
 * @param database - Open connection.
 * @returns Table names, sorted.
 */
function tablesOf(database: ReturnType<typeof openDatabase>): string[] {
	return database
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
		.all()
		.map((row) => String(row["name"]));
}

describe("migrate", () => {
	test("applies every step in order and reports them", () => {
		const database = openDatabase({ kind: "memory" });

		expect(migrate(database, [notes, tags])).toEqual({ ok: true, value: ["0001-notes", "0002-tags"] });
		expect(tablesOf(database)).toEqual(["notes", "schema_migrations", "tags"]);
	});

	test("applies only the steps a database has not seen", () => {
		const database = openDatabase({ kind: "memory" });

		migrate(database, [notes]);

		expect(migrate(database, [notes, tags])).toEqual({ ok: true, value: ["0002-tags"] });
		expect(migrate(database, [notes, tags])).toEqual({ ok: true, value: [] });
	});

	test("leaves no trace of a step that fails, so the next start retries it", () => {
		const database = openDatabase({ kind: "memory" });

		expect(() => migrate(database, [notes, broken])).toThrow(/notes/u);
		expect(tablesOf(database)).toEqual(["notes", "schema_migrations"]);
		expect(migrate(database, [notes, tags])).toEqual({ ok: true, value: ["0002-tags"] });
	});

	test("refuses a database that holds steps this code does not know, and changes nothing", () => {
		const database = openDatabase({ kind: "memory" });

		migrate(database, [notes, tags]);

		expect(migrate(database, [notes])).toEqual({ ok: false, error: { kind: "database-ahead", unknown: ["0002-tags"] } });
		expect(tablesOf(database)).toEqual(["notes", "schema_migrations", "tags"]);
	});

	test.each([
		{ name: "repeated", history: [notes, notes] },
		{ name: "out of order", history: [tags, notes] },
	])("throws on a history with $name ids before applying anything", ({ history }) => {
		const database = openDatabase({ kind: "memory" });

		expect(() => migrate(database, history)).toThrow(/must sort after/u);
		expect(tablesOf(database)).toEqual([]);
	});
});

describe("writeSnapshot", () => {
	test("copies what the live database holds into a file another connection can read", () => {
		const folder = mkdtempSync(join(tmpdir(), "amigastos-snapshot-"));

		try {
			const live = openDatabase({ kind: "file", path: join(folder, "live.sqlite") });

			migrate(live, [notes]);
			live.prepare("INSERT INTO notes (id) VALUES (?)").run("kept");
			writeSnapshot(live, join(folder, "copy.sqlite"));
			live.close();

			const copy = openDatabase({ kind: "file", path: join(folder, "copy.sqlite") });

			expect(copy.prepare("SELECT id FROM notes").all()).toEqual([{ id: "kept" }]);
			copy.close();
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});
});
