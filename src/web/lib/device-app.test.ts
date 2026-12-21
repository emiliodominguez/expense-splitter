import { describe, expect, test } from "vitest";

import { type InstallFacts, installWayOf } from "./device-app";

const desktop: InstallFacts = {
	standalone: false,
	promptReady: false,
	userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140 Safari/537.36",
	maxTouchPoints: 0,
};

const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile/15E148 Safari/604.1";
const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/19.0 Safari/605.1.15";

describe("how the app is installed on a device", () => {
	test.each([
		["running from the home screen", { standalone: true, promptReady: true }, "installed"],
		["running from the home screen of an iPhone", { standalone: true, userAgent: iphone }, "installed"],
		["a browser that offered to ask", { promptReady: true }, "prompt"],
		["an iPhone", { userAgent: iphone, maxTouchPoints: 5 }, "ios"],
		["an iPad that says it is a Mac", { userAgent: mac, maxTouchPoints: 5 }, "ios"],
		["a real Mac", { userAgent: mac, maxTouchPoints: 0 }, "menu"],
		["a Mac with one touch point", { userAgent: mac, maxTouchPoints: 1 }, "menu"],
		["a browser that offered nothing", {}, "menu"],
	] as const)("%s: %j is %s", (_case, facts, way) => {
		expect(installWayOf({ ...desktop, ...facts })).toBe(way);
	});
});
