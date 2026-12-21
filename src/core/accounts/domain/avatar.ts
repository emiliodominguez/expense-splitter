import type { Opaque } from "#core/shared/domain/opaque";
import { fail, type Result, succeed } from "#core/shared/domain/result";

/**
 * What a picture is fetched by. Each picture gets a new one nobody can guess, so its address never changes what it shows
 * and a device may keep it for good.
 */
export type AvatarKey = Opaque<string, "AvatarKey">;

/**
 * The kinds of picture an account may wear.
 */
export const avatarTypes = ["image/webp", "image/jpeg", "image/png"] as const;

export type AvatarType = (typeof avatarTypes)[number];

/**
 * The most a picture may weigh. The interface shrinks pictures well below this before sending them.
 */
export const avatarMaxBytes = 40 * 1024;

/**
 * A picture an account wears: bytes that start the way their kind does.
 */
export interface Avatar {
	readonly type: AvatarType;
	readonly bytes: Uint8Array;
}

// How each kind begins: a list of [offset, bytes] every file of that kind carries.
const signatures: readonly (readonly [AvatarType, readonly (readonly [number, readonly number[]])[]])[] = [
	["image/jpeg", [[0, [0xff, 0xd8, 0xff]]]],
	["image/png", [[0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]]]],
	[
		"image/webp",
		[
			[0, [0x52, 0x49, 0x46, 0x46]],
			[8, [0x57, 0x45, 0x42, 0x50]],
		],
	],
];

/**
 * Whether bytes carry a run of bytes at an offset.
 *
 * @param bytes - The file.
 * @param offset - Where the run starts.
 * @param run - The run.
 * @returns Whether it is there.
 */
function carries(bytes: Uint8Array, offset: number, run: readonly number[]): boolean {
	return run.every(function matches(byte, index) {
		return bytes[offset + index] === byte;
	});
}

/**
 * Check that bytes can be an account's picture: of a kind the app shows, and no heavier than a picture may be.
 *
 * @param bytes - What was sent.
 * @returns The picture, or the failure when it is too heavy or of no known kind, as an empty file is.
 */
export function toAvatar(bytes: Uint8Array): Result<Avatar, { readonly kind: "invalid-avatar" }> {
	if (bytes.length > avatarMaxBytes) {
		return fail({ kind: "invalid-avatar" });
	}

	const signature = signatures.find(function begins([, runs]) {
		return runs.every(function present([offset, run]) {
			return carries(bytes, offset, run);
		});
	});

	return signature ? succeed({ type: signature[0], bytes }) : fail({ kind: "invalid-avatar" });
}
