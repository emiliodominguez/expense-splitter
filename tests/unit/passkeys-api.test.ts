import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { z } from "zod";

import type { InputOf, OutputOf, ProcedureName } from "#contracts/api";
import { procedures } from "#contracts/api";
import { type Failure, failureSchema } from "#contracts/system";
import { createLog } from "#platform/log";

import { type RunningApp, startApp } from "../../src/server/app";
import { readEnvironment } from "../../src/server/environment";
import { type DevicePasskey, makePasskey, offerOf, proofOf, sent, settingOf } from "../support/authenticator";

const pageOrigin = "http://app.test";
const page = { id: "app.test", origin: pageOrigin };
const adding = settingOf("add", page);
const signingIn = settingOf("sign-in", page);
const password = "correct horse battery";

// The contract seen as one output schema per name, so an answer is checked as the output of the procedure called.
const outputs: { readonly [Name in ProcedureName]: { readonly output: z.ZodType<OutputOf<Name>> } } = procedures;

let folder: string;
let app: RunningApp;
let counter = 0;

/**
 * What a call answered: the procedure's output, or the failure with its status.
 */
type Called<Name extends ProcedureName> =
	| { readonly ok: true; readonly value: OutputOf<Name>; readonly cookie: string }
	| { readonly ok: false; readonly status: number; readonly failure: Failure; readonly cookie: string };

/**
 * Call a procedure the way the web app does, checking the answer against the contract.
 *
 * @param name - Procedure to call.
 * @param input - Its input.
 * @param cookie - The caller's session cookie, or empty when signed out.
 * @param address - The address the call comes from; one of its own by default, so the limit on tries stays out of the way.
 * @returns What it answered.
 */
async function call<Name extends ProcedureName>(name: Name, input: InputOf<Name>, cookie = "", address?: string): Promise<Called<Name>> {
	counter += 1;

	const response = await fetch(`http://127.0.0.1:${app.port}/api/${name}`, {
		method: "POST",
		headers: { "Content-Type": "application/json", Origin: pageOrigin, Cookie: cookie, "X-Real-IP": address ?? `198.51.100.${counter % 250}` },
		body: JSON.stringify(input),
	});

	const body: unknown = await response.json();
	const set = (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

	if (!response.ok) {
		return { ok: false, status: response.status, failure: failureSchema.parse(body), cookie: set };
	}

	return { ok: true, value: outputs[name].output.parse(body), cookie: set };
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
 * @returns The cookie of its first session, and its address.
 */
async function person(name: string): Promise<{ readonly cookie: string; readonly email: string }> {
	counter += 1;

	const email = `${name}-${counter}@example.com`;
	const called = await call("accounts/sign-up", { email, name, password, locale: "en" });

	if (!called.ok) {
		throw new Error(`Could not sign ${name} up: ${called.failure.code}`);
	}

	return { cookie: called.cookie, email };
}

/**
 * Add a passkey to an account the way the web app does: start with the password, let the device make one, hand it over.
 *
 * @param cookie - The account's session cookie.
 * @param name - What the passkey is called.
 * @returns The device's passkey.
 */
async function give(cookie: string, name = "Phone"): Promise<DevicePasskey> {
	const started = await ask("passkeys/begin-add", { password }, cookie);
	const device = makePasskey();
	const offer = offerOf(device, started.challenge, adding);

	await ask(
		"passkeys/add",
		{
			name,
			clientData: sent(offer.clientData),
			authenticatorData: sent(offer.authenticatorData),
			publicKey: sent(offer.publicKey),
			algorithm: offer.algorithm,
		},
		cookie,
	);

	return device;
}

/**
 * Try to sign in with a device's passkey, from the start of the ceremony.
 *
 * @param device - The device's passkey.
 * @param address - The address the calls come from.
 * @returns What signing in answered.
 */
async function enter(device: DevicePasskey, address?: string): Promise<Called<"passkeys/sign-in">> {
	const started = await call("passkeys/begin-sign-in", {}, "", address);

	if (!started.ok) {
		throw new Error(`The sign-in could not start: ${started.failure.code}`);
	}

	const proof = proofOf(device, started.value.challenge, signingIn);

	return call(
		"passkeys/sign-in",
		{
			id: sent(device.id),
			clientData: sent(proof.clientData),
			authenticatorData: sent(proof.authenticatorData),
			signature: sent(proof.signature),
		},
		"",
		address,
	);
}

beforeEach(async () => {
	folder = mkdtempSync(join(tmpdir(), "amigastos-passkeys-"));
	mkdirSync(join(folder, "web"));
	writeFileSync(join(folder, "web", "index.html"), "<!doctype html>");

	const started = await startApp(
		readEnvironment({
			PORT: "0",
			AMIGASTOS_DATABASE: join(folder, "data", "app.sqlite"),
			AMIGASTOS_WEB_DIR: join(folder, "web"),
			AMIGASTOS_ORIGINS: pageOrigin,
			AMIGASTOS_TRUST_PROXY: "true",
		}),
		"1.2.3",
		createLog(() => undefined),
	);

	if (!started.ok) {
		throw new Error(`The app did not start: ${started.error.kind}`);
	}

	app = started.value;
});

afterEach(async () => {
	await app.stop();
	rmSync(folder, { recursive: true, force: true });
});

describe("adding a passkey", () => {
	test("starts with what the browser needs: the challenge, the site, who it is for and what the account holds", async () => {
		const ana = await person("ana");
		const first = await give(ana.cookie);
		const session = await ask("accounts/session", {}, ana.cookie);
		const started = await ask("passkeys/begin-add", { password }, ana.cookie);

		if (session.kind !== "signed-in") {
			throw new Error("The device is not signed in.");
		}

		expect(started.site).toBe("app.test");
		expect(started.challenge).toMatch(/^[\w-]{43}$/u);
		expect(Buffer.from(started.user.id, "base64url").toString()).toBe(session.account.id);
		expect(started.user).toMatchObject({ name: ana.email, displayName: "ana" });
		expect(started.algorithms).toEqual([-7, -257]);
		expect(started.held).toEqual([sent(first.id)]);
	});

	test("lists it for its owner, with nothing of its key, and for nobody else", async () => {
		const ana = await person("ana");
		const beto = await person("beto");
		const device = await give(ana.cookie, "  Work   laptop ");
		const listed = await ask("passkeys/list", {}, ana.cookie);

		expect(listed.passkeys).toEqual([{ id: sent(device.id), name: "Work laptop", createdAt: listed.passkeys[0]?.createdAt, lastUsedAt: null }]);
		expect(await ask("passkeys/list", {}, beto.cookie)).toEqual({ passkeys: [] });
	});

	test("needs a signed-in device, the right password, a name and an answer that holds", async () => {
		const ana = await person("ana");
		const started = await ask("passkeys/begin-add", { password }, ana.cookie);
		const offer = offerOf(makePasskey(), started.challenge, adding);

		const handed = {
			clientData: sent(offer.clientData),
			authenticatorData: sent(offer.authenticatorData),
			publicKey: sent(offer.publicKey),
			algorithm: offer.algorithm,
		};

		expect(await call("passkeys/begin-add", { password })).toMatchObject({ ok: false, status: 401, failure: { code: "errors.not-signed-in" } });
		expect(await call("passkeys/list", {})).toMatchObject({ ok: false, status: 401 });
		expect(await call("passkeys/begin-add", { password: "not the password" }, ana.cookie)).toMatchObject({
			ok: false,
			status: 403,
			failure: { code: "errors.wrong-password", params: {} },
		});

		expect(await call("passkeys/begin-add", { password: "x".repeat(1500) }, ana.cookie)).toMatchObject({ ok: false, status: 403 });
		expect(await call("passkeys/add", { ...handed, name: " " }, ana.cookie)).toMatchObject({
			ok: false,
			status: 422,
			failure: { code: "errors.invalid-passkey-name", params: { maximum: 40 } },
		});

		// Bytes that are not base64url are no bytes at all.
		expect(await call("passkeys/add", { ...handed, name: "Phone", publicKey: "not base64url!" }, ana.cookie)).toMatchObject({
			ok: false,
			status: 422,
			failure: { code: "errors.invalid-passkey", params: {} },
		});

		expect(await ask("passkeys/list", {}, ana.cookie)).toEqual({ passkeys: [] });
	});

	test("stops at ten", async () => {
		const ana = await person("ana");

		for (let count = 0; count < 10; count += 1) {
			// One after the other: each is added to what the one before left.
			// oxlint-disable-next-line no-await-in-loop
			await give(ana.cookie, `Device ${count}`);
		}

		expect(await call("passkeys/begin-add", { password }, ana.cookie)).toMatchObject({
			ok: false,
			status: 409,
			failure: { code: "errors.too-many-passkeys", params: { maximum: 10 } },
		});
	});
});

describe("signing in with a passkey", () => {
	test("signs the device in to the passkey's account, with a session of its own", async () => {
		const ana = await person("ana");
		const device = await give(ana.cookie);
		const entered = await enter(device);

		if (!entered.ok) {
			throw new Error(`The passkey did not sign in: ${entered.failure.code}`);
		}

		expect(entered.value).toMatchObject({ email: ana.email, name: "ana" });
		expect(entered.cookie).not.toBe("");
		expect(entered.cookie).not.toBe(ana.cookie);
		expect(await ask("accounts/session", {}, entered.cookie)).toMatchObject({ kind: "signed-in", account: { email: ana.email } });
		expect((await ask("passkeys/list", {}, entered.cookie)).passkeys[0]?.lastUsedAt).not.toBeNull();
	});

	test("answers the same refusal, and starts no session, however it falls short", async () => {
		const ana = await person("ana");
		const device = await give(ana.cookie);
		const stranger = makePasskey();
		const started = await ask("passkeys/begin-sign-in", {});
		const proof = proofOf(stranger, started.challenge, signingIn);
		const refused = { ok: false, status: 401, failure: { code: "errors.passkey-refused", params: {} }, cookie: "" };

		expect(started.site).toBe("app.test");
		expect(await enter(stranger)).toEqual(refused);
		// The right passkey's name on another key's proof.
		expect(
			await call("passkeys/sign-in", {
				id: sent(device.id),
				clientData: sent(proof.clientData),
				authenticatorData: sent(proof.authenticatorData),
				signature: sent(proof.signature),
			}),
		).toEqual(refused);

		expect(await call("passkeys/sign-in", { id: sent(device.id), clientData: "", authenticatorData: "", signature: "" })).toEqual(refused);
		expect(await call("passkeys/sign-in", { id: "not base64url!", clientData: "!", authenticatorData: "!", signature: "!" })).toEqual(refused);
	});

	test("stops once its owner removes it, which only its owner can", async () => {
		const ana = await person("ana");
		const beto = await person("beto");
		const device = await give(ana.cookie);

		expect(await ask("passkeys/remove", { id: sent(device.id) }, beto.cookie)).toEqual({ passkeys: [] });
		expect((await enter(device)).ok).toBe(true);
		expect(await ask("passkeys/remove", { id: sent(device.id) }, ana.cookie)).toEqual({ passkeys: [] });
		expect(await enter(device)).toMatchObject({ ok: false, status: 401 });
	});

	test("may only be tried so often from one address, like a password", async () => {
		const ana = await person("ana");
		const device = await give(ana.cookie);
		const address = "203.0.113.9";

		// Each try is two calls: starting the ceremony and answering it.
		for (let count = 0; count < 10; count += 1) {
			// One after the other: the limit counts them in order.
			// oxlint-disable-next-line no-await-in-loop
			expect((await enter(device, address)).ok).toBe(true);
		}

		expect(await call("passkeys/begin-sign-in", {}, "", address)).toMatchObject({
			ok: false,
			status: 429,
			failure: { code: "errors.too-many-requests" },
		});

		expect(await call("passkeys/sign-in", { id: "", clientData: "", authenticatorData: "", signature: "" }, "", address)).toMatchObject({
			ok: false,
			status: 429,
		});

		expect(await call("passkeys/begin-add", { password }, ana.cookie, address)).toMatchObject({ ok: false, status: 429 });
		expect((await enter(device)).ok).toBe(true);
	});
});
