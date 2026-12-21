import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { workerAddress } from "#contracts/paths";
import { failureSchema, healthSchema } from "#contracts/system";
import { createLog } from "#platform/log";

import { sendFailure } from "./api/router";
import { createHttpServer } from "./http";

let folder: string;
let server: Server;
let origin: string;

beforeAll(async () => {
	// The web folder sits beside a file the server must never reach.
	folder = mkdtempSync(join(tmpdir(), "amigastos-"));
	mkdirSync(join(folder, "web", "assets"), { recursive: true });
	writeFileSync(join(folder, "web", "index.html"), "<!doctype html><title>app</title>");
	writeFileSync(join(folder, "web", "assets", "app-abc123.js"), "export {};");
	writeFileSync(join(folder, "web", workerAddress), "self.addEventListener('fetch', () => {});");
	writeFileSync(join(folder, "outside.txt"), "secret");

	server = createHttpServer({
		webRoot: join(folder, "web"),
		version: "9.9.9",
		api: (_pathname, _request, response) => {
			sendFailure(response, { code: "errors.not-found", params: {} });

			return Promise.resolve();
		},
		live: (_pathname, _request, response) => {
			sendFailure(response, { code: "errors.not-found", params: {} });
		},
		avatars: (_pathname, _request, response) => {
			sendFailure(response, { code: "errors.not-signed-in", params: {} });
		},
		log: createLog(() => undefined),
	});

	await new Promise<void>((resolve) => {
		server.listen(0, "127.0.0.1", resolve);
	});

	const address = server.address();

	if (address === null || typeof address === "string") {
		throw new Error("The test server has no port.");
	}

	origin = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
	await new Promise((resolve) => {
		server.close(resolve);
	});

	rmSync(folder, { recursive: true, force: true });
});

describe("http server", () => {
	test("reports its health and version", async () => {
		const response = await fetch(`${origin}/api/health`);

		expect(response.status).toBe(200);
		expect(healthSchema.parse(await response.json())).toEqual({ status: "ok", version: "9.9.9" });
	});

	test.each(["/api", "/api/nothing-here", "/api/health/extra"])(
		"answers the unknown API path %s with a coded failure, never the page",
		async (path) => {
			const response = await fetch(origin + path);

			expect(response.status).toBe(404);
			expect(failureSchema.parse(await response.json())).toEqual({ code: "errors.not-found", params: {} });
		},
	);

	test.each(["/", "/groups/abc", "/sign-in", "/release-1.2"])("serves the page for %s, a route the app handles in the browser", async (path) => {
		const response = await fetch(origin + path);

		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
		expect(response.headers.get("cache-control")).toBe("no-cache");
	});

	test("serves hashed assets as immutable", async () => {
		const response = await fetch(`${origin}/assets/app-abc123.js`);

		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
		expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
	});

	test("serves the worker as a script that is asked for again each time, so a new version reaches phones", async () => {
		const response = await fetch(origin + workerAddress);

		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
		expect(response.headers.get("cache-control")).toBe("no-cache");
	});

	test("answers a missing asset with 404 instead of the page", async () => {
		expect((await fetch(`${origin}/assets/gone-000.js`)).status).toBe(404);
	});

	test.each(["/..%2Foutside.txt", "/%2e%2e%2Foutside.txt", "/assets/..%2F..%2Foutside.txt", "/assets/%2e%2e%2f%2e%2e%2foutside.txt"])(
		"never serves the file outside the web folder for %s",
		async (path) => {
			const response = await fetch(origin + path);

			expect(await response.text()).not.toContain("secret");
		},
	);

	test.each(["/", "/api/health", "/assets/gone-000.js"])("sends the security headers on %s", async (path) => {
		const response = await fetch(origin + path);

		expect(response.headers.get("content-security-policy")).toContain("default-src 'self'");
		expect(response.headers.get("x-content-type-options")).toBe("nosniff");
	});

	test("refuses to write through the page routes", async () => {
		expect((await fetch(`${origin}/groups`, { method: "POST" })).status).toBe(405);
	});

	test.each(["/%E0%A4%A", "/%00", "/assets/a%00.js"])("answers the malformed path %s with a coded failure", async (path) => {
		const response = await fetch(origin + path);

		expect(response.status).toBe(400);
		expect(failureSchema.parse(await response.json())).toEqual({ code: "errors.bad-request", params: {} });
	});
});
