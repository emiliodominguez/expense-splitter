import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { accountSchema, sessionStateSchema } from "#contracts/accounts";
import type { InputOf, ProcedureName } from "#contracts/api";
import { failureSchema } from "#contracts/system";
import { createLog } from "#platform/log";

import { type RunningApp, startApp } from "../../src/server/app";
import { readEnvironment } from "../../src/server/environment";

const pageOrigin = "http://app.test";
const password = "correct horse battery";

let folder: string;
let running: RunningApp[];

/**
 * Start the app as the real process does, on this test's own database.
 *
 * @param variables - Settings the test changes.
 * @returns The running app; it is stopped when the test ends.
 */
async function start(variables: Readonly<Record<string, string>> = {}): Promise<RunningApp> {
	const environment = readEnvironment({
		PORT: "0",
		AMIGASTOS_DATABASE: join(folder, "data", "app.sqlite"),
		AMIGASTOS_WEB_DIR: join(folder, "web"),
		AMIGASTOS_ORIGINS: pageOrigin,
		...variables,
	});

	const started = await startApp(
		environment,
		"1.2.3",
		createLog(() => undefined),
	);

	if (!started.ok) {
		throw new Error(`Expected the app to start, got ${started.error.kind}`);
	}

	running.push(started.value);

	return started.value;
}

/**
 * What a call answered.
 */
interface Answered {
	readonly status: number;
	readonly body: unknown;
	/**
	 * The `Set-Cookie` header, or an empty text when the answer sets none.
	 */
	readonly setCookie: string;
	/**
	 * The `name=value` to send back as the `Cookie` header, taken from `Set-Cookie`.
	 */
	readonly cookie: string;
	readonly retryAfter: string | null;
}

/**
 * Send a request to the API exactly as given.
 *
 * @param app - The running app.
 * @param name - Procedure to call.
 * @param init - The request.
 * @returns What it answered.
 */
async function send(app: RunningApp, name: string, init: RequestInit): Promise<Answered> {
	const response = await fetch(`http://127.0.0.1:${app.port}/api/${name}`, init);
	const setCookie = response.headers.get("set-cookie") ?? "";

	return {
		status: response.status,
		body: await response.json(),
		setCookie,
		cookie: setCookie.split(";")[0] ?? "",
		retryAfter: response.headers.get("retry-after"),
	};
}

/**
 * Call a procedure the way the web app does.
 *
 * @param app - The running app.
 * @param name - Procedure to call.
 * @param input - Its input.
 * @param headers - Headers to add or replace, such as the session cookie.
 * @returns What it answered.
 */
async function call<Name extends ProcedureName>(
	app: RunningApp,
	name: Name,
	input: InputOf<Name>,
	headers: Readonly<Record<string, string>> = {},
): Promise<Answered> {
	return send(app, name, {
		method: "POST",
		headers: { "Content-Type": "application/json", Origin: pageOrigin, ...headers },
		body: JSON.stringify(input),
	});
}

/**
 * Open an account and return the cookie of its first session.
 *
 * @param app - The running app.
 * @param email - Its address.
 * @returns The `Cookie` header value.
 */
async function signUp(app: RunningApp, email = "ana@example.com"): Promise<string> {
	const answered = await call(app, "accounts/sign-up", { email, name: "Ana", password, locale: "es-AR" });

	expect(answered.status).toBe(200);

	return answered.cookie;
}

beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "amigastos-api-"));
	mkdirSync(join(folder, "web"));
	writeFileSync(join(folder, "web", "index.html"), "<!doctype html><title>app</title>");
	running = [];
});

afterEach(async () => {
	await Promise.all(running.map((app) => app.stop()));
	rmSync(folder, { recursive: true, force: true });
});

describe("opening an account", () => {
	test("signs the device in with a cookie scripts cannot read, and the session knows the account", async () => {
		const app = await start();
		const answered = await call(app, "accounts/sign-up", { email: " Ana@Example.com ", name: "Ana", password, locale: "pt-BR" });

		expect(answered.status).toBe(200);
		expect(accountSchema.parse(answered.body)).toMatchObject({ email: "ana@example.com", name: "Ana", locale: "pt-BR" });
		expect(answered.setCookie).toMatch(/^amigastos_session=[\w-]{20,}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000$/u);

		const session = await call(app, "accounts/session", {}, { Cookie: answered.cookie });

		expect(sessionStateSchema.parse(session.body)).toMatchObject({ kind: "signed-in", account: { email: "ana@example.com" } });
		expect(session.setCookie).toBe("");
	});

	test("marks the cookie Secure when the app is served over HTTPS", async () => {
		const app = await start({ AMIGASTOS_ORIGINS: "https://app.test" });

		const answered = await call(
			app,
			"accounts/sign-up",
			{ email: "ana@example.com", name: "Ana", password, locale: "en" },
			{ Origin: "https://app.test" },
		);

		expect(answered.setCookie).toMatch(/; Secure$/u);
	});

	test.each([
		{
			why: "an address that is not one",
			input: { email: "ana", name: "Ana", password },
			status: 422,
			failure: { code: "errors.invalid-email", params: {} },
		},
		{
			why: "an empty name",
			input: { email: "ana@example.com", name: "  ", password },
			status: 422,
			failure: { code: "errors.invalid-name", params: {} },
		},
		{
			why: "a short password",
			input: { email: "ana@example.com", name: "Ana", password: "short" },
			status: 422,
			failure: { code: "errors.password-too-short", params: { minimum: 10 } },
		},
		{
			why: "a password longer than any real one",
			input: { email: "ana@example.com", name: "Ana", password: "x".repeat(201) },
			status: 422,
			failure: { code: "errors.password-too-long", params: { maximum: 200 } },
		},
	])("refuses $why, saying which rule it broke, and signs nobody in", async ({ input, status, failure }) => {
		const app = await start();
		const answered = await call(app, "accounts/sign-up", { ...input, locale: "en" });

		expect(answered.status).toBe(status);
		expect(failureSchema.parse(answered.body)).toEqual(failure);
		expect(answered.setCookie).toBe("");
	});

	test("refuses an address that already has an account, whatever its letter case", async () => {
		const app = await start();

		await signUp(app);

		const answered = await call(app, "accounts/sign-up", { email: "ANA@example.com", name: "Other", password, locale: "en" });

		expect(answered.status).toBe(409);
		expect(failureSchema.parse(answered.body)).toEqual({ code: "errors.email-taken", params: {} });
	});
});

describe("signing in and out", () => {
	test("signing out ends the session and takes the cookie away; signing in starts a new one", async () => {
		const app = await start();
		const first = await signUp(app);
		const out = await call(app, "accounts/sign-out", {}, { Cookie: first });

		expect(out.status).toBe(200);
		expect(out.setCookie).toMatch(/^amigastos_session=; .*Max-Age=0$/u);

		// The old cookie is of no use any more, and the server says so by removing it.
		const stale = await call(app, "accounts/session", {}, { Cookie: first });

		expect(sessionStateSchema.parse(stale.body)).toEqual({ kind: "signed-out" });
		expect(stale.setCookie).toMatch(/Max-Age=0$/u);

		const back = await call(app, "accounts/sign-in", { email: "ana@example.com", password });

		expect(back.status).toBe(200);
		expect(back.cookie).not.toBe(first);

		const session = await call(app, "accounts/session", {}, { Cookie: back.cookie });

		expect(sessionStateSchema.parse(session.body)).toMatchObject({ kind: "signed-in" });
	});

	test.each([
		{ why: "a wrong password", input: { email: "ana@example.com", password: "not the password" } },
		{ why: "an address with no account", input: { email: "nobody@example.com", password } },
		{ why: "an address that is not one", input: { email: "ana", password } },
		{ why: "a password longer than any real one", input: { email: "ana@example.com", password: "x".repeat(500) } },
	])("answers $why the same way, so nothing tells which part was wrong", async ({ input }) => {
		const app = await start();

		await signUp(app);

		const answered = await call(app, "accounts/sign-in", input);

		expect(answered.status).toBe(401);
		expect(failureSchema.parse(answered.body)).toEqual({ code: "errors.invalid-credentials", params: {} });
		expect(answered.setCookie).toBe("");
	});

	test("a session outlives a restart of the server", async () => {
		const first = await start();
		const cookie = await signUp(first);

		await first.stop();

		const second = await start();
		const session = await call(second, "accounts/session", {}, { Cookie: cookie });

		expect(sessionStateSchema.parse(session.body)).toMatchObject({ kind: "signed-in", account: { name: "Ana" } });
	});
});

describe("what needs a signed-in device", () => {
	test.each([
		{ name: "accounts/sign-out", input: {} },
		{ name: "accounts/update-profile", input: { name: "Ana", locale: "en", paymentAlias: null } },
		{ name: "accounts/change-password", input: { currentPassword: password, newPassword: "another long password" } },
		{ name: "accounts/delete", input: { password } },
	] as const)("$name refuses a device that is not", async ({ name, input }) => {
		const app = await start();
		const answered = await call(app, name, input);

		expect(answered.status).toBe(401);
		expect(failureSchema.parse(answered.body)).toEqual({ code: "errors.not-signed-in", params: {} });
	});

	test("changing the profile changes what the session shows", async () => {
		const app = await start();
		const cookie = await signUp(app);

		const updated = await call(
			app,
			"accounts/update-profile",
			{ name: "  Ana María ", locale: "en", paymentAlias: " ana.mp " },
			{ Cookie: cookie },
		);

		expect(accountSchema.parse(updated.body)).toMatchObject({ name: "Ana María", locale: "en", paymentAlias: "ana.mp" });

		const session = await call(app, "accounts/session", {}, { Cookie: cookie });

		expect(sessionStateSchema.parse(session.body)).toMatchObject({
			kind: "signed-in",
			account: { name: "Ana María", locale: "en", paymentAlias: "ana.mp" },
		});

		const cleared = await call(app, "accounts/update-profile", { name: "Ana María", locale: "en", paymentAlias: null }, { Cookie: cookie });

		expect(accountSchema.parse(cleared.body).paymentAlias).toBeNull();
	});

	test.each(["", "   ", "a".repeat(61)])("the alias %j is refused, saying how long one may be", async (paymentAlias) => {
		const app = await start();
		const cookie = await signUp(app);
		const answered = await call(app, "accounts/update-profile", { name: "Ana", locale: "en", paymentAlias }, { Cookie: cookie });

		expect(answered.status).toBe(422);
		expect(failureSchema.parse(answered.body)).toEqual({ code: "errors.invalid-payment-alias", params: { maximum: 60 } });
	});

	test("changing the password needs the current one, keeps this device in and signs the others out", async () => {
		const app = await start();
		const here = await signUp(app);
		const there = (await call(app, "accounts/sign-in", { email: "ana@example.com", password })).cookie;
		const next = "another long password";
		const wrong = await call(app, "accounts/change-password", { currentPassword: "not the password", newPassword: next }, { Cookie: here });

		expect(wrong.status).toBe(403);
		expect(failureSchema.parse(wrong.body)).toEqual({ code: "errors.wrong-password", params: {} });

		const weak = await call(app, "accounts/change-password", { currentPassword: password, newPassword: "short" }, { Cookie: here });

		expect(failureSchema.parse(weak.body)).toEqual({ code: "errors.password-too-short", params: { minimum: 10 } });

		const changed = await call(app, "accounts/change-password", { currentPassword: password, newPassword: next }, { Cookie: here });

		expect(changed.status).toBe(200);

		const [mine, other, old, fresh] = await Promise.all([
			call(app, "accounts/session", {}, { Cookie: here }),
			call(app, "accounts/session", {}, { Cookie: there }),
			call(app, "accounts/sign-in", { email: "ana@example.com", password }),
			call(app, "accounts/sign-in", { email: "ana@example.com", password: next }),
		]);

		expect(sessionStateSchema.parse(mine.body).kind).toBe("signed-in");
		expect(sessionStateSchema.parse(other.body).kind).toBe("signed-out");
		expect(old.status).toBe(401);
		expect(fresh.status).toBe(200);
	});

	test("deleting the account needs the password, then nothing of it is left", async () => {
		const app = await start();
		const cookie = await signUp(app);
		const wrong = await call(app, "accounts/delete", { password: "not the password" }, { Cookie: cookie });

		expect(wrong.status).toBe(403);

		const deleted = await call(app, "accounts/delete", { password }, { Cookie: cookie });

		expect(deleted.status).toBe(200);
		expect(deleted.setCookie).toMatch(/Max-Age=0$/u);

		const session = await call(app, "accounts/session", {}, { Cookie: cookie });

		expect(sessionStateSchema.parse(session.body)).toEqual({ kind: "signed-out" });
		expect((await call(app, "accounts/sign-in", { email: "ana@example.com", password })).status).toBe(401);
		// The address is free again.
		expect((await call(app, "accounts/sign-up", { email: "ana@example.com", name: "Ana", password, locale: "en" })).status).toBe(200);
	});
});

describe("requests the API does not take", () => {
	const body = JSON.stringify({});
	const json = { "Content-Type": "application/json" };

	test.each([
		{ why: "a page of another site", headers: { ...json, Origin: "http://evil.test" } },
		{ why: "no page named at all", headers: json },
	])("refuses a call from $why, even with a live session", async ({ headers }) => {
		const app = await start();
		const cookie = await signUp(app);
		const answered = await send(app, "accounts/sign-out", { method: "POST", headers: { ...headers, Cookie: cookie }, body });

		expect(answered.status).toBe(403);
		expect(failureSchema.parse(answered.body)).toEqual({ code: "errors.forbidden-origin", params: {} });

		const session = await call(app, "accounts/session", {}, { Cookie: cookie });

		expect(sessionStateSchema.parse(session.body).kind).toBe("signed-in");
	});

	test.each([
		{ why: "a method other than POST", name: "accounts/session", init: { method: "GET", headers: { ...json, Origin: pageOrigin } } },
		{
			why: "a body that is not declared JSON",
			name: "accounts/session",
			init: { method: "POST", headers: { "Content-Type": "text/plain", Origin: pageOrigin }, body },
		},
		{ why: "a body that is not JSON", name: "accounts/session", init: { method: "POST", headers: { ...json, Origin: pageOrigin }, body: "{" } },
		{
			why: "a field the procedure does not take",
			name: "accounts/session",
			init: { method: "POST", headers: { ...json, Origin: pageOrigin }, body: JSON.stringify({ extra: true }) },
		},
		{
			why: "a body larger than any procedure needs",
			name: "accounts/sign-in",
			init: { method: "POST", headers: { ...json, Origin: pageOrigin }, body: JSON.stringify({ email: "a".repeat(70_000), password }) },
		},
	])("answers $why as a bad request", async ({ name, init }) => {
		const app = await start();
		const answered = await send(app, name, init);

		expect(answered.status).toBe(400);
		expect(failureSchema.parse(answered.body)).toEqual({ code: "errors.bad-request", params: {} });
	});

	test("answers a procedure that does not exist as not found", async () => {
		const app = await start();
		const answered = await send(app, "accounts/nothing", { method: "POST", headers: { ...json, Origin: pageOrigin }, body });

		expect(answered.status).toBe(404);
		expect(failureSchema.parse(answered.body)).toEqual({ code: "errors.not-found", params: {} });
	});
});

describe("guessing passwords", () => {
	const guess = { email: "not an address", password: "a guess" };

	test("is cut off after twenty tries from one address, with the wait stated, while other calls go on", async () => {
		const app = await start();

		const tries = await Promise.all(Array.from({ length: 20 }, async () => call(app, "accounts/sign-in", guess)));

		expect(new Set(tries.map((answered) => answered.status))).toEqual(new Set([401]));

		const limited = await call(app, "accounts/sign-in", guess);
		const failure = failureSchema.parse(limited.body);

		expect(limited.status).toBe(429);
		expect(failure.code).toBe("errors.too-many-requests");
		expect(failure.params).toEqual({ seconds: Number(limited.retryAfter) });
		expect(Number(limited.retryAfter)).toBeGreaterThan(0);
		expect((await call(app, "accounts/session", {})).status).toBe(200);
	});

	test("counts per client address the proxy reports, only when the server is told to trust it", async () => {
		const trusting = await start({ AMIGASTOS_TRUST_PROXY: "true" });

		await Promise.all(Array.from({ length: 20 }, async () => call(trusting, "accounts/sign-in", guess, { "X-Real-IP": "203.0.113.1" })));

		expect((await call(trusting, "accounts/sign-in", guess, { "X-Real-IP": "203.0.113.1" })).status).toBe(429);
		expect((await call(trusting, "accounts/sign-in", guess, { "X-Real-IP": "203.0.113.2" })).status).toBe(401);

		await trusting.stop();

		const direct = await start();

		await Promise.all(Array.from({ length: 20 }, async () => call(direct, "accounts/sign-in", guess, { "X-Real-IP": "203.0.113.1" })));

		// A client cannot buy more tries by naming another address itself.
		expect((await call(direct, "accounts/sign-in", guess, { "X-Real-IP": "203.0.113.2" })).status).toBe(429);
	});
});
