import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

/**
 * Brand mark as SVG. `padding` shrinks the glyph for maskable icons (safe zone = 80 %).
 * @param {object} options - Render options.
 * @param {boolean} options.rounded - Rounded tile (regular icons) vs full bleed (maskable / apple).
 * @param {number} options.scale - Glyph scale relative to the tile.
 * @returns {string} SVG markup.
 */
function markSvg({ rounded, scale }) {
    const radius = rounded ? 116 : 0;
    const r = 109 * scale;

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${radius}" fill="#ff6a1a"/>
  <circle cx="256" cy="256" r="${r}" fill="#ffffff"/>
  <path d="M256 ${256 - r}a${r} ${r} 0 0 1 0 ${2 * r}Z" fill="#d8f25b"/>
  <path d="M256 ${256 - r - 13 * scale}V${256 + r + 13 * scale}" stroke="#ff6a1a" stroke-width="${26 * scale}" stroke-linecap="round"/>
</svg>`;
}

/**
 * Renders an SVG string to a PNG file.
 * @param {string} svg - SVG markup.
 * @param {number} size - Output size in pixels.
 * @param {string} file - Output path.
 * @returns {Promise<void>} Resolves when written.
 */
async function render(svg, size, file) {
    await mkdir(path.dirname(file), { recursive: true });
    await sharp(Buffer.from(svg)).resize(size, size).png({ compressionLevel: 9 }).toFile(file);
    console.log(`✓ ${file}`);
}

/**
 * Generates every PWA / favicon asset from the single mark definition.
 * @returns {Promise<void>} Resolves when done.
 */
async function main() {
    const regular = markSvg({ rounded: true, scale: 1 });
    const bleed = markSvg({ rounded: false, scale: 1 });
    const maskable = markSvg({ rounded: false, scale: 0.72 });

    await writeFile("app/icon.svg", regular);
    await render(regular, 192, "public/icons/icon-192.png");
    await render(regular, 512, "public/icons/icon-512.png");
    await render(maskable, 512, "public/icons/maskable-512.png");
    await render(bleed, 180, "app/apple-icon.png");
}

main().catch(function fail(error) {
    console.error(error);
    process.exit(1);
});
