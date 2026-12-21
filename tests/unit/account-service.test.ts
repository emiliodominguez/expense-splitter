import { beforeEach, describe, expect, test } from "vitest";

import { type AvatarKey, resetLifetimeMs, type ResetToken, sessionLifetimeMs, toAvatar, toPaymentAlias } from "#core/accounts/index";
import { asIdentifier } from "#core/shared/domain/identifiers";
import { absent, found, type Lookup } from "#core/shared/domain/lookup";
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
function countOf(table: "accounts" | "sessions" | "password_resets" | "avatars"): number {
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
		harness.accounts.purgeExpired();

		expect(countOf("sessions")).toBe(1);
		expect(harness.accounts.authenticate(live.token).ok).toBe(true);
	});
});

describe("whether a session is still good", () => {
	test("it is while its device is signed in, and not once it signs out, runs out or never was", async () => {
		const signedIn = valueOf(await harness.accounts.signUp(signUpOf()));
		const { sessionId } = valueOf(harness.accounts.authenticate(signedIn.token));

		expect(harness.accounts.isSessionLive(sessionId)).toBe(true);
		expect(harness.accounts.isSessionLive(asIdentifier("never-was"))).toBe(false);

		harness.advance(sessionLifetimeMs - 1);

		expect(harness.accounts.isSessionLive(sessionId)).toBe(true);

		harness.advance(1);

		expect(harness.accounts.isSessionLive(sessionId)).toBe(false);
	});

	test("it is not once its device signed out", async () => {
		const signedIn = valueOf(await harness.accounts.signUp(signUpOf()));
		const { sessionId } = valueOf(harness.accounts.authenticate(signedIn.token));

		harness.accounts.signOut(sessionId);

		expect(harness.accounts.isSessionLive(sessionId)).toBe(false);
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

/**
 * The link mailed last.
 *
 * @returns Its token.
 */
function lastToken(): ResetToken {
	const last = harness.mailed.at(-1);

	if (!last) {
		throw new Error("No reset link was mailed.");
	}

	return last.token;
}

describe("resetting a forgotten password", () => {
	const ana = email("ana@example.com");
	const twoMinutes = 2 * 60 * 1000;

	test("mails a link that sets a new password, signs this device in and every other one out", async () => {
		const before = valueOf(await harness.accounts.signUp(signUpOf()));

		expect(harness.accounts.requestPasswordReset(ana)).toEqual({ ok: true, value: undefined });
		expect(harness.mailed).toHaveLength(1);
		expect(harness.mailed[0]?.account).toEqual(before.account);

		const after = valueOf(await harness.accounts.resetPassword(lastToken(), newPassword("a brand new passphrase")));

		expect(after.account).toEqual(before.account);
		expect(harness.accounts.authenticate(after.token).ok).toBe(true);
		expect(harness.accounts.authenticate(before.token).ok).toBe(false);
		expect((await harness.accounts.signIn(ana, attempt("correct horse battery"))).ok).toBe(false);
		expect((await harness.accounts.signIn(ana, attempt("a brand new passphrase"))).ok).toBe(true);
	});

	test("answers the same for an address with no account, and mails nothing", () => {
		expect(harness.accounts.requestPasswordReset(email("nobody@example.com"))).toEqual({ ok: true, value: undefined });
		expect(harness.mailed).toHaveLength(0);
		expect(countOf("password_resets")).toBe(0);
	});

	test("a link works once", async () => {
		await harness.accounts.signUp(signUpOf());
		harness.accounts.requestPasswordReset(ana);

		expect((await harness.accounts.resetPassword(lastToken(), newPassword("a brand new passphrase"))).ok).toBe(true);
		expect(await harness.accounts.resetPassword(lastToken(), newPassword("yet another passphrase"))).toEqual({
			ok: false,
			error: { kind: "invalid-reset" },
		});

		expect((await harness.accounts.signIn(ana, attempt("a brand new passphrase"))).ok).toBe(true);
	});

	test("a link followed twice at the same moment sets one password", async () => {
		await harness.accounts.signUp(signUpOf());
		harness.accounts.requestPasswordReset(ana);

		const outcomes = await Promise.all([
			harness.accounts.resetPassword(lastToken(), newPassword("a brand new passphrase")),
			harness.accounts.resetPassword(lastToken(), newPassword("yet another passphrase")),
		]);

		expect(outcomes.filter((outcome) => outcome.ok)).toHaveLength(1);
		expect(countOf("sessions")).toBe(1);
	});

	test.each([
		[resetLifetimeMs - 1, true],
		[resetLifetimeMs, false],
	])("a link %d ms old works: %s", async (age, works) => {
		await harness.accounts.signUp(signUpOf());
		harness.accounts.requestPasswordReset(ana);
		harness.advance(age);

		expect((await harness.accounts.resetPassword(lastToken(), newPassword("a brand new passphrase"))).ok).toBe(works);
		expect((await harness.accounts.signIn(ana, attempt("correct horse battery"))).ok).toBe(!works);
	});

	test("a link that ran out is spent by the attempt, and purged otherwise", async () => {
		await harness.accounts.signUp(signUpOf());
		harness.accounts.requestPasswordReset(ana);
		harness.advance(resetLifetimeMs - 1);
		harness.accounts.purgeExpired();

		expect(countOf("password_resets")).toBe(1);

		harness.advance(1);
		harness.accounts.purgeExpired();

		expect(countOf("password_resets")).toBe(0);
	});

	test("text nobody was mailed is no link", async () => {
		await harness.accounts.signUp(signUpOf());
		harness.accounts.requestPasswordReset(ana);

		expect(await harness.accounts.resetPassword(opaqueText<ResetToken>("guess"), newPassword("a brand new passphrase"))).toEqual({
			ok: false,
			error: { kind: "invalid-reset" },
		});

		expect(countOf("password_resets")).toBe(1);
	});

	test.each([
		[twoMinutes - 1, 1],
		[twoMinutes, 2],
	])("asking again after %d ms leaves %d mails sent", async (pause, mails) => {
		await harness.accounts.signUp(signUpOf());
		harness.accounts.requestPasswordReset(ana);
		harness.advance(pause);
		harness.accounts.requestPasswordReset(ana);

		expect(harness.mailed).toHaveLength(mails);
	});

	test("asking again makes the earlier link useless", async () => {
		await harness.accounts.signUp(signUpOf());
		harness.accounts.requestPasswordReset(ana);

		const earlier = lastToken();

		harness.advance(twoMinutes);
		harness.accounts.requestPasswordReset(ana);

		expect((await harness.accounts.resetPassword(earlier, newPassword("a brand new passphrase"))).ok).toBe(false);
		expect((await harness.accounts.resetPassword(lastToken(), newPassword("a brand new passphrase"))).ok).toBe(true);
	});

	test("changing the password the usual way makes a mailed link useless", async () => {
		const here = valueOf(await harness.accounts.signUp(signUpOf()));

		harness.accounts.requestPasswordReset(ana);
		await harness.accounts.changePassword(
			valueOf(harness.accounts.authenticate(here.token)),
			attempt("correct horse battery"),
			newPassword("a brand new passphrase"),
		);

		expect((await harness.accounts.resetPassword(lastToken(), newPassword("yet another passphrase"))).ok).toBe(false);
	});

	test("stores no token, and deleting the account takes its request with it", async () => {
		await harness.accounts.signUp(signUpOf());
		harness.accounts.requestPasswordReset(ana);

		expect(JSON.stringify(harness.database.prepare("SELECT * FROM password_resets").all())).not.toContain(lastToken());

		const { account } = valueOf(await harness.accounts.signIn(ana, attempt("correct horse battery")));

		await harness.accounts.deleteAccount(account.id, attempt("correct horse battery"));

		expect(countOf("password_resets")).toBe(0);
	});

	test("a server that sends no mail says so instead of pretending", async () => {
		const silent = await createAccountsHarness("no-mail");

		await silent.accounts.signUp(signUpOf());

		expect(silent.accounts.requestPasswordReset(ana)).toEqual({ ok: false, error: { kind: "reset-unavailable" } });
	});
});

/**
 * The key of a picture a test knows is worn.
 *
 * @param avatar - What an account says it wears.
 * @returns The key; throws when it wears none.
 */
function keyOf(avatar: Lookup<AvatarKey>): AvatarKey {
	if (!avatar.found) {
		throw new Error("Expected a picture, got none.");
	}

	return avatar.value;
}

describe("the picture a person wears", () => {
	const first = valueOf(toAvatar(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1])));
	const second = valueOf(toAvatar(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 2])));

	test("is none until they choose one, then is fetched by a key nobody else has", async () => {
		const { account } = valueOf(await harness.accounts.signUp(signUpOf()));

		expect(account.avatar).toEqual(absent);
		expect(harness.accounts.avatarKeyOf(account.id)).toEqual(absent);

		const wearing = valueOf(harness.accounts.setAvatar(account.id, first));
		const key = keyOf(wearing.avatar);

		expect(wearing).toEqual({ ...account, avatar: found(key) });
		expect(harness.accounts.avatarKeyOf(account.id)).toEqual(found(key));
		expect(harness.accounts.avatar(key)).toEqual(found({ type: "image/jpeg", bytes: first.bytes }));

		const again = valueOf(await harness.accounts.signIn(email("ana@example.com"), attempt("correct horse battery")));

		expect(valueOf(harness.accounts.authenticate(again.token)).account.avatar).toEqual(found(key));
	});

	test("a new one takes the place of the old one, under a new key", async () => {
		const { account } = valueOf(await harness.accounts.signUp(signUpOf()));
		const before = keyOf(valueOf(harness.accounts.setAvatar(account.id, first)).avatar);
		const after = keyOf(valueOf(harness.accounts.setAvatar(account.id, second)).avatar);

		expect(after).not.toBe(before);
		expect(harness.accounts.avatar(before)).toEqual(absent);
		expect(harness.accounts.avatar(after)).toEqual(found({ type: "image/png", bytes: second.bytes }));
		expect(countOf("avatars")).toBe(1);
	});

	test("is taken off, and taking off none changes nothing", async () => {
		const { account } = valueOf(await harness.accounts.signUp(signUpOf()));
		const worn = keyOf(valueOf(harness.accounts.setAvatar(account.id, first)).avatar);

		expect(valueOf(harness.accounts.removeAvatar(account.id))).toEqual(account);
		expect(harness.accounts.avatar(worn)).toEqual(absent);
		expect(valueOf(harness.accounts.removeAvatar(account.id))).toEqual(account);
		expect(countOf("avatars")).toBe(0);
	});

	test("goes with the account", async () => {
		const { account } = valueOf(await harness.accounts.signUp(signUpOf()));

		harness.accounts.setAvatar(account.id, first);
		await harness.accounts.deleteAccount(account.id, attempt("correct horse battery"));

		expect(countOf("avatars")).toBe(0);
	});

	test("is nobody's to change once the account is gone", () => {
		expect(harness.accounts.setAvatar(asIdentifier("gone"), first)).toEqual({ ok: false, error: { kind: "not-signed-in" } });
		expect(harness.accounts.removeAvatar(asIdentifier("gone"))).toEqual({ ok: false, error: { kind: "not-signed-in" } });
		expect(harness.accounts.avatarKeyOf(asIdentifier("gone"))).toEqual(absent);
		expect(countOf("avatars")).toBe(0);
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
