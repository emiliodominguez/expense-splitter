import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { accountSchema, sessionStateSchema } from "#contracts/accounts";
import type { InputOf, ProcedureName } from "#contracts/api";
import { failureSchema } from "#contracts/system";
import { createLog } from "#platform/log";
import { type MailCatcher, startMailCatcher } from "#platform/mail/catcher";

import { type RunningApp, startApp } from "../../src/server/app";
import { readEnvironment } from "../../src/server/environment";

const pageOrigin = "http://app.test";
const password = "correct horse battery";

let folder: string;
let running: RunningApp[];
let catchers: MailCatcher[];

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
	catchers = [];
});

afterEach(async () => {
	await Promise.all(running.map((app) => app.stop()));

	for (const catcher of catchers) {
		catcher.close();
	}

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
		{ name: "accounts/set-avatar", input: { image: "/9j/4A==" } },
		{ name: "accounts/remove-avatar", input: {} },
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

/**
 * Fetch a picture by its key.
 *
 * @param app - The running app.
 * @param key - The picture's key.
 * @param headers - Headers to send, such as the session cookie.
 * @param method - How to ask.
 * @returns The answer.
 */
async function fetchPicture(app: RunningApp, key: string, headers: Readonly<Record<string, string>> = {}, method = "GET"): Promise<Response> {
	return fetch(`http://127.0.0.1:${app.port}/api/avatars/${key}`, { method, headers });
}

/**
 * The key of the picture an answer says the account wears.
 *
 * @param answered - What a procedure answered.
 * @returns The key; fails the test when the account wears none.
 */
function keyOf(answered: Answered): string {
	const { avatar } = accountSchema.parse(answered.body);

	if (avatar === null) {
		throw new Error("The account wears no picture.");
	}

	return avatar;
}

/**
 * The picture the session of a device says its account wears.
 *
 * @param app - The running app.
 * @param cookie - The device's session cookie.
 * @returns The picture's key, or null when the account wears none.
 */
async function wornBy(app: RunningApp, cookie: string): Promise<string | null> {
	const state = sessionStateSchema.parse((await call(app, "accounts/session", {}, { Cookie: cookie })).body);

	if (state.kind !== "signed-in") {
		throw new Error("The device is not signed in.");
	}

	return state.account.avatar;
}

describe("a person's picture", () => {
	const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
	const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

	test("is worn, fetched by signed-in devices for keeps, changed and taken off", async () => {
		const app = await start();
		const cookie = await signUp(app);
		const other = await signUp(app, "beto@example.com");

		expect(await wornBy(app, cookie)).toBeNull();

		const key = keyOf(await call(app, "accounts/set-avatar", { image: jpeg.toString("base64") }, { Cookie: cookie }));

		expect(await wornBy(app, cookie)).toBe(key);

		// Whoever is signed in and knows the key sees the picture: the people of one's groups are told it.
		const fetched = await fetchPicture(app, key, { Cookie: other });

		expect(fetched.status).toBe(200);
		expect(fetched.headers.get("content-type")).toBe("image/jpeg");
		expect(fetched.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
		expect(fetched.headers.get("x-content-type-options")).toBe("nosniff");
		expect(Buffer.from(await fetched.arrayBuffer()).equals(jpeg)).toBe(true);

		const head = await fetchPicture(app, key, { Cookie: cookie }, "HEAD");

		expect(head.status).toBe(200);
		expect(head.headers.get("content-length")).toBe(String(jpeg.length));
		expect(await head.text()).toBe("");

		const changed = keyOf(await call(app, "accounts/set-avatar", { image: png.toString("base64") }, { Cookie: cookie }));

		expect(changed).not.toBe(key);
		expect((await fetchPicture(app, key, { Cookie: cookie })).status).toBe(404);
		expect((await fetchPicture(app, changed, { Cookie: cookie })).headers.get("content-type")).toBe("image/png");

		const bare = await call(app, "accounts/remove-avatar", {}, { Cookie: cookie });

		expect(accountSchema.parse(bare.body).avatar).toBeNull();
		expect((await fetchPicture(app, changed, { Cookie: cookie })).status).toBe(404);
	});

	test("is shown to nobody who is not signed in, and is not changed by fetching", async () => {
		const app = await start();
		const cookie = await signUp(app);
		const key = keyOf(await call(app, "accounts/set-avatar", { image: jpeg.toString("base64") }, { Cookie: cookie }));

		const unsigned = await fetchPicture(app, key);

		expect(unsigned.status).toBe(401);
		expect(failureSchema.parse(await unsigned.json())).toEqual({ code: "errors.not-signed-in", params: {} });
		expect((await fetchPicture(app, key, { Cookie: "amigastos_session=made-up" })).status).toBe(401);
		expect((await fetchPicture(app, key, { Cookie: cookie }, "POST")).status).toBe(404);
		expect((await fetchPicture(app, key, { Cookie: cookie }, "DELETE")).status).toBe(404);
		expect((await fetchPicture(app, `${key}/more`, { Cookie: cookie })).status).toBe(404);
		expect((await fetchPicture(app, "", { Cookie: cookie })).status).toBe(404);
		expect((await fetchPicture(app, "no-such-key", { Cookie: cookie })).status).toBe(404);
		expect((await fetchPicture(app, key, { Cookie: cookie })).status).toBe(200);
	});

	test.each([
		["not base64", "not base64!"],
		["base64 cut short", "/9j/4A="],
		["nothing", ""],
		["a GIF", Buffer.from("GIF89a").toString("base64")],
		["a page of markup", Buffer.from("<svg onload='alert(1)'/>").toString("base64")],
		["too heavy", Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(40 * 1024 - 2)]).toString("base64")],
	])("that is %s is refused, saying how heavy one may be", async (_what, image) => {
		const app = await start();
		const cookie = await signUp(app);
		const answered = await call(app, "accounts/set-avatar", { image }, { Cookie: cookie });

		expect(answered.status).toBe(422);
		expect(failureSchema.parse(answered.body)).toEqual({ code: "errors.invalid-avatar", params: { kilobytes: 40 } });
		expect(await wornBy(app, cookie)).toBeNull();
	});

	test("as heavy as one may be is taken", async () => {
		const app = await start();
		const cookie = await signUp(app);
		const heaviest = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(40 * 1024 - 3)]);
		const answered = await call(app, "accounts/set-avatar", { image: heaviest.toString("base64") }, { Cookie: cookie });

		expect(answered.status).toBe(200);
		expect(Buffer.from(await (await fetchPicture(app, keyOf(answered), { Cookie: cookie })).arrayBuffer()).equals(heaviest)).toBe(true);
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

/**
 * Start the app beside a mail server that keeps what it is sent.
 *
 * @param answers - What the mail server says to each command, when not the usual.
 * @returns The app and the mail server.
 */
async function startWithMail(answers: Readonly<Record<string, string>> = {}): Promise<{ app: RunningApp; mail: MailCatcher }> {
	const mail = await startMailCatcher(answers);

	catchers.push(mail);

	const app = await start({ AMIGASTOS_MAIL_URL: `smtp://127.0.0.1:${mail.port}`, AMIGASTOS_MAIL_FROM: "amigastos@app.test" });

	return { app, mail };
}

/**
 * Wait for the mail server to have accepted a number of messages.
 *
 * @param mail - The mail server.
 * @param count - How many.
 * @returns The text of the last one.
 */
async function mailed(mail: MailCatcher, count: number): Promise<string> {
	await expect.poll(() => mail.texts().length, { timeout: 2000 }).toBe(count);

	return mail.texts().at(-1) ?? "";
}

describe("a forgotten password", () => {
	test("a mailed link, in the account's language, sets a new password and signs the device in", async () => {
		const { app, mail } = await startWithMail();
		const old = await signUp(app);

		expect(await call(app, "accounts/request-reset", { email: "Ana@Example.com" })).toMatchObject({ status: 200, body: {}, setCookie: "" });

		const text = await mailed(mail, 1);
		const [, token = ""] = /http:\/\/app\.test\/reset#(\S+)/u.exec(text) ?? [];

		expect(text).toContain("Hola Ana:");
		expect(text).toContain("30 minutos");
		expect(mail.received).toContain("RCPT TO:<ana@example.com>");
		expect(token).not.toBe("");

		const reset = await call(app, "accounts/reset-password", { token, newPassword: "a brand new passphrase" });

		expect(reset.status).toBe(200);
		expect(accountSchema.parse(reset.body).email).toBe("ana@example.com");
		expect(sessionStateSchema.parse((await call(app, "accounts/session", {}, { Cookie: reset.cookie })).body).kind).toBe("signed-in");
		expect(sessionStateSchema.parse((await call(app, "accounts/session", {}, { Cookie: old })).body).kind).toBe("signed-out");
		expect((await call(app, "accounts/sign-in", { email: "ana@example.com", password })).status).toBe(401);

		const again = await call(app, "accounts/reset-password", { token, newPassword: "yet another passphrase" });

		expect(again.status).toBe(410);
		expect(failureSchema.parse(again.body).code).toBe("errors.invalid-reset");
	});

	test.each(["nobody@example.com", "not an address"])("asking for %j answers the same and mails nothing", async (email) => {
		const { app, mail } = await startWithMail();

		await signUp(app);

		expect(await call(app, "accounts/request-reset", { email })).toMatchObject({ status: 200, body: {} });
		expect(await call(app, "accounts/request-reset", { email: "ana@example.com" })).toMatchObject({ status: 200, body: {} });

		await mailed(mail, 1);

		expect(mail.received.filter((line) => line.startsWith("RCPT"))).toEqual(["RCPT TO:<ana@example.com>"]);
	});

	test("a new password that breaks the rules is refused and the link still works", async () => {
		const { app, mail } = await startWithMail();

		await signUp(app);
		await call(app, "accounts/request-reset", { email: "ana@example.com" });

		const [, token = ""] = /reset#(\S+)/u.exec(await mailed(mail, 1)) ?? [];
		const short = await call(app, "accounts/reset-password", { token, newPassword: "short" });

		expect(short.status).toBe(422);
		expect(failureSchema.parse(short.body).code).toBe("errors.password-too-short");
		expect((await call(app, "accounts/reset-password", { token, newPassword: "a brand new passphrase" })).status).toBe(200);
	});

	test("a guessed link is refused", async () => {
		const { app } = await startWithMail();

		await signUp(app);

		const guessed = await call(app, "accounts/reset-password", { token: "guess", newPassword: "a brand new passphrase" });

		expect(guessed.status).toBe(410);
		expect(failureSchema.parse(guessed.body).code).toBe("errors.invalid-reset");
	});

	test("a mail server that refuses the message is logged without the address, and the answer is the same", async () => {
		const mail = await startMailCatcher({ RCPT: "550 nobody" });

		catchers.push(mail);

		const lines: string[] = [];

		const started = await startApp(
			readEnvironment({
				PORT: "0",
				AMIGASTOS_DATABASE: join(folder, "data", "app.sqlite"),
				AMIGASTOS_WEB_DIR: join(folder, "web"),
				AMIGASTOS_ORIGINS: pageOrigin,
				AMIGASTOS_MAIL_URL: `smtp://127.0.0.1:${mail.port}`,
				AMIGASTOS_MAIL_FROM: "amigastos@app.test",
			}),
			"1.2.3",
			createLog((line) => lines.push(line)),
		);

		if (!started.ok) {
			throw new Error(`Expected the app to start, got ${started.error.kind}`);
		}

		running.push(started.value);
		await signUp(started.value);

		expect(await call(started.value, "accounts/request-reset", { email: "ana@example.com" })).toMatchObject({ status: 200, body: {} });

		await expect.poll(() => lines.some((line) => line.includes("mail.failed")), { timeout: 2000 }).toBe(true);

		expect(lines.join("\n")).not.toContain("ana@example.com");
		expect(lines.find((line) => line.includes("mail.failed"))).toContain('"reason":"mail-refused"');
	});

	test("a server with no mail says it cannot, instead of pretending a link is on its way", async () => {
		const app = await start();

		await signUp(app);

		const asked = await call(app, "accounts/request-reset", { email: "ana@example.com" });

		expect(asked.status).toBe(503);
		expect(failureSchema.parse(asked.body).code).toBe("errors.reset-unavailable");
	});

	test.each([
		["half a setting", { AMIGASTOS_MAIL_URL: "smtps://user:secret@mail.test:465" }],
		["the other half", { AMIGASTOS_MAIL_FROM: "amigastos@app.test" }],
		["an address that is not a mail server's", { AMIGASTOS_MAIL_URL: "https://mail.test:465", AMIGASTOS_MAIL_FROM: "amigastos@app.test" }],
		["a mail server with no port", { AMIGASTOS_MAIL_URL: "smtps://mail.test", AMIGASTOS_MAIL_FROM: "amigastos@app.test" }],
		["an account escaped wrongly", { AMIGASTOS_MAIL_URL: "smtps://us%zz:secret@mail.test:465", AMIGASTOS_MAIL_FROM: "amigastos@app.test" }],
		["a sending address that is not one", { AMIGASTOS_MAIL_URL: "smtps://mail.test:465", AMIGASTOS_MAIL_FROM: "amigastos" }],
	])("%s stops the start", (_case, variables) => {
		expect(() => readEnvironment(variables)).toThrow(/AMIGASTOS_MAIL|email/iu);
	});

	test("mail settings left empty are settings not given", () => {
		expect(readEnvironment({ AMIGASTOS_MAIL_URL: "", AMIGASTOS_MAIL_FROM: "" }).mail).toEqual({ found: false });
	});

	test("the mail server's account is read from its address, with what was escaped in it", () => {
		const { mail } = readEnvironment({ AMIGASTOS_MAIL_URL: "smtps://us%40er:p%3Ass@mail.test:465", AMIGASTOS_MAIL_FROM: "amigastos@app.test" });

		expect(mail).toEqual({
			found: true,
			value: {
				host: "mail.test",
				port: 465,
				secure: true,
				credentials: { username: "us@er", password: "p:ss" },
				from: "amigastos@app.test",
				timeoutMs: 10_000,
			},
		});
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
