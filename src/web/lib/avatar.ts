import { limits } from "#contracts/limits";
import { avatarPrefix } from "#contracts/paths";

/**
 * How many pixels wide and tall a picture is sent: enough for the largest place it is shown, on a dense screen.
 */
export const avatarSide = 256;

// From the best a picture can look to the least it may, tried in order until one is light enough.
const qualities = [0.85, 0.7, 0.55, 0.4] as const;

// How many bytes are turned into text at a time, so no call takes more arguments than an engine allows.
const chunkBytes = 0x80_00;

/**
 * Where the picture a key names is fetched.
 *
 * @param key - The picture's key.
 * @returns Its address.
 */
export function avatarAddress(key: string): string {
	return `${avatarPrefix}${encodeURIComponent(key)}`;
}

/**
 * The letters that stand for a person who wears no picture: the first of their first two words.
 *
 * @param name - What the person is called.
 * @returns One or two letters, in capitals; nothing for a blank name.
 * @example
 * initialsOf("ana maría pérez"); // "AM"
 */
export function initialsOf(name: string): string {
	return name
		.trim()
		.split(/\s+/u)
		.slice(0, 2)
		.map(function first(word) {
			// A letter may take more than one unit of text: take the whole letter.
			const [letter = ""] = word;

			return letter.toLocaleUpperCase();
		})
		.join("");
}

/**
 * The largest square in the middle of a picture.
 *
 * @param width - How wide the picture is.
 * @param height - How tall it is.
 * @returns Where the square starts and how long its side is.
 */
export function squareOf(width: number, height: number): { readonly x: number; readonly y: number; readonly side: number } {
	const side = Math.min(width, height);

	return { x: (width - side) / 2, y: (height - side) / 2, side };
}

/**
 * Write bytes as base64.
 *
 * @param bytes - The bytes.
 * @returns Their text.
 */
export function toBase64(bytes: Uint8Array): string {
	let binary = "";

	for (let start = 0; start < bytes.length; start += chunkBytes) {
		binary += String.fromCodePoint(...bytes.subarray(start, start + chunkBytes));
	}

	return btoa(binary);
}

/**
 * The best-looking version of a picture that is light enough to send.
 *
 * @param encode - Writes the picture at a quality between 0 and 1.
 * @param maxBytes - The most a picture may weigh.
 * @param from - Which quality to start at.
 * @returns The picture's bytes, or nothing when even its lightest version is too heavy or it cannot be written.
 */
export async function lightEnough(
	encode: (quality: number) => Promise<Uint8Array | undefined>,
	maxBytes: number,
	from = 0,
): Promise<Uint8Array | undefined> {
	const quality = qualities[from];

	if (quality === undefined) {
		return undefined;
	}

	const bytes = await encode(quality);

	if (bytes === undefined) {
		return undefined;
	}

	return bytes.length <= maxBytes ? bytes : lightEnough(encode, maxBytes, from + 1);
}

/**
 * Write what a canvas shows as a JPEG, which every browser can.
 *
 * @param canvas - The canvas.
 * @param quality - Between 0 and 1.
 * @returns The file's bytes, or nothing when the browser could not write it.
 */
async function jpegOf(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array | undefined> {
	const blob = await new Promise<Blob | null>(function write(resolve) {
		canvas.toBlob(resolve, "image/jpeg", quality);
	});

	return blob ? new Uint8Array(await blob.arrayBuffer()) : undefined;
}

/**
 * Turn a file a person picked into the picture their account wears: its middle square, small, and light enough to send.
 *
 * @param file - What was picked.
 * @returns The picture in base64, or nothing when the file is not a picture the browser can read.
 */
export async function shrinkPicture(file: Blob): Promise<string | undefined> {
	let bitmap: ImageBitmap;

	try {
		bitmap = await createImageBitmap(file);
	} catch {
		return undefined;
	}

	const canvas = document.createElement("canvas");
	const context = canvas.getContext("2d");
	const { x, y, side } = squareOf(bitmap.width, bitmap.height);

	if (!context || side === 0) {
		bitmap.close();

		return undefined;
	}

	canvas.width = avatarSide;
	canvas.height = avatarSide;
	// A JPEG has no see-through parts: what was see-through becomes white, not black.
	context.fillStyle = "#ffffff";
	context.fillRect(0, 0, avatarSide, avatarSide);
	context.drawImage(bitmap, x, y, side, side, 0, 0, avatarSide, avatarSide);
	bitmap.close();

	const bytes = await lightEnough(function encode(quality) {
		return jpegOf(canvas, quality);
	}, limits.avatarMaxBytes);

	return bytes ? toBase64(bytes) : undefined;
}
