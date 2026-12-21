import { describe, expect, test } from "vitest";

import { endpointMaxLength, type SubscriptionDraft, toDeviceSubscription } from "./subscription";

const publicKey = new Uint8Array(65).fill(4, 0, 1);
const secret = new Uint8Array(16);

/**
 * What a device says of itself, with defaults a test overrides.
 *
 * @param overrides - Fields that matter to the test.
 * @returns The draft.
 */
function draft(overrides: Partial<SubscriptionDraft> = {}): SubscriptionDraft {
	return { endpoint: "https://fcm.googleapis.com/fcm/send/abc123", publicKey, secret, ...overrides };
}

const invalid = { ok: false, error: { kind: "invalid-subscription" } };

describe("a device to notify", () => {
	test.each([
		"https://fcm.googleapis.com/fcm/send/abc123",
		"https://updates.push.services.mozilla.com/wpush/v2/abc",
		"https://web.push.apple.com/QGk1",
		"https://db5p.notify.windows.com/w/?token=abc",
	])("is reached at %s", (endpoint) => {
		expect(toDeviceSubscription(draft({ endpoint }))).toEqual({ ok: true, value: { endpoint, publicKey, secret } });
	});

	test("is kept under one spelling of its address", () => {
		const subscription = toDeviceSubscription(draft({ endpoint: "HTTPS://FCM.googleapis.com:443/fcm/send/abc123" }));

		expect(subscription).toMatchObject({ ok: true, value: { endpoint: "https://fcm.googleapis.com/fcm/send/abc123" } });
	});

	test.each([
		["no address", ""],
		["no address at all", "not an address"],
		["plain HTTP", "http://fcm.googleapis.com/fcm/send/abc"],
		["another site", "https://example.com/push"],
		["the server's own network", "https://127.0.0.1/push"],
		["a name inside the network", "https://localhost/push"],
		["a site that only ends like a push service", "https://evilfcm.googleapis.com.example/push"],
		["a site that only starts like one", "https://fcm.googleapis.com.example.com/push"],
		["a lookalike of a push service's name", "https://notfcm.googleapis.com/push"],
		["the bare name every host of a service sits under", "https://push.apple.com/abc"],
		["another port", "https://fcm.googleapis.com:8443/fcm/send/abc"],
		["an address with a sign-in", "https://user:secret@fcm.googleapis.com/fcm/send/abc"],
		["an address with a name before the host", "https://fcm.googleapis.com@example.com/push"],
		["another scheme", "file:///etc/passwd"],
		["an address longer than any push service hands out", `https://fcm.googleapis.com/${"a".repeat(endpointMaxLength)}`],
	])("is not reached at %s", (_what, endpoint) => {
		expect(toDeviceSubscription(draft({ endpoint }))).toEqual(invalid);
	});

	test("has a public key of sixty-five bytes and a secret of sixteen", () => {
		expect(toDeviceSubscription(draft({ publicKey: new Uint8Array(64) }))).toEqual(invalid);
		expect(toDeviceSubscription(draft({ publicKey: new Uint8Array(66) }))).toEqual(invalid);
		expect(toDeviceSubscription(draft({ publicKey: new Uint8Array() }))).toEqual(invalid);
		expect(toDeviceSubscription(draft({ secret: new Uint8Array(15) }))).toEqual(invalid);
		expect(toDeviceSubscription(draft({ secret: new Uint8Array(17) }))).toEqual(invalid);
	});
});
