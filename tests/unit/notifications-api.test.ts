import { createDecipheriv, createECDH, type ECDH, hkdfSync, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { z } from "zod";

import type { InputOf, OutputOf, ProcedureName } from "#contracts/api";
import { procedures } from "#contracts/api";
import { type NoticeDto, noticeSchema } from "#contracts/notifications";
import { type Failure, failureSchema } from "#contracts/system";
import { createLog } from "#platform/log";

import { type RunningApp, startApp } from "../../src/server/app";
import { readEnvironment } from "../../src/server/environment";
import { noticeFrom } from "../../src/web/worker/notice";

const pageOrigin = "http://app.test";

// The contract seen as one output schema per name, so an answer is checked as the output of the procedure called.
const outputs: { readonly [Name in ProcedureName]: { readonly output: z.ZodType<OutputOf<Name>> } } = procedures;

/**
 * What a push service was asked to pass on.
 */
interface Posted {
	readonly endpoint: string;
	readonly authorization: string;
	readonly body: Buffer;
}

/**
 * A device that agreed to be notified: where its push service takes messages for it, and the keys only it holds.
 */
interface Device {
	readonly endpoint: string;
	readonly keys: ECDH;
	readonly secret: Buffer;
}

let folder: string;
let app: RunningApp;
let counter = 0;
let posted: Posted[];
let logged: string[];
// What the push service answers for an endpoint; 201 for the ones not listed.
let answers: Map<string, number>;

/**
 * The stand-in for every browser's push service: it notes what it is asked to pass on and answers as told.
 *
 * @param input - Where the app posts.
 * @param init - The request.
 * @returns The push service's answer.
 */
async function pushService(input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
	const endpoint = input instanceof URL ? input.href : JSON.stringify(input);
	const body = init?.body;

	posted.push({
		endpoint,
		authorization: new Headers(init?.headers).get("authorization") ?? "",
		body: body instanceof Uint8Array ? Buffer.from(body) : Buffer.alloc(0),
	});

	return Promise.resolve(new Response(null, { status: answers.get(endpoint) ?? 201 }));
}

/**
 * Where the running app keeps its data.
 *
 * @returns The path of its database file.
 */
function databasePath(): string {
	return join(folder, "data", "app.sqlite");
}

/**
 * Start the app on the test's folder, as the real process does, with the stand-in for the push services.
 */
async function start(): Promise<void> {
	const started = await startApp(
		readEnvironment({
			PORT: "0",
			AMIGASTOS_DATABASE: databasePath(),
			AMIGASTOS_WEB_DIR: join(folder, "web"),
			AMIGASTOS_ORIGINS: pageOrigin,
			AMIGASTOS_TRUST_PROXY: "true",
		}),
		"1.2.3",
		createLog((line) => {
			logged.push(line);
		}),
		pushService,
	);

	if (!started.ok) {
		throw new Error(`The app did not start: ${started.error.kind}`);
	}

	app = started.value;
}

/**
 * What a call answered: the procedure's output, or the failure with its status.
 */
type Called<Name extends ProcedureName> =
	| { readonly ok: true; readonly value: OutputOf<Name>; readonly cookie: string }
	| { readonly ok: false; readonly status: number; readonly failure: Failure };

/**
 * Call a procedure the way the web app does, checking the answer against the contract.
 *
 * @param name - Procedure to call.
 * @param input - Its input.
 * @param cookie - The caller's session cookie, or empty when signed out.
 * @returns What it answered.
 */
async function call<Name extends ProcedureName>(name: Name, input: InputOf<Name>, cookie = ""): Promise<Called<Name>> {
	counter += 1;

	const response = await fetch(`http://127.0.0.1:${app.port}/api/${name}`, {
		method: "POST",
		// Each call comes from an address of its own, so the limit on password tries stays out of the way here.
		headers: { "Content-Type": "application/json", Origin: pageOrigin, Cookie: cookie, "X-Real-IP": `198.51.100.${counter % 250}` },
		body: JSON.stringify(input),
	});

	const body: unknown = await response.json();

	if (!response.ok) {
		return { ok: false, status: response.status, failure: failureSchema.parse(body) };
	}

	return { ok: true, value: outputs[name].output.parse(body), cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "" };
}

/**
 * The output of a call a test knows succeeds.
 *
 * @param name - Procedure to call.
 * @param input - Its input.
 * @param cookie - The caller's session cookie.
 * @returns Its output; throws naming the failure otherwise.
 */
async function ask<Name extends ProcedureName>(name: Name, input: InputOf<Name>, cookie = ""): Promise<OutputOf<Name>> {
	const called = await call(name, input, cookie);

	if (!called.ok) {
		throw new Error(`Expected ${name} to succeed, got ${called.status} ${called.failure.code}`);
	}

	return called.value;
}

/**
 * Open an account.
 *
 * @param name - What the person is called.
 * @param locale - The language they read.
 * @returns The cookie of its first session.
 */
async function person(name: string, locale: "en" | "es-AR" | "pt-BR" = "en"): Promise<string> {
	counter += 1;

	const called = await call("accounts/sign-up", { email: `${name}-${counter}@example.com`, name, password: "correct horse battery", locale });

	if (!called.ok) {
		throw new Error(`Could not sign ${name} up: ${called.failure.code}`);
	}

	return called.cookie;
}

/**
 * The address an account signs in with.
 *
 * @param cookie - A session cookie of the account.
 * @returns Its email address.
 */
async function emailOf(cookie: string): Promise<string> {
	const session = await ask("accounts/session", {}, cookie);

	if (session.kind !== "signed-in") {
		throw new Error("The device is not signed in.");
	}

	return session.account.email;
}

/**
 * An operation identifier no other call used.
 *
 * @returns The identifier.
 */
function operation(): string {
	counter += 1;

	return `operation-${counter}`;
}

/**
 * Make a device, as a browser does when a person turns notifications on.
 *
 * @param endpoint - Where its push service takes messages for it.
 * @returns The device.
 */
function device(endpoint?: string): Device {
	const keys = createECDH("prime256v1");

	keys.generateKeys();
	counter += 1;

	return { endpoint: endpoint ?? `https://fcm.googleapis.com/fcm/send/device-${counter}`, keys, secret: randomBytes(16) };
}

/**
 * What a device sends the server to be notified.
 *
 * @param from - The device.
 * @returns The input of the subscribing procedure.
 */
function subscription(from: Device): InputOf<"notifications/subscribe"> {
	return {
		endpoint: from.endpoint,
		keys: { p256dh: from.keys.getPublicKey().toString("base64url"), auth: from.secret.toString("base64url") },
	};
}

/**
 * The label of a derivation: its text and the zero byte that ends it.
 *
 * @param text - The text.
 * @returns The label.
 */
function label(text: string): Buffer {
	return Buffer.concat([Buffer.from(text, "ascii"), Buffer.from([0])]);
}

/**
 * Read what was posted for a device the way that device's browser does, and check it is a notice the app's worker shows.
 *
 * @param to - The device.
 * @param body - What its push service was handed.
 * @returns The notice.
 */
function noticeFor(to: Device, body: Buffer): NoticeDto {
	const salt = body.subarray(0, 16);
	const keyLength = body.readUInt8(20);
	const senderKey = body.subarray(21, 21 + keyLength);
	const sealed = body.subarray(21 + keyLength);
	const info = Buffer.concat([label("WebPush: info"), to.keys.getPublicKey(), senderKey]);
	const material = Buffer.from(hkdfSync("sha256", to.keys.computeSecret(senderKey), to.secret, info, 32));
	const contentKey = Buffer.from(hkdfSync("sha256", material, salt, label("Content-Encoding: aes128gcm"), 16));
	const nonce = Buffer.from(hkdfSync("sha256", material, salt, label("Content-Encoding: nonce"), 12));
	const decipher = createDecipheriv("aes-128-gcm", contentKey, nonce);

	decipher.setAuthTag(sealed.subarray(-16));

	const text = Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()])
		.subarray(0, -1)
		.toString();

	const notice = noticeSchema.parse(JSON.parse(text));

	// The worker reads the same fields the contract sets out.
	expect(noticeFrom(text)).toEqual(notice);

	return notice;
}

/**
 * Wait until the app has told its devices about the last thing written down: the log says so once every device was tried.
 *
 * @param times - How many tellings to wait for since the test began.
 */
async function told(times: number): Promise<void> {
	const deadline = Date.now() + 3000;

	/**
	 * Look again in a moment, until it happened or it is too late.
	 */
	async function look(): Promise<void> {
		if (logged.filter((line) => line.includes('"push.told"')).length >= times) {
			return;
		}

		if (Date.now() > deadline) {
			throw new Error(`The app told its devices fewer than ${times} times.`);
		}

		await new Promise((resolve) => {
			setTimeout(resolve, 10);
		});

		await look();
	}

	await look();
}

/**
 * Let whatever the app would do in the background happen, when a test expects it to do nothing.
 */
async function settled(): Promise<void> {
	await new Promise((resolve) => {
		setTimeout(resolve, 150);
	});
}

/**
 * Count something in what the app stored, read straight from its database.
 *
 * @param sql - A query answering one row with a column `n`.
 * @returns The count.
 */
function stored(sql: string): number {
	const database = new DatabaseSync(databasePath(), { readOnly: true });
	const row = database.prepare(sql).get();

	database.close();

	return Number(row?.["n"]);
}

/**
 * A group of three people who each sign in: Ana reads Spanish, Beto and Caro English.
 *
 * @returns Each one's cookie and member, and the group's identifier.
 */
async function trip(): Promise<{
	readonly groupId: string;
	readonly ana: { readonly cookie: string; readonly member: string };
	readonly beto: { readonly cookie: string; readonly member: string };
	readonly caro: { readonly cookie: string; readonly member: string };
}> {
	const anaCookie = await person("Ana", "es-AR");
	const betoCookie = await person("Beto");
	const caroCookie = await person("Caro");

	const created = await ask(
		"groups/create",
		{ operationId: operation(), name: "Bariloche", currency: "ARS", occasion: "trip", memberName: "Ana" },
		anaCookie,
	);

	await ask("groups/join", { token: created.inviteToken, as: { kind: "new", name: "Beto" } }, betoCookie);

	const group = await ask("groups/join", { token: created.inviteToken, as: { kind: "new", name: "Caro" } }, caroCookie);
	const [ana = "", beto = "", caro = ""] = group.members.map((member) => member.id);

	return {
		groupId: group.id,
		ana: { cookie: anaCookie, member: ana },
		beto: { cookie: betoCookie, member: beto },
		caro: { cookie: caroCookie, member: caro },
	};
}

/**
 * Add a dinner Beto paid for the three of them.
 *
 * @param group - The group and its people.
 * @param by - The cookie of who writes it down.
 * @param operationId - Names this attempt.
 * @param how - Whether it is brought in from somewhere else, which tells nobody.
 */
async function addDinner(
	group: Awaited<ReturnType<typeof trip>>,
	by: string,
	operationId = operation(),
	how: "written" | "imported" = "written",
): Promise<void> {
	await ask(
		"expenses/add",
		{
			operationId,
			groupId: group.groupId,
			...(how === "imported" ? { quiet: true as const } : {}),
			expense: {
				description: "Cena",
				amount: "900000",
				original: null,
				paidBy: group.beto.member,
				day: "2027-01-15",
				split: { kind: "equal", members: [group.ana.member, group.beto.member, group.caro.member] },
				category: "food",
				note: null,
				repeats: null,
			},
		},
		by,
	);
}

beforeEach(async () => {
	folder = mkdtempSync(join(tmpdir(), "amigastos-push-"));
	mkdirSync(join(folder, "web"));
	writeFileSync(join(folder, "web", "index.html"), "<!doctype html><title>app</title>");
	posted = [];
	logged = [];
	answers = new Map();

	await start();
});

afterEach(async () => {
	await app.stop();
	rmSync(folder, { recursive: true, force: true });
});

describe("an expense someone adds", () => {
	test("is told to everyone else who signs in to the group, on their devices and in their language, and not to who added it", async () => {
		const group = await trip();
		const anaPhone = device();
		const anaLaptop = device("https://updates.push.services.mozilla.com/wpush/v2/ana-laptop");
		const betoPhone = device();
		const caroPhone = device();

		await ask("notifications/subscribe", subscription(anaPhone), group.ana.cookie);
		await ask("notifications/subscribe", subscription(anaLaptop), group.ana.cookie);
		await ask("notifications/subscribe", subscription(betoPhone), group.beto.cookie);
		await ask("notifications/subscribe", subscription(caroPhone), group.caro.cookie);

		await addDinner(group, group.beto.cookie);
		await told(1);

		expect(posted.map((one) => one.endpoint).toSorted()).toEqual([anaLaptop.endpoint, anaPhone.endpoint, caroPhone.endpoint].toSorted());

		const forAna = posted.find((one) => one.endpoint === anaPhone.endpoint);
		const forCaro = posted.find((one) => one.endpoint === caroPhone.endpoint);
		const path = `/groups/${group.groupId}`;

		const inSpanish = noticeFor(anaPhone, forAna?.body ?? Buffer.alloc(0));
		const inEnglish = noticeFor(caroPhone, forCaro?.body ?? Buffer.alloc(0));

		expect({ ...inSpanish, body: "" }).toEqual({ title: "Bariloche", body: "", path, tag: `group-${group.groupId}` });
		expect(inSpanish.body).toMatch(/^Beto agregó Cena: \$\s9\.000,00$/u);
		expect({ ...inEnglish, body: "" }).toEqual({ ...inSpanish, body: "" });
		expect(inEnglish.body).toMatch(/^Beto added Cena: \$\s?9,000\.00$/u);

		expect(forAna?.authorization).toMatch(/^vapid t=[\w.-]+, k=[\w-]+$/u);
		expect(logged.find((line) => line.includes('"push.told"'))).toContain('"sent":3');
		// What was told, and to whom, stays out of the log.
		expect(logged.join("\n")).not.toMatch(/Cena|fcm\.googleapis|example\.com/u);
	});

	test("is told once, however many times the same attempt arrives", async () => {
		const group = await trip();
		const operationId = operation();

		await ask("notifications/subscribe", subscription(device()), group.ana.cookie);
		await addDinner(group, group.beto.cookie, operationId);
		await told(1);
		await addDinner(group, group.beto.cookie, operationId);
		await settled();

		expect(posted).toHaveLength(1);
	});

	test("that is refused is told to nobody", async () => {
		const group = await trip();

		await ask("notifications/subscribe", subscription(device()), group.ana.cookie);

		const refused = await call(
			"expenses/add",
			{
				operationId: operation(),
				groupId: group.groupId,
				expense: {
					description: "",
					amount: "900000",
					original: null,
					paidBy: group.beto.member,
					day: "2027-01-15",
					split: { kind: "equal", members: [group.ana.member] },
					category: "food",
					note: null,
					repeats: null,
				},
			},
			group.beto.cookie,
		);

		await settled();

		expect(refused.ok).toBe(false);
		expect(posted).toHaveLength(0);
	});
});

describe("what is brought in from somewhere else", () => {
	test("is written down and told to nobody, expense or payment", async () => {
		const group = await trip();

		await ask("notifications/subscribe", subscription(device()), group.ana.cookie);
		await ask("notifications/subscribe", subscription(device()), group.caro.cookie);
		await addDinner(group, group.beto.cookie, operation(), "imported");

		const after = await ask(
			"payments/add",
			{
				operationId: operation(),
				groupId: group.groupId,
				payment: { from: group.ana.member, to: group.beto.member, amount: "300000", day: "2027-01-16" },
				quiet: true,
			},
			group.beto.cookie,
		);

		await settled();

		expect(after.expenses).toHaveLength(1);
		expect(after.payments).toHaveLength(1);
		expect(posted).toHaveLength(0);
	});
});

describe("a payment someone writes down", () => {
	test("is told to the two it is between, each in their own terms, and to nobody else", async () => {
		const group = await trip();
		const anaPhone = device();
		const betoPhone = device();

		await ask("notifications/subscribe", subscription(anaPhone), group.ana.cookie);
		await ask("notifications/subscribe", subscription(betoPhone), group.beto.cookie);
		await ask("notifications/subscribe", subscription(device()), group.caro.cookie);

		const payment = { from: group.ana.member, to: group.beto.member, amount: "300000", day: "2027-01-16" };

		// Ana writes down that she paid Beto: only Beto hears.
		await ask("payments/add", { operationId: operation(), groupId: group.groupId, payment }, group.ana.cookie);
		await told(1);

		expect(posted.map((one) => one.endpoint)).toEqual([betoPhone.endpoint]);
		expect(noticeFor(betoPhone, posted[0]?.body ?? Buffer.alloc(0)).body).toMatch(/^Ana paid you \$\s?3,000\.00$/u);

		// Caro writes down the same kind of payment for them: both hear, Ana as the one who paid.
		posted.length = 0;
		await ask("payments/add", { operationId: operation(), groupId: group.groupId, payment }, group.caro.cookie);
		await told(2);

		expect(posted.map((one) => one.endpoint).toSorted()).toEqual([anaPhone.endpoint, betoPhone.endpoint].toSorted());

		const forAna = posted.find((one) => one.endpoint === anaPhone.endpoint);

		expect(noticeFor(anaPhone, forAna?.body ?? Buffer.alloc(0)).body).toMatch(/^Caro anotó que le pagaste \$\s3\.000,00 a Beto$/u);
	});
});

describe("a device", () => {
	test("is given the server's key, which stays the same across restarts", async () => {
		const cookie = await person("Ana");
		const { publicKey } = await ask("notifications/key", {}, cookie);

		expect(Buffer.from(publicKey, "base64url")).toHaveLength(65);

		await app.stop();
		await start();

		expect(await ask("notifications/key", {}, cookie)).toEqual({ publicKey });
		expect(stored("SELECT count(*) AS n FROM push_keys")).toBe(1);
	});

	test.each([
		["at another site", { endpoint: "https://example.com/push" }],
		["inside the server's own network", { endpoint: "https://127.0.0.1:8080/admin" }],
		["over plain HTTP", { endpoint: "http://fcm.googleapis.com/fcm/send/abc" }],
		["with a key that is no key", { keys: { p256dh: "AAAA", auth: randomBytes(16).toString("base64url") } }],
		["with a secret that is no secret", { keys: { p256dh: device().keys.getPublicKey().toString("base64url"), auth: "AAAA" } }],
		["with keys that are not base64url", { keys: { p256dh: "+/==", auth: "+/==" } }],
	])("%s is not subscribed", async (_what, change) => {
		const cookie = await person("Ana");
		const answered = await call("notifications/subscribe", { ...subscription(device()), ...change }, cookie);

		expect(answered).toMatchObject({ ok: false, status: 422, failure: { code: "errors.invalid-subscription", params: {} } });
		expect(stored("SELECT count(*) AS n FROM push_subscriptions")).toBe(0);
	});

	test.each([
		{ name: "notifications/key", input: {} },
		{ name: "notifications/subscribe", input: { endpoint: "https://fcm.googleapis.com/fcm/send/a", keys: { p256dh: "", auth: "" } } },
		{ name: "notifications/unsubscribe", input: { endpoint: "https://fcm.googleapis.com/fcm/send/a" } },
	] as const)("is not served by $name unless it is signed in", async ({ name, input }) => {
		expect(await call(name, input)).toMatchObject({ ok: false, status: 401, failure: { code: "errors.not-signed-in" } });
	});

	test("stops being told once it unsubscribes, and only its own account can make it", async () => {
		const group = await trip();
		const phone = device();

		await ask("notifications/subscribe", subscription(phone), group.ana.cookie);
		await ask("notifications/unsubscribe", { endpoint: phone.endpoint }, group.caro.cookie);

		expect(stored("SELECT count(*) AS n FROM push_subscriptions")).toBe(1);

		await ask("notifications/unsubscribe", { endpoint: phone.endpoint }, group.ana.cookie);
		await ask("notifications/unsubscribe", { endpoint: "not even an address" }, group.ana.cookie);
		await addDinner(group, group.beto.cookie);
		await settled();

		expect(stored("SELECT count(*) AS n FROM push_subscriptions")).toBe(0);
		expect(posted).toHaveLength(0);
	});

	test("is told for whoever signed in on it last", async () => {
		const group = await trip();
		const shared = device();

		await ask("notifications/subscribe", subscription(shared), group.ana.cookie);
		await ask("notifications/subscribe", subscription(shared), group.beto.cookie);

		expect(stored("SELECT count(*) AS n FROM push_subscriptions")).toBe(1);

		// Beto is the one on the device now: what he adds himself is not told to it, though it was Ana's before.
		await addDinner(group, group.beto.cookie);
		await settled();

		expect(posted).toHaveLength(0);

		await addDinner(group, group.ana.cookie);
		await told(1);

		expect(noticeFor(shared, posted[0]?.body ?? Buffer.alloc(0)).body).toMatch(/^Ana added Cena/u);
	});

	test("that signed out is told nothing more and forgotten, while the account's other devices go on", async () => {
		const group = await trip();
		const phone = device();
		const laptop = device();
		const signedIn = await call("accounts/sign-in", { email: await emailOf(group.ana.cookie), password: "correct horse battery" });
		const laptopCookie = signedIn.ok ? signedIn.cookie : "";

		await ask("notifications/subscribe", subscription(phone), group.ana.cookie);
		await ask("notifications/subscribe", subscription(laptop), laptopCookie);
		await ask("accounts/sign-out", {}, laptopCookie);
		await addDinner(group, group.beto.cookie);
		await told(1);

		expect(posted.map((one) => one.endpoint)).toEqual([phone.endpoint]);
		expect(logged.find((line) => line.includes('"push.told"'))).toMatch(/"sent":1,"gone":1,"failed":0/u);
		expect(stored("SELECT count(*) AS n FROM push_subscriptions")).toBe(1);
	});

	test("of someone signed out by a change of password is told nothing more", async () => {
		const group = await trip();
		const phone = device();
		const laptop = device();
		const signedIn = await call("accounts/sign-in", { email: await emailOf(group.ana.cookie), password: "correct horse battery" });
		const laptopCookie = signedIn.ok ? signedIn.cookie : "";

		await ask("notifications/subscribe", subscription(phone), group.ana.cookie);
		await ask("notifications/subscribe", subscription(laptop), laptopCookie);
		await ask("accounts/change-password", { currentPassword: "correct horse battery", newPassword: "another long password" }, group.ana.cookie);
		await addDinner(group, group.beto.cookie);
		await told(1);

		expect(posted.map((one) => one.endpoint)).toEqual([phone.endpoint]);
	});

	test("that its push service says is gone is forgotten, and one that could not be reached is kept", async () => {
		const group = await trip();
		const gone = device();
		const busy = device();
		const fine = device();

		answers.set(gone.endpoint, 410);
		answers.set(busy.endpoint, 503);

		await ask("notifications/subscribe", subscription(gone), group.ana.cookie);
		await ask("notifications/subscribe", subscription(busy), group.ana.cookie);
		await ask("notifications/subscribe", subscription(fine), group.ana.cookie);
		await addDinner(group, group.beto.cookie);
		await told(1);

		expect(logged.find((line) => line.includes('"push.told"'))).toMatch(/"sent":1,"gone":1,"failed":1/u);
		expect(stored("SELECT count(*) AS n FROM push_subscriptions")).toBe(2);

		posted.length = 0;
		await addDinner(group, group.beto.cookie);
		await told(2);

		expect(posted.map((one) => one.endpoint).toSorted()).toEqual([busy.endpoint, fine.endpoint].toSorted());
	});

	test("beyond the tenth of an account pushes out the one that subscribed longest ago", async () => {
		const cookie = await person("Ana");
		const devices = Array.from({ length: 11 }, () => device());

		for (const one of devices) {
			// oxlint-disable-next-line no-await-in-loop -- the order they subscribe in is what is tested
			await ask("notifications/subscribe", subscription(one), cookie);
		}

		expect(stored("SELECT count(*) AS n FROM push_subscriptions")).toBe(10);
		expect(stored(`SELECT count(*) AS n FROM push_subscriptions WHERE endpoint = '${devices[0]?.endpoint}'`)).toBe(0);
		expect(stored(`SELECT count(*) AS n FROM push_subscriptions WHERE endpoint = '${devices[10]?.endpoint}'`)).toBe(1);
	});

	test("goes with its account, and another account's stays", async () => {
		const group = await trip();

		await ask("notifications/subscribe", subscription(device()), group.ana.cookie);
		await ask("notifications/subscribe", subscription(device()), group.beto.cookie);
		await ask("accounts/delete", { password: "correct horse battery" }, group.ana.cookie);

		expect(stored("SELECT count(*) AS n FROM push_subscriptions")).toBe(1);

		await addDinner(group, group.caro.cookie);
		await told(1);

		expect(posted).toHaveLength(1);
	});
});
