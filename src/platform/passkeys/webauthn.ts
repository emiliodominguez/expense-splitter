import { createHash, createPublicKey, type KeyObject, verify } from "node:crypto";

import { absent, found, type Lookup } from "#core/shared/domain/lookup";
import { fail, type Result, succeed } from "#core/shared/domain/result";

/**
 * The site passkeys are made for: a passkey made for one site answers no other.
 */
export interface RelyingParty {
	/**
	 * The site's host name.
	 */
	readonly id: string;
	/**
	 * The addresses its pages are opened from. A ceremony run on any other page is refused.
	 */
	readonly origins: readonly string[];
}

/**
 * The kinds of key a passkey may sign with, each under the number browsers know it by.
 */
export const keyAlgorithms = { ES256: -7, RS256: -257 } as const;

export type KeyAlgorithm = keyof typeof keyAlgorithms;

/**
 * The heaviest public key taken: an RSA key of 4096 bits fits with room to spare.
 */
export const publicKeyMaxBytes = 1024;

/**
 * The longest identifier an authenticator may give a passkey.
 */
export const credentialIdMaxBytes = 1023;

const rsaMinBits = 2048;

// What an authenticator says about a ceremony starts with the hash of the site (32 bytes), one byte of flags and a
// counter of four bytes.
const hashBytes = 32;
const flagsAt = hashBytes;
const counterAt = flagsAt + 1;
const headBytes = counterAt + 4;
// A new passkey follows: 16 bytes naming the authenticator's model, the length of the identifier in two, the identifier.
const modelBytes = 16;
const userPresent = 0x01;
const userVerified = 0x04;
const carriesCredential = 0x40;

/**
 * What a browser's ceremony produced for a new passkey.
 */
export interface Registration {
	/**
	 * What the browser says it was asked, as the JSON text it signed over.
	 */
	readonly clientData: Uint8Array;
	readonly authenticatorData: Uint8Array;
	/**
	 * The new public key, as SubjectPublicKeyInfo.
	 */
	readonly publicKey: Uint8Array;
	/**
	 * The number of the key's algorithm.
	 */
	readonly algorithm: number;
}

/**
 * What a browser's ceremony produced to prove a passkey is held.
 */
export interface Assertion {
	readonly clientData: Uint8Array;
	readonly authenticatorData: Uint8Array;
	readonly signature: Uint8Array;
}

/**
 * A passkey's public half, as it is stored.
 */
export interface PasskeyKey {
	readonly publicKey: Uint8Array;
	readonly algorithm: KeyAlgorithm;
}

/**
 * A new passkey that passed every check.
 */
export interface Registered extends PasskeyKey {
	readonly credentialId: Uint8Array;
	readonly counter: number;
}

/**
 * Read a field of parsed JSON that must hold text.
 *
 * @param value - The parsed object.
 * @param field - The field's name.
 * @returns The text, or undefined.
 */
function textOf(value: object, field: string): string | undefined {
	const text: unknown = Object.entries(value).find(([name]) => name === field)?.[1];

	return typeof text === "string" ? text : undefined;
}

/**
 * Read what a browser says it was asked.
 *
 * @param clientData - The JSON text, as bytes.
 * @returns The object written there, or undefined when the bytes are not one.
 */
function objectIn(clientData: Uint8Array): object | undefined {
	let parsed: unknown;

	try {
		parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(clientData));
	} catch {
		return undefined;
	}

	return typeof parsed === "object" && parsed !== null ? parsed : undefined;
}

/**
 * The challenge a ceremony answered, as the browser wrote it down. Nothing else about the ceremony is checked here.
 *
 * @param clientData - What the browser says it was asked.
 * @returns The challenge, or that the bytes do not say.
 */
export function challengeOf(clientData: Uint8Array): Lookup<string> {
	const parsed = objectIn(clientData);
	const challenge = parsed === undefined ? undefined : textOf(parsed, "challenge");

	return challenge === undefined ? absent : found(challenge);
}

/**
 * Whether the browser ran the ceremony that was asked for: of the right kind, for the challenge handed out, on one of
 * the site's own pages and not inside another site's frame.
 *
 * @param party - The site.
 * @param clientData - What the browser says it was asked.
 * @param type - The kind of ceremony expected.
 * @param challenge - The challenge handed out.
 * @returns Whether it did.
 */
function ranAsAsked(party: RelyingParty, clientData: Uint8Array, type: "webauthn.create" | "webauthn.get", challenge: string): boolean {
	const parsed = objectIn(clientData);

	if (parsed === undefined) {
		return false;
	}

	const crossOrigin: unknown = Object.entries(parsed).find(([name]) => name === "crossOrigin")?.[1];

	return (
		textOf(parsed, "type") === type &&
		textOf(parsed, "challenge") === challenge &&
		party.origins.includes(textOf(parsed, "origin") ?? "") &&
		crossOrigin !== true
	);
}

/**
 * What an authenticator says about a ceremony, once it is known to be about this site and its holder was checked.
 */
interface AuthenticatorSays {
	readonly counter: number;
	/**
	 * The identifier of the passkey just made, when the ceremony made one.
	 */
	readonly credentialId: Lookup<Uint8Array>;
}

/**
 * Read what an authenticator says: it must be about this site, with its holder present and verified (a fingerprint, a
 * face, a PIN), since a passkey signs in by itself.
 *
 * @param party - The site.
 * @param data - The authenticator's bytes.
 * @returns What it says, or that it cannot be accepted.
 */
function authenticatorSays(party: RelyingParty, data: Uint8Array): Lookup<AuthenticatorSays> {
	if (data.length < headBytes) {
		return absent;
	}

	const bytes = Buffer.from(data.buffer, data.byteOffset, data.length);
	const flags = bytes.readUInt8(flagsAt);
	const site = createHash("sha256").update(party.id).digest();

	if (!site.equals(bytes.subarray(0, hashBytes)) || (flags & userPresent) === 0 || (flags & userVerified) === 0) {
		return absent;
	}

	const counter = bytes.readUInt32BE(counterAt);

	if ((flags & carriesCredential) === 0) {
		return found({ counter, credentialId: absent });
	}

	const lengthAt = headBytes + modelBytes;

	if (bytes.length < lengthAt + 2) {
		return absent;
	}

	const length = bytes.readUInt16BE(lengthAt);
	const credentialId = bytes.subarray(lengthAt + 2, lengthAt + 2 + length);

	if (length === 0 || length > credentialIdMaxBytes || credentialId.length !== length) {
		return absent;
	}

	return found({ counter, credentialId: found(new Uint8Array(credentialId)) });
}

/**
 * Read a public key of one of the kinds taken.
 *
 * @param key - The key and the kind it claims to be.
 * @returns The key ready to check signatures with, or that it is not of that kind or too weak.
 */
function keyOf(key: PasskeyKey): Lookup<KeyObject> {
	if (key.publicKey.length > publicKeyMaxBytes) {
		return absent;
	}

	let read: KeyObject;

	try {
		read = createPublicKey({ key: Buffer.from(key.publicKey), format: "der", type: "spki" });
	} catch {
		return absent;
	}

	const details = read.asymmetricKeyDetails;

	switch (key.algorithm) {
		case "ES256": {
			return read.asymmetricKeyType === "ec" && details?.namedCurve === "prime256v1" ? found(read) : absent;
		}

		case "RS256": {
			return read.asymmetricKeyType === "rsa" && (details?.modulusLength ?? 0) >= rsaMinBits ? found(read) : absent;
		}

		default: {
			return key.algorithm satisfies never;
		}
	}
}

/**
 * The kind of key a number stands for.
 *
 * @param number - The number a browser reported.
 * @returns The kind, or that it is none of those taken.
 */
function algorithmOf(number: number): Lookup<KeyAlgorithm> {
	const names: readonly KeyAlgorithm[] = ["ES256", "RS256"];
	const name = names.find((one) => keyAlgorithms[one] === number);

	return name === undefined ? absent : found(name);
}

/**
 * Check a new passkey. Nothing vouches for the authenticator's make: the key is taken on the word of the browser of the
 * person adding it, who is signed in and adds it to their own account.
 *
 * @param party - The site.
 * @param registration - What the browser's ceremony produced.
 * @param challenge - The challenge handed out for it.
 * @returns The passkey to keep, or that it cannot be accepted.
 */
export function verifyRegistration(
	party: RelyingParty,
	registration: Registration,
	challenge: string,
): Result<Registered, { readonly kind: "invalid-registration" }> {
	const refused = fail({ kind: "invalid-registration" } as const);

	if (!ranAsAsked(party, registration.clientData, "webauthn.create", challenge)) {
		return refused;
	}

	const says = authenticatorSays(party, registration.authenticatorData);
	const algorithm = algorithmOf(registration.algorithm);

	if (!says.found || !says.value.credentialId.found || !algorithm.found) {
		return refused;
	}

	const key = keyOf({ publicKey: registration.publicKey, algorithm: algorithm.value });

	if (!key.found) {
		return refused;
	}

	return succeed({
		credentialId: says.value.credentialId.value,
		// The key as this server writes it, so one key is always stored the same way.
		publicKey: new Uint8Array(key.value.export({ format: "der", type: "spki" })),
		algorithm: algorithm.value,
		counter: says.value.counter,
	});
}

/**
 * Check a proof that a passkey is held: the ceremony was the one asked for, about this site, with its holder verified,
 * and signed by the passkey's key.
 *
 * @param party - The site.
 * @param assertion - What the browser's ceremony produced.
 * @param key - The passkey's public half.
 * @param challenge - The challenge handed out for it.
 * @returns The authenticator's counter after this use, or that the proof does not hold.
 */
export function verifyAssertion(
	party: RelyingParty,
	assertion: Assertion,
	key: PasskeyKey,
	challenge: string,
): Result<{ readonly counter: number }, { readonly kind: "invalid-assertion" }> {
	const refused = fail({ kind: "invalid-assertion" } as const);

	if (!ranAsAsked(party, assertion.clientData, "webauthn.get", challenge)) {
		return refused;
	}

	const says = authenticatorSays(party, assertion.authenticatorData);
	const publicKey = keyOf(key);

	if (!says.found || !publicKey.found) {
		return refused;
	}

	const signed = Buffer.concat([assertion.authenticatorData, createHash("sha256").update(assertion.clientData).digest()]);
	let holds: boolean;

	try {
		holds = verify("sha256", signed, publicKey.value, assertion.signature);
	} catch {
		holds = false;
	}

	return holds ? succeed({ counter: says.value.counter }) : refused;
}
