// Draws the app's icon at the sizes a phone asks for. The mark is two coins side by side: something shared between
// people. `node scripts/make-icons.mjs` writes the files; with `--check` it only says whether the ones on disk are current.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const folder = new URL("../src/web/public/", import.meta.url);

// The app's violet, its pale tint and its light violet, as in src/web/styles/tokens/_color.scss.
const ink = [0x5b, 0x52, 0xe6];
const paper = [0xec, 0xea, 0xfd];
const muted = [0xb3, 0xae, 0xff];

// The mark in units of the icon's side. It stays inside the middle four fifths, so a phone may crop the corners.
const radius = 0.2;
const front = { x: 0.4, y: 0.5 };
const back = { x: 0.6, y: 0.5 };

// Each pixel is the average of this many samples a side, which smooths the edges of the circles.
const samples = 4;

const sizes = [
	{ file: "icon-192.png", size: 192 },
	{ file: "icon-512.png", size: 512 },
	{ file: "apple-touch-icon.png", size: 180 },
];

/**
 * The color of the icon at a point.
 *
 * @param x - Across, from 0 to 1.
 * @param y - Down, from 0 to 1.
 * @returns Red, green and blue.
 */
function colorAt(x, y) {
	if (Math.hypot(x - front.x, y - front.y) <= radius) {
		return paper;
	}

	return Math.hypot(x - back.x, y - back.y) <= radius ? muted : ink;
}

const crcTable = Array.from({ length: 256 }, function entry(_, index) {
	let value = index;

	for (let bit = 0; bit < 8; bit += 1) {
		value = value & 1 ? 0xed_b8_83_20 ^ (value >>> 1) : value >>> 1;
	}

	return value >>> 0;
});

/**
 * The checksum a PNG chunk ends with.
 *
 * @param bytes - The chunk's type and data.
 * @returns Its CRC-32.
 */
function crc(bytes) {
	let value = 0xff_ff_ff_ff;

	for (const byte of bytes) {
		value = (crcTable[(value ^ byte) & 0xff] ?? 0) ^ (value >>> 8);
	}

	return (value ^ 0xff_ff_ff_ff) >>> 0;
}

/**
 * One chunk of a PNG file.
 *
 * @param type - Its four-letter type.
 * @param data - Its data.
 * @returns Length, type, data and checksum.
 */
function chunk(type, data) {
	const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
	const length = Buffer.alloc(4);
	const checksum = Buffer.alloc(4);

	length.writeUInt32BE(data.length);
	checksum.writeUInt32BE(crc(body));

	return Buffer.concat([length, body, checksum]);
}

/**
 * Draw the icon as a PNG.
 *
 * @param size - Its side, in pixels.
 * @returns The file's bytes.
 */
function renderPng(size) {
	// Each row starts with a byte naming its filter (none), then three bytes a pixel.
	const rows = Buffer.alloc(size * (1 + size * 3));

	for (let row = 0; row < size; row += 1) {
		for (let column = 0; column < size; column += 1) {
			const sum = [0, 0, 0];

			for (let sample = 0; sample < samples * samples; sample += 1) {
				const color = colorAt(
					(column + ((sample % samples) + 0.5) / samples) / size,
					(row + (Math.floor(sample / samples) + 0.5) / samples) / size,
				);

				for (const [channel, value] of color.entries()) {
					sum[channel] = (sum[channel] ?? 0) + value;
				}
			}

			for (const [channel, value] of sum.entries()) {
				rows[row * (1 + size * 3) + 1 + column * 3 + channel] = Math.round(value / (samples * samples));
			}
		}
	}

	const header = Buffer.alloc(13);

	header.writeUInt32BE(size, 0);
	header.writeUInt32BE(size, 4);
	// Eight bits a channel, true color, no interlacing.
	header.set([8, 2, 0, 0, 0], 8);

	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(rows, { level: 9 })),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

/**
 * A color as CSS writes it.
 *
 * @param color - Red, green and blue.
 * @returns Such as `#1c1a17`.
 */
function hex(color) {
	return `#${color
		.map(function pair(value) {
			return value.toString(16).padStart(2, "0");
		})
		.join("")}`;
}

/**
 * Draw the icon as an SVG, for where a browser takes one at any size.
 *
 * @returns The file's bytes.
 */
function renderSvg() {
	const side = 512;

	return Buffer.from(
		[
			`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}">`,
			`<rect width="${side}" height="${side}" fill="${hex(ink)}"/>`,
			`<circle cx="${back.x * side}" cy="${back.y * side}" r="${radius * side}" fill="${hex(muted)}"/>`,
			`<circle cx="${front.x * side}" cy="${front.y * side}" r="${radius * side}" fill="${hex(paper)}"/>`,
			"</svg>\n",
		].join(""),
	);
}

const files = [
	{ file: "icon.svg", bytes: renderSvg() },
	...sizes.map(function draw(entry) {
		return { file: entry.file, bytes: renderPng(entry.size) };
	}),
];

if (process.argv.includes("--check")) {
	const stale = files.filter(function isStale(entry) {
		const path = new URL(entry.file, folder);

		return !existsSync(path) || !readFileSync(path).equals(entry.bytes);
	});

	if (stale.length > 0) {
		throw new Error(
			`Run "pnpm icons": these icons are not what scripts/make-icons.mjs draws: ${stale
				.map(function nameOf(entry) {
					return entry.file;
				})
				.join(", ")}`,
		);
	}
} else {
	for (const entry of files) {
		writeFileSync(new URL(entry.file, folder), entry.bytes);
	}
}
