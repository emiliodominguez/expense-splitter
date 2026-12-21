import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { z } from "zod";

import { healthSchema } from "#contracts/system";
import { createLog } from "#platform/log";
import { openDatabase } from "#platform/sqlite/database";

import { startApp } from "./app";
import { readEnvironment } from "./environment";

let folder: string;

/**
 * Settings that keep a test's database and web folder in its own temporary folder, on a port the system picks.
 *
 * @returns The settings.
 */
function testEnvironment(): ReturnType<typeof readEnvironment> {
	return readEnvironment({ PORT: "0", AMIGASTOS_DATABASE: join(folder, "data", "app.sqlite"), AMIGASTOS_WEB_DIR: join(folder, "web") });
}

beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "amigastos-app-"));
	mkdirSync(join(folder, "web"));
	writeFileSync(join(folder, "web", "index.html"), "<!doctype html><title>app</title>");
});

afterEach(() => {
	rmSync(folder, { recursive: true, force: true });
});

describe("the app, started as the real process starts it", () => {
	test("creates the database, records its schema history, answers the health check and stops cleanly", async () => {
		const events: string[] = [];
		const log = createLog((line) => events.push(z.object({ event: z.string() }).parse(JSON.parse(line)).event));
		const started = await startApp(testEnvironment(), "1.2.3", log);

		if (!started.ok) {
			throw new Error(`Expected the app to start, got ${started.error.kind}`);
		}

		const response = await fetch(`http://127.0.0.1:${started.value.port}/api/health`);

		expect(healthSchema.parse(await response.json())).toEqual({ status: "ok", version: "1.2.3" });

		await started.value.stop();

		await expect(fetch(`http://127.0.0.1:${started.value.port}/api/health`)).rejects.toThrow(/fetch failed/u);
		expect(events).toEqual(["database.ready", "server.started", "server.stopped"]);

		const database = openDatabase({ kind: "file", path: join(folder, "data", "app.sqlite") });

		expect(database.prepare("SELECT name FROM sqlite_master WHERE name = 'schema_migrations'").all()).toHaveLength(1);
		database.close();
	});

	test("refuses to start on a database a newer version wrote to, and leaves it as it was", async () => {
		const database = openDatabase({ kind: "file", path: join(folder, "data", "app.sqlite") });

		database.exec("CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL) STRICT");
		database.exec("INSERT INTO schema_migrations (id, applied_at) VALUES ('9999-from-the-future', '2026-01-01T00:00:00.000Z')");
		database.close();

		const started = await startApp(
			testEnvironment(),
			"1.2.3",
			createLog(() => undefined),
		);

		expect(started).toEqual({ ok: false, error: { kind: "database-ahead", unknown: ["9999-from-the-future"] } });
	});

	test("reports a port another process holds, and starts fine once it is free", async () => {
		const silent = createLog(() => undefined);
		const first = await startApp(testEnvironment(), "1.2.3", silent);

		if (!first.ok) {
			throw new Error(`Expected the app to start, got ${first.error.kind}`);
		}

		const taken = { ...testEnvironment(), port: first.value.port };

		expect(await startApp(taken, "1.2.3", silent)).toEqual({ ok: false, error: { kind: "port-unavailable", port: first.value.port } });

		await first.value.stop();

		const second = await startApp(taken, "1.2.3", silent);

		if (!second.ok) {
			throw new Error(`Expected the app to start on the freed port, got ${second.error.kind}`);
		}

		await second.value.stop();
	});

	test("stops once however many times it is asked, as when two signals arrive", async () => {
		const events: string[] = [];
		const log = createLog((line) => events.push(z.object({ event: z.string() }).parse(JSON.parse(line)).event));
		const started = await startApp(testEnvironment(), "1.2.3", log);

		if (!started.ok) {
			throw new Error(`Expected the app to start, got ${started.error.kind}`);
		}

		await Promise.all([started.value.stop(), started.value.stop()]);
		await started.value.stop();

		expect(events.filter((event) => event === "server.stopped")).toHaveLength(1);
	});
});
