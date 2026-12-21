import { describe, expect, test } from "vitest";

import { asIdentifier } from "#core/shared/domain/identifiers";

import { toDisplayName } from "./display-name";
import { toEmailAddress } from "./email-address";
import { passwordMaxLength, passwordMinLength, toNewPassword, toPasswordAttempt } from "./password";
import { checkSession, sessionExpiry, sessionLifetimeMs } from "./session";

describe("toEmailAddress", () => {
	test.each([
		["ana@example.com", "ana@example.com"],
		["  Ana@Example.COM ", "ana@example.com"],
		["a.b+tag@sub.example.co", "a.b+tag@sub.example.co"],
	])("stores %j as %s", (typed, stored) => {
		expect(toEmailAddress(typed)).toEqual({ ok: true, value: stored });
	});

	test.each(["", "ana", "ana@", "@example.com", "ana@example", "ana @example.com", "ana@@example.com", `${"a".repeat(250)}@example.com`])(
		"rejects %j",
		(typed) => {
			expect(toEmailAddress(typed)).toEqual({ ok: false, error: { kind: "invalid-email" } });
		},
	);
});

describe("toDisplayName", () => {
	test.each([
		["Ana", "Ana"],
		["  Ana   María  ", "Ana María"],
		["👩‍👩‍👧".repeat(60), "👩‍👩‍👧".repeat(60)],
	])("stores %j as %s", (typed, stored) => {
		expect(toDisplayName(typed)).toEqual({ ok: true, value: stored });
	});

	test.each(["", "   ", "a".repeat(61)])("rejects %j", (typed) => {
		expect(toDisplayName(typed)).toEqual({ ok: false, error: { kind: "invalid-name" } });
	});
});

describe("passwords", () => {
	test("accepts a new password at each limit", () => {
		expect(toNewPassword("a".repeat(passwordMinLength)).ok).toBe(true);
		expect(toNewPassword("a".repeat(passwordMaxLength)).ok).toBe(true);
	});

	test("rejects a new password under the minimum, naming it", () => {
		expect(toNewPassword("a".repeat(passwordMinLength - 1))).toEqual({
			ok: false,
			error: { kind: "password-too-short", minimum: passwordMinLength },
		});
	});

	test("rejects a new password over the maximum, naming it", () => {
		expect(toNewPassword("a".repeat(passwordMaxLength + 1))).toEqual({
			ok: false,
			error: { kind: "password-too-long", maximum: passwordMaxLength },
		});
	});

	test("takes a short attempt, so an account from an older policy still signs in", () => {
		expect(toPasswordAttempt("old")).toEqual({ ok: true, value: "old" });
	});

	test("rejects an attempt over the maximum", () => {
		expect(toPasswordAttempt("a".repeat(passwordMaxLength + 1))).toEqual({
			ok: false,
			error: { kind: "password-too-long", maximum: passwordMaxLength },
		});
	});
});

describe("checkSession", () => {
	const now = new Date("2026-06-01T12:00:00.000Z");

	/**
	 * A session with a given time left.
	 *
	 * @param remainingMs - Time from now until it expires.
	 * @returns What checking it now decides.
	 */
	function checkWith(remainingMs: number): ReturnType<typeof checkSession> {
		return checkSession({ id: asIdentifier("s"), accountId: asIdentifier("a"), expiresAt: new Date(now.getTime() + remainingMs) }, now);
	}

	test.each([0, -1, -sessionLifetimeMs])("has ended with %d ms left", (remaining) => {
		expect(checkWith(remaining)).toEqual({ kind: "expired" });
	});

	test.each([sessionLifetimeMs, sessionLifetimeMs / 2])("carries on as it is with %d ms left", (remaining) => {
		expect(checkWith(remaining)).toEqual({ kind: "valid" });
	});

	test.each([sessionLifetimeMs / 2 - 1, 1])("gets a fresh lifetime with %d ms left", (remaining) => {
		expect(checkWith(remaining)).toEqual({ kind: "extend", expiresAt: sessionExpiry(now) });
	});
});
