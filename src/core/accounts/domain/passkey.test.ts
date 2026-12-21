import { describe, expect, test } from "vitest";

import { asIdentifier } from "#core/shared/domain/identifiers";
import { opaqueText } from "#core/shared/domain/opaque";

import { ceremonyLifetimeMs, ceremonyStartedAt, type Challenge, counterHolds, isCeremonyLive, passkeyNameMaxLength, toPasskeyName } from "./passkey";

describe("what a person calls a passkey", () => {
	test("is kept without the space around it", () => {
		expect(toPasskeyName("  My   phone ")).toEqual({ ok: true, value: "My phone" });
		expect(toPasskeyName("x".repeat(passkeyNameMaxLength)).ok).toBe(true);
	});

	test("is never blank and never longer than its line", () => {
		expect(toPasskeyName("   ")).toEqual({ ok: false, error: { kind: "invalid-passkey-name" } });
		expect(toPasskeyName("x".repeat(passkeyNameMaxLength + 1)).ok).toBe(false);
	});
});

describe("a started ceremony", () => {
	test("can be answered until its time runs out, and not at that moment", () => {
		const start = new Date("2026-06-01T12:00:00.000Z");
		const ceremony = ceremonyStartedAt(opaqueText<Challenge>("challenge"), { kind: "add", accountId: asIdentifier("account") }, start);

		expect(ceremony.purpose).toEqual({ kind: "add", accountId: "account" });
		expect(isCeremonyLive(ceremony, start)).toBe(true);
		expect(isCeremonyLive(ceremony, new Date(start.getTime() + ceremonyLifetimeMs - 1))).toBe(true);
		expect(isCeremonyLive(ceremony, new Date(start.getTime() + ceremonyLifetimeMs))).toBe(false);
	});
});

describe("an authenticator's counter", () => {
	test.each([
		[0, 0, true],
		[0, 1, true],
		[5, 6, true],
		[5, 900, true],
		[5, 5, false],
		[5, 4, false],
		[5, 0, false],
	])("kept at %i and shown at %i is believable: %s", (kept, shown, holds) => {
		expect(counterHolds(kept, shown)).toBe(holds);
	});
});
