import { describe, expect, test } from "vitest";

import { fromBase64Url, toBase64Url } from "./base64url";
import { type NotifyFacts, notifyStateOf } from "./notifications";

const able: NotifyFacts = { supported: true, appleTouch: false, standalone: false, permission: "default", subscribed: false };

describe("where a device stands on being notified", () => {
	test.each([
		["off until the person turns it on", able, "off"],
		["on once they allowed it and the browser subscribed", { ...able, permission: "granted", subscribed: true }, "on"],
		["off when they allowed it and the browser holds no subscription", { ...able, permission: "granted" }, "off"],
		["off when a subscription is left from before they took the permission back", { ...able, subscribed: true }, "off"],
		["blocked when they said no to the browser", { ...able, permission: "denied" }, "denied"],
		["blocked even with a subscription left over", { ...able, permission: "denied", subscribed: true }, "denied"],
		["not possible where the browser cannot", { ...able, supported: false }, "unsupported"],
		["a matter of installing first on an iPhone in Safari", { ...able, supported: false, appleTouch: true }, "ios"],
		["not possible on an installed app that still cannot", { ...able, supported: false, appleTouch: true, standalone: true }, "unsupported"],
		["off on an installed app on an iPhone", { ...able, appleTouch: true, standalone: true }, "off"],
	] as const)("is %s", (_what, facts, state) => {
		expect(notifyStateOf(facts)).toBe(state);
	});
});

describe("a key in base64url", () => {
	test("is read to its bytes, whatever marks it uses", () => {
		expect([...fromBase64Url("BP_-AA")]).toEqual([0x04, 0xff, 0xfe, 0x00]);
		expect([...fromBase64Url("")]).toEqual([]);
		expect(toBase64Url(new Uint8Array([0x04, 0xff, 0xfe, 0x00]))).toBe("BP_-AA");
		expect(toBase64Url(new Uint8Array([0xfb, 0xff]).buffer)).toBe("-_8");
	});

	test("of a server is sixty-five bytes behind their marker", () => {
		const key = fromBase64Url(`B${"A".repeat(86)}`);

		expect(key).toHaveLength(65);
		expect(key[0]).toBe(0x04);
	});
});
