import { describe, expect, test } from "vitest";

import { avatarMaxBytes, toAvatar } from "./avatar";

const jpeg = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10];
const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00];
const webp = [0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56];

/**
 * A file that starts a given way and weighs a given number of bytes.
 *
 * @param start - Its first bytes.
 * @param length - How many bytes it has.
 * @returns The file.
 */
function fileOf(start: readonly number[], length: number): Uint8Array {
	const bytes = new Uint8Array(length);

	bytes.set(start);

	return bytes;
}

describe("a picture an account wears", () => {
	test.each([
		["image/jpeg", jpeg],
		["image/png", png],
		["image/webp", webp],
	] as const)("may be an %s, told by how it starts", (type, start) => {
		const bytes = Uint8Array.from(start);

		expect(toAvatar(bytes)).toEqual({ ok: true, value: { type, bytes } });
	});

	test("may weigh as much as a picture may, and no more", () => {
		expect(toAvatar(fileOf(jpeg, avatarMaxBytes)).ok).toBe(true);
		expect(toAvatar(fileOf(jpeg, avatarMaxBytes + 1))).toEqual({ ok: false, error: { kind: "invalid-avatar" } });
	});

	test.each([
		["nothing", []],
		["a GIF", [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]],
		["an SVG", [...Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")]],
		["a sound that starts like a WebP", [0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45]],
		["a JPEG cut short", [0xff, 0xd8]],
	])("may not be %s", (_what, start) => {
		expect(toAvatar(Uint8Array.from(start))).toEqual({ ok: false, error: { kind: "invalid-avatar" } });
	});
});
