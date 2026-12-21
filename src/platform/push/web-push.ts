import { createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign } from "node:crypto";

import { fail, type Result, succeed } from "#core/shared/domain/result";

/**
 * What a browser hands over when a device agrees to be notified: where to send, and the two keys only that browser can
 * read a message with.
 */
export interface PushTarget {
	/**
	 * The address at the browser's push service that stands for this device.
	 */
	readonly endpoint: URL;
	/**
	 * The device's public key: a point of the P-256 curve, uncompressed.
	 */
	readonly publicKey: Uint8Array;
	/**
	 * A secret the device and the sender share, so the push service in between cannot forge a message.
	 */
	readonly secret: Uint8Array;
}

/**
 * The pair of keys a server proves itself to push services with. The private key never leaves the server; devices are
 * given the public one when they subscribe, and from then on take messages from nobody else.
 */
export interface ServerKeys {
	/**
	 * The private key, in PKCS #8 as PEM text.
	 */
	readonly privateKey: string;
	/**
	 * The public key: a point of the P-256 curve, uncompressed, in base64url.
	 */
	readonly publicKey: string;
}

/**
 * What became of a message handed to a push service.
 */
export type PushOutcome =
	| { readonly kind: "sent" }
	/**
	 * The device no longer takes messages at this address: it should be forgotten.
	 */
	| { readonly kind: "gone" }
	| { readonly kind: "refused"; readonly status: number }
	| { readonly kind: "unreachable" };

/**
 * Sends messages to devices through their browsers' push services.
 */
export interface PushSender {
	send(target: PushTarget, payload: Uint8Array): Promise<PushOutcome>;
}

/**
 * How many bytes a device's public key takes: a marker and the point's two coordinates.
 */
export const publicKeyBytes = 65;

/**
 * How many bytes the secret shared with a device takes.
 */
export const secretBytes = 16;

/**
 * The most a message may weigh before it is encrypted: what fits in the one record every push service takes.
 */
export const maxPayloadBytes = 3000;

const curve = "prime256v1";
const saltBytes = 16;
const recordSize = 4096;
const contentKeyBytes = 16;
const nonceBytes = 12;
const uncompressedMarker = 0x04;
// Says the record it ends is the last one.
const lastRecord = 0x02;
// How long a proof of who is sending holds: push services refuse one that holds for more than a day.
const proofLifetimeSeconds = 12 * 60 * 60;
// How long a push service keeps a message for a device that is not reachable.
const keepSeconds = 24 * 60 * 60;

/**
 * Make the pair of keys a server proves itself with.
 *
 * @returns The keys, in the forms they are stored and handed out in.
 */
export function generateServerKeys(): ServerKeys {
	const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: curve });
	const { x, y } = publicKey.export({ format: "jwk" });

	if (x === undefined || y === undefined) {
		throw new Error("A new key has no coordinates.");
	}

	const point = Buffer.concat([Buffer.from([uncompressedMarker]), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")]);

	return { privateKey: privateKey.export({ format: "pem", type: "pkcs8" }), publicKey: point.toString("base64url") };
}

/**
 * Whether bytes are a public key a device could hold: an uncompressed point, by its size and marker.
 *
 * @param bytes - The bytes.
 * @returns Whether they are.
 */
export function isPublicKey(bytes: Uint8Array): boolean {
	return bytes.length === publicKeyBytes && bytes[0] === uncompressedMarker;
}

/**
 * Derive bytes from a secret, as the encryption of push messages sets out.
 *
 * @param secret - The secret to derive from.
 * @param salt - What makes this derivation its own.
 * @param info - What the bytes are for.
 * @param length - How many bytes.
 * @returns The bytes.
 */
function derive(secret: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Buffer {
	return Buffer.from(hkdfSync("sha256", secret, salt, info, length));
}

/**
 * The label of a derivation: its text and the zero byte that ends it.
 *
 * @param text - The text.
 * @returns The label.
 */
function label(text: string): Buffer {
	return Buffer.concat([Buffer.from(text, "ascii"), Buffer.from([0])]);
}

/**
 * Encrypt a message so only one device can read it, as RFC 8291 sets out: a key made for this message alone is agreed
 * with the device's public key, and the message travels as one record of the `aes128gcm` encoding.
 *
 * @param target - The device.
 * @param payload - The message, of at most `maxPayloadBytes`.
 * @returns The body to post, or the failure when the device's key is no point of the curve or the message is too heavy.
 */
export function encryptPush(target: PushTarget, payload: Uint8Array): Result<Buffer, { readonly kind: "invalid-target" | "payload-too-large" }> {
	if (payload.length > maxPayloadBytes) {
		return fail({ kind: "payload-too-large" });
	}

	const ours = createECDH(curve);
	const ourPublicKey = ours.generateKeys();
	let shared: Buffer;

	try {
		shared = ours.computeSecret(target.publicKey);
	} catch {
		return fail({ kind: "invalid-target" });
	}

	const salt = randomBytes(saltBytes);
	const keyMaterial = derive(shared, target.secret, Buffer.concat([label("WebPush: info"), target.publicKey, ourPublicKey]), 32);
	const contentKey = derive(keyMaterial, salt, label("Content-Encoding: aes128gcm"), contentKeyBytes);
	const nonce = derive(keyMaterial, salt, label("Content-Encoding: nonce"), nonceBytes);
	const cipher = createCipheriv("aes-128-gcm", contentKey, nonce);
	const sealed = Buffer.concat([cipher.update(payload), cipher.update(Buffer.from([lastRecord])), cipher.final(), cipher.getAuthTag()]);
	const header = Buffer.alloc(saltBytes + 4 + 1);

	salt.copy(header);
	header.writeUInt32BE(recordSize, saltBytes);
	header.writeUInt8(ourPublicKey.length, saltBytes + 4);

	return succeed(Buffer.concat([header, ourPublicKey, sealed]));
}

/**
 * Write a value the way a signed token carries it.
 *
 * @param value - The value.
 * @returns Its JSON, in base64url.
 */
function tokenPart(value: unknown): string {
	return Buffer.from(JSON.stringify(value)).toString("base64url");
}

/**
 * The header that proves to a push service who is sending, as RFC 8292 sets out: a short-lived token naming the
 * service and the sender, signed with the server's private key.
 *
 * @param keys - The server's keys.
 * @param endpoint - Where the message is going.
 * @param subject - An address where whoever runs the server can be reached: an `https:` or `mailto:` one.
 * @param now - The current time.
 * @returns The value of the `Authorization` header.
 */
export function proofOfSender(keys: ServerKeys, endpoint: URL, subject: string, now: Date): string {
	const expires = Math.floor(now.getTime() / 1000) + proofLifetimeSeconds;
	const unsigned = `${tokenPart({ typ: "JWT", alg: "ES256" })}.${tokenPart({ aud: endpoint.origin, exp: expires, sub: subject })}`;
	const signature = sign("sha256", Buffer.from(unsigned), { key: createPrivateKey(keys.privateKey), dsaEncoding: "ieee-p1363" });

	return `vapid t=${unsigned}.${signature.toString("base64url")}, k=${keys.publicKey}`;
}

/**
 * What the sender is assembled from.
 */
export interface PushSettings {
	readonly keys: ServerKeys;
	/**
	 * An address where whoever runs the server can be reached, should a push service need to.
	 */
	readonly subject: string;
	/**
	 * How long a push service may take to answer before a message is given up.
	 */
	readonly timeoutMs: number;
}

/**
 * Build the sender. A message is posted once: one that does not get through is reported, never tried again, since what
 * it said is in the app for the person to find.
 *
 * @param settings - The server's keys, its contact and how long to wait.
 * @param clock - Tells when a message is sent.
 * @param post - Makes the request. The network's own by default; tests pass their own.
 * @returns The sender.
 */
export function createPushSender(settings: PushSettings, clock: () => Date, post: typeof fetch = fetch): PushSender {
	return {
		async send(target, payload) {
			const body = encryptPush(target, payload);

			if (!body.ok) {
				// A device whose key cannot be used will never take a message.
				return body.error.kind === "invalid-target" ? { kind: "gone" } : { kind: "refused", status: 413 };
			}

			let response: Response;

			try {
				response = await post(target.endpoint, {
					method: "POST",
					headers: {
						Authorization: proofOfSender(settings.keys, target.endpoint, settings.subject, clock()),
						"Content-Encoding": "aes128gcm",
						"Content-Type": "application/octet-stream",
						TTL: String(keepSeconds),
						Urgency: "normal",
					},
					body: new Uint8Array(body.value),
					// A push service answers where it was asked: one that sends elsewhere is not followed there.
					redirect: "error",
					signal: AbortSignal.timeout(settings.timeoutMs),
				});
			} catch {
				return { kind: "unreachable" };
			}

			// Nothing an answer says is needed, and an unread answer would hold its connection.
			await response.body?.cancel();

			if (response.ok) {
				return { kind: "sent" };
			}

			return response.status === 404 || response.status === 410 ? { kind: "gone" } : { kind: "refused", status: response.status };
		},
	};
}
