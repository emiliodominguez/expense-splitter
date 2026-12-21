import { describe, expect, test } from "vitest";

import { challengeOf, credentialIdMaxBytes, publicKeyMaxBytes, verifyAssertion, verifyRegistration } from "#platform/passkeys/webauthn";

import { type CeremonySetting, type DeviceKey, makePasskey, offerOf, proofOf, settingOf } from "../support/authenticator";

const party = { id: "app.test", origins: ["https://app.test", "https://www.app.test"] };
const site = { id: "app.test", origin: "https://app.test" };
const challenge = "a-challenge-handed-out-once";
const adding = settingOf("add", site);
const signingIn = settingOf("sign-in", site);

/**
 * The same bytes with one of them changed.
 *
 * @param bytes - The bytes.
 * @param at - Which one to change.
 * @returns The changed copy.
 */
function tampered(bytes: Uint8Array, at: number): Uint8Array {
	const copy = new Uint8Array(bytes);

	copy[at] = (copy[at] ?? 0) ^ 0xff;

	return copy;
}

describe("a new passkey", () => {
	test.each<DeviceKey>(["ES256", "RS256"])("with a %s key is taken, under the identifier its authenticator gave it", (kind) => {
		const passkey = makePasskey(kind);
		const registered = verifyRegistration(party, offerOf(passkey, challenge, { ...adding, counter: 7 }), challenge);

		expect(registered).toEqual({
			ok: true,
			value: { credentialId: passkey.id, publicKey: passkey.publicKey, algorithm: kind, counter: 7 },
		});
	});

	test("made on another of the site's own pages is taken", () => {
		const offer = offerOf(makePasskey(), challenge, { ...adding, origin: "https://www.app.test" });

		expect(verifyRegistration(party, offer, challenge).ok).toBe(true);
	});

	test.each<[string, Partial<CeremonySetting>]>([
		["made on another site's page", { origin: "https://app.test.evil.example" }],
		["made for another site", { site: "evil.example" }],
		["made inside another site's frame", { crossOrigin: true }],
		["from a ceremony that uses a passkey instead of making one", { type: "webauthn.get" }],
		["whose holder was not there", { userPresent: false }],
		["whose holder was not verified", { userVerified: false }],
	])("%s is refused", (_name, wrong) => {
		const offer = offerOf(makePasskey(), challenge, { ...adding, ...wrong });

		expect(verifyRegistration(party, offer, challenge)).toEqual({ ok: false, error: { kind: "invalid-registration" } });
	});

	test("answering another challenge is refused", () => {
		expect(verifyRegistration(party, offerOf(makePasskey(), "another-challenge", adding), challenge).ok).toBe(false);
	});

	test.each<DeviceKey>(["P-384", "RSA-1024", "DSA"])("with a %s key, weaker or other than what it claims, is refused", (kind) => {
		expect(verifyRegistration(party, offerOf(makePasskey(kind), challenge, adding), challenge).ok).toBe(false);
	});

	test("whose key is not of the kind it claims, or of a kind not taken, is refused", () => {
		const offer = offerOf(makePasskey("ES256"), challenge, adding);

		expect(verifyRegistration(party, { ...offer, algorithm: -257 }, challenge).ok).toBe(false);
		expect(verifyRegistration(party, { ...offer, algorithm: -8 }, challenge).ok).toBe(false);
		expect(verifyRegistration(party, { ...offer, publicKey: new Uint8Array([1, 2, 3]) }, challenge).ok).toBe(false);
		expect(verifyRegistration(party, { ...offer, publicKey: new Uint8Array() }, challenge).ok).toBe(false);
	});

	test("whose key is heavier than any key taken is refused before it is read", () => {
		const heavy = makePasskey("RS256");
		const offer = offerOf(heavy, challenge, adding);
		const padded = new Uint8Array(publicKeyMaxBytes + 1);

		padded.set(heavy.publicKey);

		expect(heavy.publicKey.length).toBeLessThanOrEqual(publicKeyMaxBytes);
		expect(verifyRegistration(party, { ...offer, publicKey: padded }, challenge).ok).toBe(false);
	});

	test("whose authenticator names no passkey, or says less than it must, is refused", () => {
		const passkey = makePasskey();
		const offer = offerOf(passkey, challenge, adding);
		const says = offer.authenticatorData;
		// What an authenticator says when it only proves a passkey: nothing about a new one.
		const proving = proofOf(passkey, challenge, adding).authenticatorData;

		expect(verifyRegistration(party, { ...offer, authenticatorData: proving }, challenge).ok).toBe(false);
		expect(verifyRegistration(party, { ...offer, authenticatorData: says.subarray(0, 36) }, challenge).ok).toBe(false);
		expect(verifyRegistration(party, { ...offer, authenticatorData: says.subarray(0, 54) }, challenge).ok).toBe(false);
		// Cut inside the identifier: it says 32 bytes and carries fewer.
		expect(verifyRegistration(party, { ...offer, authenticatorData: says.subarray(0, 60) }, challenge).ok).toBe(false);
		expect(verifyRegistration(party, { ...offer, authenticatorData: new Uint8Array() }, challenge).ok).toBe(false);
	});

	test("with no identifier, or one longer than any authenticator gives, is refused", () => {
		const nameless = { ...makePasskey(), id: new Uint8Array() };
		const longest = { ...makePasskey(), id: new Uint8Array(credentialIdMaxBytes).fill(7) };
		const tooLong = { ...makePasskey(), id: new Uint8Array(credentialIdMaxBytes + 1).fill(7) };

		expect(verifyRegistration(party, offerOf(nameless, challenge, adding), challenge).ok).toBe(false);
		expect(verifyRegistration(party, offerOf(longest, challenge, adding), challenge).ok).toBe(true);
		expect(verifyRegistration(party, offerOf(tooLong, challenge, adding), challenge).ok).toBe(false);
	});

	test("whose browser wrote down something other than a ceremony is refused", () => {
		const offer = offerOf(makePasskey(), challenge, adding);

		for (const clientData of [new Uint8Array(), new TextEncoder().encode("null"), new TextEncoder().encode("[]"), new Uint8Array([0xff, 0xfe])]) {
			expect(verifyRegistration(party, { ...offer, clientData }, challenge).ok).toBe(false);
		}
	});
});

describe("a proof that a passkey is held", () => {
	test.each<DeviceKey>(["ES256", "RS256"])("signed by a %s passkey holds, and says what its counter shows", (kind) => {
		const passkey = makePasskey(kind);
		const key = { publicKey: passkey.publicKey, algorithm: kind === "ES256" ? ("ES256" as const) : ("RS256" as const) };

		expect(verifyAssertion(party, proofOf(passkey, challenge, { ...signingIn, counter: 41 }), key, challenge)).toEqual({
			ok: true,
			value: { counter: 41 },
		});
	});

	test("signed by another key does not hold", () => {
		const passkey = makePasskey();
		const other = makePasskey();
		const key = { publicKey: passkey.publicKey, algorithm: "ES256" as const };

		expect(verifyAssertion(party, proofOf(other, challenge, signingIn), key, challenge)).toEqual({
			ok: false,
			error: { kind: "invalid-assertion" },
		});
	});

	test("changed after it was signed does not hold", () => {
		const passkey = makePasskey();
		const key = { publicKey: passkey.publicKey, algorithm: "ES256" as const };
		const proof = proofOf(passkey, challenge, signingIn);
		// The counter is the last thing an authenticator says: one more use than it signed for.
		const recounted = tampered(proof.authenticatorData, proof.authenticatorData.length - 1);
		const respelled = new TextEncoder().encode(new TextDecoder().decode(proof.clientData).replace("{", "{ "));

		expect(verifyAssertion(party, { ...proof, authenticatorData: recounted }, key, challenge).ok).toBe(false);
		expect(verifyAssertion(party, { ...proof, clientData: respelled }, key, challenge).ok).toBe(false);
		expect(verifyAssertion(party, { ...proof, signature: tampered(proof.signature, 10) }, key, challenge).ok).toBe(false);
		expect(verifyAssertion(party, { ...proof, signature: new Uint8Array() }, key, challenge).ok).toBe(false);
		expect(verifyAssertion(party, proof, key, challenge).ok).toBe(true);
	});

	test.each<[string, Partial<CeremonySetting>]>([
		["made on another site's page", { origin: "https://evil.example" }],
		["made for another site", { site: "evil.example" }],
		["made inside another site's frame", { crossOrigin: true }],
		["from a ceremony that makes a passkey", { type: "webauthn.create" }],
		["whose holder was not there", { userPresent: false }],
		["whose holder was not verified", { userVerified: false }],
	])("%s does not hold, however well it is signed", (_name, wrong) => {
		const passkey = makePasskey();
		const key = { publicKey: passkey.publicKey, algorithm: "ES256" as const };

		expect(verifyAssertion(party, proofOf(passkey, challenge, { ...signingIn, ...wrong }), key, challenge).ok).toBe(false);
	});

	test("answering another challenge does not hold", () => {
		const passkey = makePasskey();
		const key = { publicKey: passkey.publicKey, algorithm: "ES256" as const };

		expect(verifyAssertion(party, proofOf(passkey, "another-challenge", signingIn), key, challenge).ok).toBe(false);
	});

	test("checked against a key kept as another kind than it is does not hold", () => {
		const passkey = makePasskey();

		expect(
			verifyAssertion(party, proofOf(passkey, challenge, signingIn), { publicKey: passkey.publicKey, algorithm: "RS256" }, challenge).ok,
		).toBe(false);
	});
});

describe("the challenge an answer says it answers", () => {
	test("is read from what the browser wrote down", () => {
		expect(challengeOf(proofOf(makePasskey(), challenge, signingIn).clientData)).toEqual({ found: true, value: challenge });
	});

	test("is none when the browser wrote down no ceremony", () => {
		for (const text of ["", "null", "7", '{"challenge":7}', "{}"]) {
			expect(challengeOf(new TextEncoder().encode(text))).toEqual({ found: false });
		}

		expect(challengeOf(new Uint8Array([0xff]))).toEqual({ found: false });
	});
});
