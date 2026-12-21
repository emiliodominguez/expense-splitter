import { createDecipheriv, createECDH, createPublicKey, type ECDH, hkdfSync, randomBytes, verify } from "node:crypto";

import { describe, expect, test } from "vitest";

import {
	createPushSender,
	encryptPush,
	generateServerKeys,
	isPublicKey,
	maxPayloadBytes,
	proofOfSender,
	type PushTarget,
	type ServerKeys,
} from "./web-push";

const now = new Date("2026-03-01T12:00:00.000Z");

/**
 * A device that agreed to be notified: its target, and the private half only it holds.
 */
interface Device {
	readonly target: PushTarget;
	readonly keys: ECDH;
}

/**
 * Make a device, as a browser would when a person turns notifications on.
 *
 * @param endpoint - Where its push service takes messages for it.
 * @returns The device.
 */
function deviceAt(endpoint = "https://push.example.com/send/abc"): Device {
	const keys = createECDH("prime256v1");
	const publicKey = keys.generateKeys();

	return { target: { endpoint: new URL(endpoint), publicKey, secret: randomBytes(16) }, keys };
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
 * Read a message the way the device it was sent to does, following RFC 8291 from the receiving side.
 *
 * @param device - The device.
 * @param body - What was posted to its push service.
 * @returns The message.
 */
function readAs(device: Device, body: Buffer): Buffer {
	const salt = body.subarray(0, 16);
	const keyLength = body.readUInt8(20);
	const senderKey = body.subarray(21, 21 + keyLength);
	const sealed = body.subarray(21 + keyLength);
	const shared = device.keys.computeSecret(senderKey);
	const info = Buffer.concat([label("WebPush: info"), device.target.publicKey, senderKey]);
	const material = Buffer.from(hkdfSync("sha256", shared, device.target.secret, info, 32));
	const contentKey = Buffer.from(hkdfSync("sha256", material, salt, label("Content-Encoding: aes128gcm"), 16));
	const nonce = Buffer.from(hkdfSync("sha256", material, salt, label("Content-Encoding: nonce"), 12));
	const decipher = createDecipheriv("aes-128-gcm", contentKey, nonce);

	decipher.setAuthTag(sealed.subarray(-16));

	const record = Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]);

	expect(record.at(-1)).toBe(0x02);

	return record.subarray(0, -1);
}

/**
 * The value of a result a test knows succeeded.
 *
 * @param result - Outcome of an operation.
 * @returns Its value; throws naming the failure otherwise.
 */
function valueOf<Value>(result: { readonly ok: true; readonly value: Value } | { readonly ok: false; readonly error: unknown }): Value {
	if (!result.ok) {
		throw new Error(`Expected success, got ${JSON.stringify(result.error)}`);
	}

	return result.value;
}

/**
 * A stand-in for the network that notes what it was asked and answers with a status.
 *
 * @param status - What to answer.
 * @param asked - Where the requests are noted.
 * @returns The stand-in.
 */
function answering(status: number, asked: { url: string; init: RequestInit | undefined }[]): typeof fetch {
	return function post(input, init) {
		asked.push({ url: input instanceof URL ? input.href : JSON.stringify(input), init });

		return Promise.resolve(new Response(null, { status }));
	};
}

/**
 * The public key of a server, as the object a signature is checked against.
 *
 * @param keys - The server's keys.
 * @returns The key.
 */
function verifierOf(keys: ServerKeys): ReturnType<typeof createPublicKey> {
	const point = Buffer.from(keys.publicKey, "base64url");

	return createPublicKey({
		key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") },
		format: "jwk",
	});
}

describe("a message for one device", () => {
	test("is read by that device, and says where its one record ends", () => {
		const device = deviceAt();
		const body = valueOf(encryptPush(device.target, Buffer.from("Beto added Dinner")));

		expect(body.readUInt32BE(16)).toBe(4096);
		expect(body.readUInt8(20)).toBe(65);
		expect(readAs(device, body).toString()).toBe("Beto added Dinner");
	});

	test("is sealed anew each time, with a key of its own", () => {
		const device = deviceAt();
		const first = valueOf(encryptPush(device.target, Buffer.from("same words")));
		const second = valueOf(encryptPush(device.target, Buffer.from("same words")));

		expect(first.equals(second)).toBe(false);
		expect(first.subarray(21, 86).equals(second.subarray(21, 86))).toBe(false);
		expect(readAs(device, second).toString()).toBe("same words");
	});

	test("cannot be read by another device, nor with another secret", () => {
		const device = deviceAt();
		const body = valueOf(encryptPush(device.target, Buffer.from("for one only")));

		expect(() => readAs(deviceAt(), body)).toThrow(/authenticate|unable/iu);
		expect(() => readAs({ keys: device.keys, target: { ...device.target, secret: randomBytes(16) } }, body)).toThrow(/authenticate|unable/iu);
	});

	test("may be empty, and may weigh as much as one record holds and no more", () => {
		const device = deviceAt();

		expect(readAs(device, valueOf(encryptPush(device.target, new Uint8Array())))).toHaveLength(0);
		expect(readAs(device, valueOf(encryptPush(device.target, new Uint8Array(maxPayloadBytes))))).toHaveLength(maxPayloadBytes);
		expect(valueOf(encryptPush(device.target, new Uint8Array(maxPayloadBytes))).length).toBeLessThanOrEqual(4096);
		expect(encryptPush(device.target, new Uint8Array(maxPayloadBytes + 1))).toEqual({ ok: false, error: { kind: "payload-too-large" } });
	});

	test("is not made for a key that is no point of the curve", () => {
		const device = deviceAt();
		const offCurve = Buffer.concat([Buffer.from([0x04]), Buffer.alloc(64, 1)]);

		expect(encryptPush({ ...device.target, publicKey: offCurve }, Buffer.from("x"))).toEqual({ ok: false, error: { kind: "invalid-target" } });
	});
});

describe("a device's public key", () => {
	test("is an uncompressed point: sixty-five bytes behind their marker", () => {
		expect(isPublicKey(deviceAt().target.publicKey)).toBe(true);
		expect(isPublicKey(Buffer.from(generateServerKeys().publicKey, "base64url"))).toBe(true);
		expect(isPublicKey(new Uint8Array(65))).toBe(false);
		expect(isPublicKey(Buffer.concat([Buffer.from([0x04]), Buffer.alloc(63)]))).toBe(false);
		expect(isPublicKey(Buffer.concat([Buffer.from([0x04]), Buffer.alloc(65)]))).toBe(false);
	});
});

describe("the proof of who is sending", () => {
	test("names the push service and the sender, holds for twelve hours and is signed with the server's key", () => {
		const keys = generateServerKeys();
		const proof = proofOfSender(keys, new URL("https://push.example.com/send/abc?x=1"), "https://amigastos.example", now);
		const [, token = "", key = ""] = /^vapid t=([\w.-]+), k=([\w-]+)$/u.exec(proof) ?? [];
		const [header = "", claims = "", signature = ""] = token.split(".");

		expect(key).toBe(keys.publicKey);
		expect(JSON.parse(Buffer.from(header, "base64url").toString())).toEqual({ typ: "JWT", alg: "ES256" });

		expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toEqual({
			aud: "https://push.example.com",
			exp: now.getTime() / 1000 + 12 * 60 * 60,
			sub: "https://amigastos.example",
		});

		const signed = { key: verifierOf(keys), dsaEncoding: "ieee-p1363" } as const;

		expect(verify("sha256", Buffer.from(`${header}.${claims}`), signed, Buffer.from(signature, "base64url"))).toBe(true);
		expect(verify("sha256", Buffer.from(`${header}.${claims}x`), signed, Buffer.from(signature, "base64url"))).toBe(false);
	});

	test("is not one another server could make", () => {
		const proof = proofOfSender(generateServerKeys(), new URL("https://push.example.com/a"), "https://amigastos.example", now);
		const [header = "", claims = "", signature = ""] = (/t=([\w.-]+),/u.exec(proof)?.[1] ?? "").split(".");
		const other = { key: verifierOf(generateServerKeys()), dsaEncoding: "ieee-p1363" } as const;

		expect(verify("sha256", Buffer.from(`${header}.${claims}`), other, Buffer.from(signature, "base64url"))).toBe(false);
	});
});

describe("sending a message", () => {
	const settings = { keys: generateServerKeys(), subject: "https://amigastos.example", timeoutMs: 1000 };

	test("posts it sealed to the device's push service, proving who sends, and does not follow it elsewhere", async () => {
		const device = deviceAt();
		const asked: { url: string; init: RequestInit | undefined }[] = [];
		const sender = createPushSender(settings, () => now, answering(201, asked));

		await expect(sender.send(device.target, Buffer.from("hello"))).resolves.toEqual({ kind: "sent" });

		const [{ url, init } = { url: "", init: undefined }] = asked;
		const headers = new Headers(init?.headers);

		expect(asked).toHaveLength(1);
		expect(url).toBe("https://push.example.com/send/abc");
		expect(init?.method).toBe("POST");
		expect(init?.redirect).toBe("error");
		expect(headers.get("content-encoding")).toBe("aes128gcm");
		expect(headers.get("ttl")).toBe("86400");
		expect(headers.get("authorization")).toMatch(/^vapid t=[\w.-]+, k=[\w-]+$/u);
		expect(init?.body instanceof Uint8Array ? readAs(device, Buffer.from(init.body)).toString() : "not bytes").toBe("hello");
	});

	test.each([
		[200, { kind: "sent" }],
		[404, { kind: "gone" }],
		[410, { kind: "gone" }],
		[403, { kind: "refused", status: 403 }],
		[429, { kind: "refused", status: 429 }],
		[500, { kind: "refused", status: 500 }],
	] as const)("an answer of %i means %j", async (status, outcome) => {
		const sender = createPushSender(settings, () => now, answering(status, []));

		await expect(sender.send(deviceAt().target, Buffer.from("hello"))).resolves.toEqual(outcome);
	});

	test("a push service that cannot be reached is reported, not thrown", async () => {
		const sender = createPushSender(
			settings,
			() => now,
			() => Promise.reject(new TypeError("fetch failed")),
		);

		await expect(sender.send(deviceAt().target, Buffer.from("hello"))).resolves.toEqual({ kind: "unreachable" });
	});

	test("a device whose key cannot be used is gone, and nothing is posted", async () => {
		const asked: { url: string; init: RequestInit | undefined }[] = [];
		const sender = createPushSender(settings, () => now, answering(201, asked));
		const broken = { ...deviceAt().target, publicKey: Buffer.concat([Buffer.from([0x04]), Buffer.alloc(64, 1)]) };

		await expect(sender.send(broken, Buffer.from("hello"))).resolves.toEqual({ kind: "gone" });
		expect(asked).toHaveLength(0);
	});

	test("a message too heavy to send is refused, and nothing is posted", async () => {
		const asked: { url: string; init: RequestInit | undefined }[] = [];
		const sender = createPushSender(settings, () => now, answering(201, asked));

		await expect(sender.send(deviceAt().target, new Uint8Array(maxPayloadBytes + 1))).resolves.toEqual({ kind: "refused", status: 413 });
		expect(asked).toHaveLength(0);
	});
});
