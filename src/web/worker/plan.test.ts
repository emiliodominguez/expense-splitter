import { describe, expect, test } from "vitest";

import { addressesIn, cacheNameOf, cachePrefix, isStylesheet, planFor } from "./plan";

const origin = "https://app.test";

/**
 * The facts of a request for one of the site's addresses, with defaults a test overrides.
 *
 * @param path - Address on the site, or a whole address elsewhere.
 * @param overrides - Facts that matter to the test.
 * @returns The facts.
 */
function facts(path: string, overrides: { readonly method?: string; readonly mode?: string } = {}): Parameters<typeof planFor>[0] {
	return { method: "GET", mode: "cors", url: new URL(path, origin).href, origin, ...overrides };
}

describe("planFor", () => {
	test.each([
		["/", "the page itself"],
		["/groups/abc", "a group's address"],
		["/join/s3cret?from=link", "an invitation"],
		["/sw.js", "even an address that names a file"],
	])("opening %s answers with the kept page, unless it is one of the app's own kept files (%s)", (path) => {
		expect(planFor(facts(path, { mode: "navigate" }))).toEqual({ kind: "shell", address: new URL(path, "https://app.example").pathname });
	});

	test("a built file is answered from what was kept, and kept when it is new", () => {
		expect(planFor(facts("/assets/index-abc123.js"))).toEqual({ kind: "kept", address: "/assets/index-abc123.js", keep: true });
	});

	test("another file of the app is answered from what was kept, and not kept behind the server's back", () => {
		expect(planFor(facts("/icon.svg"))).toEqual({ kind: "kept", address: "/icon.svg", keep: false });
	});

	test.each([
		["a procedure", facts("/api/groups/get", { method: "POST" })],
		["a GET under the API", facts("/api/health")],
		["a live stream", facts("/api/live/groups/abc")],
		["opening an API address", facts("/api/health", { mode: "navigate" })],
		["anything that is not a GET", facts("/", { method: "POST", mode: "navigate" })],
		["another site", facts("https://elsewhere.test/assets/font.woff2")],
	])("%s goes to the network", (_what, request) => {
		expect(planFor(request)).toEqual({ kind: "network" });
	});
});

describe("addressesIn", () => {
	test("finds what a built page names, once each, and nothing off the site", () => {
		const page = [
			'<link rel="manifest" href="/manifest.webmanifest" />',
			'<link rel="icon" href="/icon.svg" type="image/svg+xml" />',
			'<script type="module" crossorigin src="/assets/index-abc.js"></script>',
			'<link rel="stylesheet" crossorigin href="/assets/index-def.css">',
			'<link rel="stylesheet" crossorigin href="/assets/index-def.css">',
			'<a href="https://elsewhere.test/page">out</a>',
			'<img src="//cdn.test/pixel.png">',
			'<a href="relative/page">in</a>',
		].join("\n");

		expect(addressesIn(page)).toEqual(["/manifest.webmanifest", "/icon.svg", "/assets/index-abc.js", "/assets/index-def.css"]);
	});

	test("finds the fonts and images a stylesheet names, however they are quoted", () => {
		const sheet = [
			"@font-face{src:url(/assets/fraunces-latin.woff2) format('woff2')}",
			'.a{mask-image:url("/assets/check-mask.svg")}',
			".b{background-image:url('/assets/paper.webp')}",
			".c{background-image:url(data:image/png;base64,AAAA)}",
			".d{background-image:url(https://elsewhere.test/x.png)}",
		].join("");

		expect(addressesIn(sheet)).toEqual(["/assets/fraunces-latin.woff2", "/assets/check-mask.svg", "/assets/paper.webp"]);
	});

	test("only a stylesheet is read for more", () => {
		expect([isStylesheet("/assets/index-def.css"), isStylesheet("/assets/index-abc.js"), isStylesheet("/icon.svg")]).toEqual([
			true,
			false,
			false,
		]);
	});
});

describe("cacheNameOf", () => {
	test("tells versions apart under one recognizable prefix", () => {
		expect(cacheNameOf("abc")).not.toBe(cacheNameOf("abd"));
		expect(cacheNameOf("abc").startsWith(cachePrefix)).toBe(true);
	});
});
