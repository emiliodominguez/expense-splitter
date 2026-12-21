import { describe, expect, test } from "vitest";

import { avatarAddress, initialsOf, lightEnough, squareOf, toBase64 } from "./avatar";

describe("the letters of a person with no picture", () => {
	test.each([
		["Ana", "A"],
		["ana maría pérez", "AM"],
		["  Beto   Gómez ", "BG"],
		["émile zola", "ÉZ"],
		["😀 smile", "😀S"],
		["", ""],
		["   ", ""],
	])("%j is shown as %j", (name, initials) => {
		expect(initialsOf(name)).toBe(initials);
	});
});

describe("the square of a picture", () => {
	test("is the middle of a wide one", () => {
		expect(squareOf(400, 200)).toEqual({ x: 100, y: 0, side: 200 });
	});

	test("is the middle of a tall one", () => {
		expect(squareOf(300, 900)).toEqual({ x: 0, y: 300, side: 300 });
	});

	test("is all of a square one", () => {
		expect(squareOf(256, 256)).toEqual({ x: 0, y: 0, side: 256 });
	});
});

describe("bytes as text", () => {
	test("are written in base64, padded", () => {
		expect(toBase64(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("/9j/4A==");
		expect(toBase64(new Uint8Array())).toBe("");
	});

	test("of a long file are all written", () => {
		const bytes = Uint8Array.from({ length: 100_000 }, (_unused, index) => index % 256);

		const read = Uint8Array.from(atob(toBase64(bytes)), (character) => character.codePointAt(0) ?? 0);

		expect(read).toEqual(bytes);
	});
});

describe("a picture's address", () => {
	test("is its key under the avatar prefix", () => {
		expect(avatarAddress("aB-_9")).toBe("/api/avatars/aB-_9");
	});
});

/**
 * An encoder whose file weighs a thousand bytes per tenth of quality, and that notes what it was asked.
 *
 * @param asked - Where the qualities asked for are noted.
 * @returns The encoder.
 */
function encoder(asked: number[]): (quality: number) => Promise<Uint8Array> {
	return function encode(quality) {
		asked.push(quality);

		return Promise.resolve(new Uint8Array(Math.round(quality * 10_000)));
	};
}

describe("a picture light enough to send", () => {
	test("is the best one when it fits", async () => {
		const asked: number[] = [];
		const bytes = await lightEnough(encoder(asked), 8500);

		expect(bytes).toHaveLength(8500);
		expect(asked).toEqual([0.85]);
	});

	test("is the first lighter one that fits", async () => {
		const asked: number[] = [];
		const bytes = await lightEnough(encoder(asked), 6000);

		expect(bytes).toHaveLength(5500);
		expect(asked).toEqual([0.85, 0.7, 0.55]);
	});

	test("is none when even the lightest is too heavy", async () => {
		const asked: number[] = [];

		await expect(lightEnough(encoder(asked), 100)).resolves.toBeUndefined();
		expect(asked).toEqual([0.85, 0.7, 0.55, 0.4]);
	});

	test("is none when the browser cannot write it", async () => {
		await expect(lightEnough(() => Promise.resolve(undefined), 10_000)).resolves.toBeUndefined();
	});
});
