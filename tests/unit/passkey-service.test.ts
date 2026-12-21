import { beforeEach, describe, expect, test } from "vitest";

import {
	type Account,
	ceremonyLifetimeMs,
	type CredentialId,
	maxPasskeysPerAccount,
	type PasskeyName,
	type PasskeyService,
	toPasskeyName,
} from "#core/accounts/index";
import { opaqueText } from "#core/shared/domain/opaque";

import { type AccountsHarness, attempt, createAccountsHarness, email, newPassword, signUpOf, testSite, valueOf } from "../support/accounts";
import { type CeremonySetting, type DevicePasskey, makePasskey, offerOf, proofOf, sent, settingOf } from "../support/authenticator";

const page = { id: testSite.id, origin: testSite.origins[0] };
const adding = settingOf("add", page);
const signingIn = settingOf("sign-in", page);
const password = attempt("correct horse battery");

let harness: AccountsHarness;
let passkeys: PasskeyService;
let ana: Account;

/**
 * A passkey name a test knows is valid.
 *
 * @param text - The name.
 * @returns The typed name.
 */
function named(text: string): PasskeyName {
	return valueOf(toPasskeyName(text));
}

/**
 * What the app calls a device's passkey.
 *
 * @param passkey - The device's passkey.
 * @returns Its identifier.
 */
function idOf(passkey: DevicePasskey): CredentialId {
	return opaqueText<CredentialId>(sent(passkey.id));
}

/**
 * Add a passkey to an account, from the password to the kept key.
 *
 * @param account - Whose passkey it is.
 * @param name - What it is called.
 * @param device - The device's passkey, when the test made it beforehand.
 * @returns The device's passkey.
 */
async function give(account: Account, name = "Phone", device = makePasskey()): Promise<DevicePasskey> {
	const started = valueOf(await passkeys.beginAdd(account.id, password));

	valueOf(passkeys.add(account.id, named(name), offerOf(device, started.challenge, adding)));

	return device;
}

/**
 * Try to sign in with a device's passkey.
 *
 * @param device - The device's passkey.
 * @param setting - How the ceremony is run.
 * @returns What the service answered.
 */
function enter(device: DevicePasskey, setting: CeremonySetting = signingIn): ReturnType<PasskeyService["signIn"]> {
	return passkeys.signIn(idOf(device), proofOf(device, passkeys.beginSignIn(), setting));
}

beforeEach(async () => {
	harness = await createAccountsHarness();
	({ passkeys } = harness);
	({ account: ana } = valueOf(await harness.accounts.signUp(signUpOf())));
});

describe("adding a passkey", () => {
	test("keeps it under its name, for the account that asked, and says which the account already holds", async () => {
		const first = await give(ana, "  Phone  ");
		const started = valueOf(await passkeys.beginAdd(ana.id, password));

		expect(started.account.id).toBe(ana.id);
		expect(started.held).toEqual([idOf(first)]);
		expect(passkeys.listOf(ana.id)).toEqual([
			{
				id: idOf(first),
				accountId: ana.id,
				publicKey: first.publicKey,
				algorithm: "ES256",
				counter: 0,
				name: "Phone",
				createdAt: harness.now(),
				lastUsedAt: { found: false },
			},
		]);
	});

	test("asks for the account's password first", async () => {
		expect(await passkeys.beginAdd(ana.id, attempt("not the password"))).toEqual({ ok: false, error: { kind: "wrong-password" } });
		expect(await passkeys.beginAdd(opaqueText("nobody"), password)).toEqual({ ok: false, error: { kind: "not-signed-in" } });
	});

	test("works once per ceremony: the same answer is not taken twice", async () => {
		const started = valueOf(await passkeys.beginAdd(ana.id, password));
		const offer = offerOf(makePasskey(), started.challenge, adding);

		expect(passkeys.add(ana.id, named("Phone"), offer).ok).toBe(true);
		expect(passkeys.add(ana.id, named("Phone again"), offerOf(makePasskey(), started.challenge, adding))).toEqual({
			ok: false,
			error: { kind: "invalid-passkey" },
		});

		expect(passkeys.listOf(ana.id)).toHaveLength(1);
	});

	test("uses up its ceremony even when the answer is refused", async () => {
		const started = valueOf(await passkeys.beginAdd(ana.id, password));
		const device = makePasskey();

		expect(passkeys.add(ana.id, named("Phone"), offerOf(device, started.challenge, { ...adding, userVerified: false })).ok).toBe(false);
		expect(passkeys.add(ana.id, named("Phone"), offerOf(device, started.challenge, adding)).ok).toBe(false);
	});

	test("must be finished in time", async () => {
		const started = valueOf(await passkeys.beginAdd(ana.id, password));
		const late = valueOf(await passkeys.beginAdd(ana.id, password));

		harness.advance(ceremonyLifetimeMs - 1);

		expect(passkeys.add(ana.id, named("In time"), offerOf(makePasskey(), started.challenge, adding)).ok).toBe(true);

		harness.advance(1);

		expect(passkeys.add(ana.id, named("Late"), offerOf(makePasskey(), late.challenge, adding)).ok).toBe(false);
	});

	test("answers only the ceremony its own account started, and never one started to sign in", async () => {
		const { account: beto } = valueOf(await harness.accounts.signUp(signUpOf({ email: email("beto@example.com") })));
		const started = valueOf(await passkeys.beginAdd(ana.id, password));

		expect(passkeys.add(beto.id, named("Beto's"), offerOf(makePasskey(), started.challenge, adding)).ok).toBe(false);
		expect(passkeys.add(ana.id, named("Phone"), offerOf(makePasskey(), passkeys.beginSignIn(), adding)).ok).toBe(false);
		expect(passkeys.add(ana.id, named("Phone"), offerOf(makePasskey(), "a-challenge-nobody-handed-out", adding)).ok).toBe(false);
		expect(passkeys.listOf(ana.id)).toEqual([]);
		expect(passkeys.listOf(beto.id)).toEqual([]);
	});

	test("refuses a passkey someone already holds", async () => {
		const { account: beto } = valueOf(await harness.accounts.signUp(signUpOf({ email: email("beto@example.com") })));
		const device = await give(ana);
		const started = valueOf(await passkeys.beginAdd(beto.id, password));

		expect(passkeys.add(beto.id, named("Copied"), offerOf(device, started.challenge, adding))).toEqual({
			ok: false,
			error: { kind: "invalid-passkey" },
		});

		expect(passkeys.listOf(beto.id)).toEqual([]);
	});

	test("stops at the most an account holds", async () => {
		// A ceremony started while there was room, answered after the last place was taken.
		const early = valueOf(await passkeys.beginAdd(ana.id, password));

		for (let count = 0; count < maxPasskeysPerAccount; count += 1) {
			// One after the other: each is added to what the one before left.
			// oxlint-disable-next-line no-await-in-loop
			await give(ana, `Device ${count}`);
		}

		const full = { ok: false, error: { kind: "too-many-passkeys", maximum: maxPasskeysPerAccount } };

		expect(await passkeys.beginAdd(ana.id, password)).toEqual(full);
		expect(passkeys.add(ana.id, named("One more"), offerOf(makePasskey(), early.challenge, adding))).toEqual(full);
		expect(passkeys.listOf(ana.id).map((passkey) => passkey.name)).toEqual(
			Array.from({ length: maxPasskeysPerAccount }, (_unused, count) => `Device ${count}`),
		);
	});
});

describe("signing in with a passkey", () => {
	test("opens a session for the passkey's account and notes when it was used", async () => {
		const device = await give(ana);

		harness.advance(60_000);

		const signedIn = valueOf(enter(device));

		expect(signedIn.account.id).toBe(ana.id);
		expect(valueOf(harness.accounts.authenticate(signedIn.token)).account.id).toBe(ana.id);
		expect(passkeys.listOf(ana.id)[0]?.lastUsedAt).toEqual({ found: true, value: harness.now() });
	});

	test("works once per ceremony", async () => {
		const device = await give(ana);
		const challenge = passkeys.beginSignIn();
		const proof = proofOf(device, challenge, signingIn);

		expect(passkeys.signIn(idOf(device), proof).ok).toBe(true);
		expect(passkeys.signIn(idOf(device), proof)).toEqual({ ok: false, error: { kind: "passkey-refused" } });
	});

	test("must be finished in time", async () => {
		const device = await give(ana);
		const challenge = passkeys.beginSignIn();
		const late = passkeys.beginSignIn();

		harness.advance(ceremonyLifetimeMs - 1);

		expect(passkeys.signIn(idOf(device), proofOf(device, challenge, signingIn)).ok).toBe(true);

		harness.advance(1);

		expect(passkeys.signIn(idOf(device), proofOf(device, late, signingIn)).ok).toBe(false);
	});

	test("is refused for a passkey nobody holds, a proof by another key, or a ceremony started to add one", async () => {
		const device = await give(ana);
		const stranger = makePasskey();
		const started = valueOf(await passkeys.beginAdd(ana.id, password));

		expect(enter(stranger).ok).toBe(false);
		expect(passkeys.signIn(idOf(device), proofOf(stranger, passkeys.beginSignIn(), signingIn)).ok).toBe(false);
		expect(passkeys.signIn(idOf(device), proofOf(device, started.challenge, signingIn)).ok).toBe(false);
		expect(passkeys.signIn(idOf(device), proofOf(device, "a-challenge-nobody-handed-out", signingIn)).ok).toBe(false);
		expect(enter(device, { ...signingIn, userVerified: false }).ok).toBe(false);
		expect(passkeys.listOf(ana.id)[0]?.lastUsedAt).toEqual({ found: false });
	});

	test("follows a counter that moves forward and refuses one that stands still or goes back: a copy", async () => {
		const device = await give(ana);

		expect(enter(device, { ...signingIn, counter: 5 }).ok).toBe(true);
		expect(passkeys.listOf(ana.id)[0]?.counter).toBe(5);
		expect(enter(device, { ...signingIn, counter: 5 }).ok).toBe(false);
		expect(enter(device, { ...signingIn, counter: 4 }).ok).toBe(false);
		expect(enter(device, { ...signingIn, counter: 0 }).ok).toBe(false);
		expect(passkeys.listOf(ana.id)[0]?.counter).toBe(5);
		expect(enter(device, { ...signingIn, counter: 6 }).ok).toBe(true);
	});

	test("goes on working for a passkey that never counts", async () => {
		const device = await give(ana);

		expect(enter(device).ok).toBe(true);
		expect(enter(device).ok).toBe(true);
	});
});

describe("a passkey stops working", () => {
	test("when its owner removes it, and only then: nobody else can remove it", async () => {
		const { account: beto } = valueOf(await harness.accounts.signUp(signUpOf({ email: email("beto@example.com") })));
		const phone = await give(ana, "Phone");
		const laptop = await give(ana, "Laptop");

		expect(passkeys.remove(beto.id, idOf(phone))).toEqual([]);
		expect(enter(phone).ok).toBe(true);
		expect(passkeys.remove(ana.id, idOf(phone)).map((passkey) => passkey.name)).toEqual(["Laptop"]);
		expect(enter(phone).ok).toBe(false);
		expect(enter(laptop).ok).toBe(true);
	});

	test("when its account chooses a new password with a mailed link", async () => {
		const device = await give(ana);

		harness.accounts.requestPasswordReset(ana.email);

		const token = harness.mailed[0]?.token;

		if (token === undefined) {
			throw new Error("No reset link was mailed.");
		}

		valueOf(await harness.accounts.resetPassword(token, newPassword("another long password")));

		expect(passkeys.listOf(ana.id)).toEqual([]);
		expect(enter(device).ok).toBe(false);
	});

	test("but not when its account changes its password knowing the old one", async () => {
		const device = await give(ana);
		const signedIn = valueOf(await harness.accounts.signIn(ana.email, password));
		const who = valueOf(harness.accounts.authenticate(signedIn.token));

		valueOf(await harness.accounts.changePassword(who, password, newPassword("another long password")));

		expect(enter(device).ok).toBe(true);
	});

	test("when its account is deleted, along with the ceremonies it started", async () => {
		const device = await give(ana);
		const challenge = passkeys.beginSignIn();

		valueOf(await passkeys.beginAdd(ana.id, password));
		valueOf(await harness.accounts.deleteAccount(ana.id, password));

		expect(passkeys.signIn(idOf(device), proofOf(device, challenge, signingIn)).ok).toBe(false);
		expect(harness.database.prepare("SELECT count(*) AS n FROM passkeys").get()).toEqual({ n: 0 });
		expect(harness.database.prepare("SELECT count(*) AS n FROM passkey_ceremonies WHERE account_id IS NOT NULL").get()).toEqual({ n: 0 });
	});
});

describe("ceremonies nobody answered", () => {
	test("are forgotten once they ran out, and not before", async () => {
		passkeys.beginSignIn();
		valueOf(await passkeys.beginAdd(ana.id, password));

		harness.advance(ceremonyLifetimeMs - 1);
		harness.accounts.purgeExpired();

		expect(harness.database.prepare("SELECT count(*) AS n FROM passkey_ceremonies").get()).toEqual({ n: 2 });

		harness.advance(1);
		passkeys.beginSignIn();
		harness.accounts.purgeExpired();

		expect(harness.database.prepare("SELECT count(*) AS n FROM passkey_ceremonies").get()).toEqual({ n: 1 });
	});
});
