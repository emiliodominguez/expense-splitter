import { describe, expect, test } from "vitest";

import { fromBase64Url, toBase64Url } from "./base64url";
import { dayOf } from "./dates";
import { creationOptions, requestOptions } from "./passkeys";

/**
 * The bytes handed to the browser, whichever way they are held.
 *
 * @param source - What the browser is handed.
 * @returns The bytes, one number each.
 */
function bytesIn(source: BufferSource): readonly number[] {
	return [...(source instanceof ArrayBuffer ? new Uint8Array(source) : new Uint8Array(source.buffer, source.byteOffset, source.byteLength))];
}

describe("what the browser is asked for to make a passkey", () => {
	const options = creationOptions(
		{
			challenge: "BP_-AA",
			site: "app.test",
			user: { id: toBase64Url(new TextEncoder().encode("account-1")), name: "ana@example.com", displayName: "Ana" },
			algorithms: [-7, -257],
			held: ["AQID", "BAUG"],
		},
		"Amigastos",
	);

	test("is one for this site and this account, answering the server's challenge", () => {
		expect(bytesIn(options.challenge)).toEqual([0x04, 0xff, 0xfe, 0x00]);
		expect(options.rp).toEqual({ id: "app.test", name: "Amigastos" });
		expect(new TextDecoder().decode(new Uint8Array(bytesIn(options.user.id)))).toBe("account-1");
		expect(options.user).toMatchObject({ name: "ana@example.com", displayName: "Ana" });
		expect(options.pubKeyCredParams).toEqual([
			{ type: "public-key", alg: -7 },
			{ type: "public-key", alg: -257 },
		]);
	});

	test("is one the device offers by itself, behind its holder's check, and never vouched for by its maker", () => {
		expect(options.authenticatorSelection).toEqual({ residentKey: "required", userVerification: "required" });
		expect(options.attestation).toBe("none");
	});

	test("leaves out the authenticators that already hold one for the account", () => {
		expect(options.excludeCredentials?.map((held) => [held.type, bytesIn(held.id)])).toEqual([
			["public-key", [1, 2, 3]],
			["public-key", [4, 5, 6]],
		]);
	});
});

describe("what the browser is asked for to sign in", () => {
	test("is any passkey of this site, with its holder checked", () => {
		const options = requestOptions({ challenge: "BP_-AA", site: "app.test" });

		expect(bytesIn(options.challenge)).toEqual([0x04, 0xff, 0xfe, 0x00]);
		expect(options).toMatchObject({ rpId: "app.test", userVerification: "required" });
		expect(options.allowCredentials).toBeUndefined();
	});
});

describe("bytes on their way to the server", () => {
	test("come back as they left", () => {
		const bytes = Uint8Array.from({ length: 300 }, (_unused, index) => index % 256);

		expect([...fromBase64Url(toBase64Url(bytes))]).toEqual([...bytes]);
		expect(toBase64Url(bytes)).toMatch(/^[\w-]+$/u);
	});
});

describe("the day a moment falls on", () => {
	test("is the one on the person's own calendar", () => {
		const moment = new Date(2026, 0, 5, 23, 30);

		expect(dayOf(moment.toISOString())).toBe("2026-01-05");
		expect(dayOf(new Date(2026, 11, 31, 0, 5).toISOString())).toBe("2026-12-31");
	});
});
