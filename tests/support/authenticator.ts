import { createHash, generateKeyPairSync, type KeyObject, randomBytes, sign } from "node:crypto";

/**
 * A passkey as a device would hold it: both halves of its key, and how many times it signed.
 */
export interface DevicePasskey {
	readonly id: Uint8Array;
	readonly privateKey: KeyObject;
	/**
	 * The public half, as SubjectPublicKeyInfo.
	 */
	readonly publicKey: Uint8Array;
	/**
	 * The number browsers know its algorithm by.
	 */
	readonly algorithm: number;
}

/**
 * Where and how a ceremony is run. A test changes one of these to run it wrong.
 */
export interface CeremonySetting {
	/**
	 * The host the device believes it is making or using the passkey for.
	 */
	readonly site: string;
	/**
	 * The page the browser says it ran the ceremony on.
	 */
	readonly origin: string;
	readonly type: string;
	readonly crossOrigin: boolean;
	readonly userPresent: boolean;
	readonly userVerified: boolean;
	readonly counter: number;
}

/**
 * The kinds of key the stand-in device can make: the two the app takes, and ones it must refuse.
 */
export type DeviceKey = "ES256" | "RS256" | "P-384" | "RSA-1024" | "DSA";

/**
 * Make a passkey the way a device does.
 *
 * @param kind - The kind of key.
 * @returns The passkey.
 */
export function makePasskey(kind: DeviceKey = "ES256"): DevicePasskey {
	const elliptic = kind === "ES256" || kind === "P-384";

	/**
	 * Make the two halves of a key that is not on a curve.
	 *
	 * @returns The pair.
	 */
	function other(): { readonly privateKey: KeyObject; readonly publicKey: KeyObject } {
		return kind === "DSA"
			? generateKeyPairSync("dsa", { modulusLength: 2048, divisorLength: 256 })
			: generateKeyPairSync("rsa", { modulusLength: kind === "RS256" ? 2048 : 1024 });
	}

	const pair = elliptic ? generateKeyPairSync("ec", { namedCurve: kind === "ES256" ? "prime256v1" : "secp384r1" }) : other();

	return {
		id: new Uint8Array(randomBytes(32)),
		privateKey: pair.privateKey,
		publicKey: new Uint8Array(pair.publicKey.export({ format: "der", type: "spki" })),
		algorithm: elliptic ? -7 : -257,
	};
}

/**
 * What a browser writes down about a ceremony, as the bytes it hands over.
 *
 * @param setting - Where and how the ceremony is run.
 * @param challenge - The challenge it answers.
 * @returns The JSON text, as bytes.
 */
export function clientDataOf(setting: CeremonySetting, challenge: string): Uint8Array {
	return new TextEncoder().encode(JSON.stringify({ type: setting.type, challenge, origin: setting.origin, crossOrigin: setting.crossOrigin }));
}

/**
 * What an authenticator says about a ceremony.
 *
 * @param setting - Where and how the ceremony is run.
 * @param made - The passkey just made, when the ceremony made one.
 * @returns The authenticator's bytes.
 */
export function authenticatorDataOf(setting: CeremonySetting, made?: DevicePasskey): Uint8Array {
	const flags = Buffer.from([(setting.userPresent ? 0x01 : 0) | (setting.userVerified ? 0x04 : 0) | (made ? 0x40 : 0)]);
	const counter = Buffer.alloc(4);

	counter.writeUInt32BE(setting.counter);

	const head = [createHash("sha256").update(setting.site).digest(), flags, counter];

	if (!made) {
		return new Uint8Array(Buffer.concat(head));
	}

	const length = Buffer.alloc(2);

	length.writeUInt16BE(made.id.length);

	// The authenticator's model (unsaid), the passkey's identifier, and its key again in a form the app does not read.
	return new Uint8Array(Buffer.concat([...head, Buffer.alloc(16), length, made.id, Buffer.from([0xa0])]));
}

/**
 * How a ceremony is run when nothing is wrong with it.
 *
 * @param kind - Whether it makes a passkey or uses one.
 * @param site - The site's host and the page the ceremony runs on.
 * @param site.id - The host.
 * @param site.origin - The page's address.
 * @returns The setting.
 */
export function settingOf(kind: "add" | "sign-in", site: { readonly id: string; readonly origin: string }): CeremonySetting {
	return {
		site: site.id,
		origin: site.origin,
		type: kind === "add" ? "webauthn.create" : "webauthn.get",
		crossOrigin: false,
		userPresent: true,
		userVerified: true,
		counter: 0,
	};
}

/**
 * What a browser hands over after a device makes a passkey.
 *
 * @param passkey - The passkey made.
 * @param challenge - The challenge the ceremony answers.
 * @param setting - Where and how the ceremony is run.
 * @returns The offer, as bytes.
 */
export function offerOf(
	passkey: DevicePasskey,
	challenge: string,
	setting: CeremonySetting,
): { readonly clientData: Uint8Array; readonly authenticatorData: Uint8Array; readonly publicKey: Uint8Array; readonly algorithm: number } {
	return {
		clientData: clientDataOf(setting, challenge),
		authenticatorData: authenticatorDataOf(setting, passkey),
		publicKey: passkey.publicKey,
		algorithm: passkey.algorithm,
	};
}

/**
 * What a browser hands over when a device proves it holds a passkey.
 *
 * @param passkey - The passkey that signs.
 * @param challenge - The challenge the ceremony answers.
 * @param setting - Where and how the ceremony is run.
 * @returns The proof, as bytes.
 */
export function proofOf(
	passkey: DevicePasskey,
	challenge: string,
	setting: CeremonySetting,
): { readonly clientData: Uint8Array; readonly authenticatorData: Uint8Array; readonly signature: Uint8Array } {
	const clientData = clientDataOf(setting, challenge);
	const authenticatorData = authenticatorDataOf(setting);
	const signed = Buffer.concat([authenticatorData, createHash("sha256").update(clientData).digest()]);

	return { clientData, authenticatorData, signature: new Uint8Array(sign("sha256", signed, passkey.privateKey)) };
}

/**
 * Write bytes the way a browser sends them.
 *
 * @param bytes - The bytes.
 * @returns Their base64url text.
 */
export function sent(bytes: Uint8Array): string {
	return Buffer.from(bytes).toString("base64url");
}
