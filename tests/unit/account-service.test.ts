import { beforeEach, describe, expect, test } from "vitest";

import { sessionLifetimeMs, toPaymentAlias } from "#core/accounts/index";
import { asIdentifier } from "#core/shared/domain/identifiers";
import { absent, found } from "#core/shared/domain/lookup";
import { opaqueText } from "#core/shared/domain/opaque";

import { type AccountsHarness, attempt, createAccountsHarness, displayName, email, newPassword, signUpOf, valueOf } from "../support/accounts";

let harness: AccountsHarness;

beforeEach(async () => {
	harness = await createAccountsHarness();
});

/**
 * How many rows a table holds.
 *
 * @param table - Table name.
 * @returns The count.
 */
function countOf(table: "accounts" | "sessions"): number {
	return Number(harness.database.prepare(`SELECT count(*) AS total FROM ${table}`).get()?.["total"]);
}

describe("signing up", () => {
	test("opens the account and signs the device in", async () => {
		const signedIn = valueOf(await harness.accounts.signUp(signUpOf()));

		expect(signedIn.account).toMatchObject({ email: "ana@example.com", name: "Ana", locale: "es-AR", createdAt: harness.now() });
		expect(valueOf(harness.accounts.authenticate(signedIn.token)).account).toEqual(signedIn.account);
	});

	test("refuses an address that already has an account, and keeps nothing of the attempt", async () => {
		await harness.accounts.signUp(signUpOf());

		expect(await harness.accounts.signUp(signUpOf({ name: displayName("Impostor") }))).toEqual({ ok: false, error: { kind: "email-taken" } });
		expect(countOf("accounts")).toBe(1);
		expect(countOf("sessions")).toBe(1);
	});

	test("stores neither the password nor the session token", async () => {
		const signedIn = valueOf(await harness.accounts.signUp(signUpOf()));

		const stored = JSON.stringify([
			harness.database.prepare("SELECT * FROM accounts").all(),
			harness.database.prepare("SELECT * FROM sessions").all(),
		]);

		expect(stored).not.toContain("correct horse battery");
		expect(stored).not.toContain(signedIn.token);
	});
});

describe("signing in", () => {
	beforeEach(async () => {
		await harness.accounts.signUp(signUpOf());
	});

	test("signs in with the right password, on a session of its own", async () => {
		const signedIn = valueOf(await harness.accounts.signIn(email("ana@example.com"), attempt("correct horse battery")));

		expect(valueOf(harness.accounts.authenticate(signedIn.token)).account.name).toBe("Ana");
		expect(countOf("sessions")).toBe(2);
	});

	test.each([
		{ name: "a wrong password", address: "ana@example.com", password: "wrong horse battery" },
		{ name: "an address with no account", address: "nobody@example.com", password: "correct horse battery" },
	])("answers $name the same way, and opens no session", async ({ address, password }) => {
		expect(await harness.accounts.signIn(email(address), attempt(password))).toEqual({ ok: false, error: { kind: "invalid-credentials" } });
		expect(countOf("sessions")).toBe(1);
	});
});

describe("a session", () => {
	test("is not recognized from a token nobody was given", () => {
		expect(harness.accounts.authenticate(opaqueText("made-up"))).toEqual({ ok: false, error: { kind: "not-signed-in" } });
	});

	test("ends when its lifetime passes without use, and is forgotten", async () => {
		const { token } = valueOf(await harness.accounts.signUp(signUpOf()));

		harness.advance(sessionLifetimeMs);

		expect(harness.accounts.authenticate(token)).toEqual({ ok: false, error: { kind: "not-signed-in" } });
		expect(countOf("sessions")).toBe(0);
	});

	test("stays alive for as long as its device keeps coming back", async () => {
		const { token } = valueOf(await harness.accounts.signUp(signUpOf()));

		for (let visit = 0; visit < 6; visit += 1) {
			harness.advance(sessionLifetimeMs * 0.6);

			expect(harness.accounts.authenticate(token).ok).toBe(true);
		}
	});

	test("ends on sign-out, for that device only", async () => {
		const first = valueOf(await harness.accounts.signUp(signUpOf()));
		const second = valueOf(await harness.accounts.signIn(email("ana@example.com"), attempt("correct horse battery")));

		harness.accounts.signOut(valueOf(harness.accounts.authenticate(first.token)).sessionId);

		expect(harness.accounts.authenticate(first.token).ok).toBe(false);
		expect(harness.accounts.authenticate(second.token).ok).toBe(true);
	});

	test("is purged once ended, while live ones are kept", async () => {
		await harness.accounts.signUp(signUpOf());
		harness.advance(sessionLifetimeMs - 1);

		const live = valueOf(await harness.accounts.signIn(email("ana@example.com"), attempt("correct horse battery")));

		harness.advance(1);
		harness.accounts.purgeExpiredSessions();

		expect(countOf("sessions")).toBe(1);
		expect(harness.accounts.authenticate(live.token).ok).toBe(true);
	});
});

describe("changing the profile", () => {
	test("changes the name and language, and nothing else", async () => {
		const { account } = valueOf(await harness.accounts.signUp(signUpOf()));

		const changed = valueOf(
			harness.accounts.updateProfile(account.id, { name: displayName("Ana María"), locale: "pt-BR", paymentAlias: absent }),
		);

		expect(changed).toEqual({ ...account, name: "Ana María", locale: "pt-BR" });
	});

	test("where a person wants to be paid is kept as they wrote it, shown to whoever asks, and taken back", async () => {
		const { account } = valueOf(await harness.accounts.signUp(signUpOf()));
		const alias = valueOf(toPaymentAlias("  ana.perez.mp  "));

		expect(account.paymentAlias).toEqual(absent);
		expect(harness.accounts.paymentAliasOf(account.id)).toEqual(absent);

		const said = valueOf(harness.accounts.updateProfile(account.id, { name: account.name, locale: account.locale, paymentAlias: found(alias) }));

		expect(said.paymentAlias).toEqual(found("ana.perez.mp"));
		expect(harness.accounts.paymentAliasOf(account.id)).toEqual(found("ana.perez.mp"));

		const unsaid = valueOf(harness.accounts.updateProfile(account.id, { name: account.name, locale: account.locale, paymentAlias: absent }));

		expect(unsaid.paymentAlias).toEqual(absent);
		expect(harness.accounts.paymentAliasOf(account.id)).toEqual(absent);
	});

	test.each(["", "   ", "a".repeat(61)])("%j is nowhere to be paid", (text) => {
		expect(toPaymentAlias(text)).toEqual({ ok: false, error: { kind: "invalid-payment-alias" } });
	});

	test("nobody is asked where an account that does not exist wants to be paid", () => {
		expect(harness.accounts.paymentAliasOf(asIdentifier("gone"))).toEqual(absent);
	});

	test("fails for an account that no longer exists", () => {
		expect(harness.accounts.updateProfile(asIdentifier("gone"), { name: displayName("Ana"), locale: "en", paymentAlias: absent })).toEqual({
			ok: false,
			error: { kind: "not-signed-in" },
		});
	});
});

describe("changing the password", () => {
	test("takes the new password, signs out every other device and keeps this one", async () => {
		const here = valueOf(await harness.accounts.signUp(signUpOf()));
		const elsewhere = valueOf(await harness.accounts.signIn(email("ana@example.com"), attempt("correct horse battery")));
		const who = valueOf(harness.accounts.authenticate(here.token));

		expect(await harness.accounts.changePassword(who, attempt("correct horse battery"), newPassword("a brand new passphrase"))).toEqual({
			ok: true,
			value: undefined,
		});

		expect(harness.accounts.authenticate(here.token).ok).toBe(true);
		expect(harness.accounts.authenticate(elsewhere.token).ok).toBe(false);
		expect((await harness.accounts.signIn(email("ana@example.com"), attempt("correct horse battery"))).ok).toBe(false);
		expect((await harness.accounts.signIn(email("ana@example.com"), attempt("a brand new passphrase"))).ok).toBe(true);
	});

	test("refuses when the current password is wrong, and changes nothing", async () => {
		const here = valueOf(await harness.accounts.signUp(signUpOf()));
		const who = valueOf(harness.accounts.authenticate(here.token));

		expect(await harness.accounts.changePassword(who, attempt("not my password"), newPassword("a brand new passphrase"))).toEqual({
			ok: false,
			error: { kind: "wrong-password" },
		});

		expect((await harness.accounts.signIn(email("ana@example.com"), attempt("correct horse battery"))).ok).toBe(true);
	});
});

describe("deleting the account", () => {
	test("removes the account and every session, and frees the address", async () => {
		const { account, token } = valueOf(await harness.accounts.signUp(signUpOf()));

		expect(await harness.accounts.deleteAccount(account.id, attempt("correct horse battery"))).toEqual({ ok: true, value: undefined });
		expect(harness.accounts.authenticate(token)).toEqual({ ok: false, error: { kind: "not-signed-in" } });
		expect(countOf("accounts")).toBe(0);
		expect(countOf("sessions")).toBe(0);
		expect((await harness.accounts.signUp(signUpOf())).ok).toBe(true);
	});

	test("refuses when the password is wrong, and removes nothing", async () => {
		const { account, token } = valueOf(await harness.accounts.signUp(signUpOf()));

		expect(await harness.accounts.deleteAccount(account.id, attempt("not my password"))).toEqual({
			ok: false,
			error: { kind: "wrong-password" },
		});

		expect(harness.accounts.authenticate(token).ok).toBe(true);
	});
});
