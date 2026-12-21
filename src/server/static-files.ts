import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";

const contentTypes: Readonly<Record<string, string>> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".webmanifest": "application/manifest+json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".ico": "image/x-icon",
	".webp": "image/webp",
	".woff2": "font/woff2",
	".txt": "text/plain; charset=utf-8",
};

// What the file system answers when a path simply has no readable file behind it. Anything else is a real fault.
const absentCodes = new Set(["ENOENT", "EISDIR", "ENOTDIR", "ENAMETOOLONG"]);

/**
 * What a path of the web app leads to: a file ready to send, or nothing.
 */
export type StaticLookup =
	| {
			readonly kind: "file";
			readonly body: Buffer;
			readonly contentType: string;
			/**
			 * How long a browser may keep it.
			 */
			readonly cacheControl: string;
	  }
	| { readonly kind: "missing" };

/**
 * Read one file, telling "there is no such file" apart from a fault such as a permission error, which is thrown.
 *
 * @param path - Absolute path inside the web folder.
 * @param cacheControl - How long a browser may keep the file.
 * @returns The file, or that it is missing.
 */
async function read(path: string, cacheControl: string): Promise<StaticLookup> {
	try {
		return { kind: "file", body: await readFile(path), contentType: contentTypes[extname(path)] ?? "application/octet-stream", cacheControl };
	} catch (error) {
		if (error instanceof Error && "code" in error && typeof error.code === "string" && absentCodes.has(error.code)) {
			return { kind: "missing" };
		}

		throw error;
	}
}

/**
 * Find the file of the built web app a request path leads to. A path with no file behind it gets the app's page, because
 * the app routes in the browser; a missing asset gets nothing, so a stale reference fails instead of receiving HTML.
 * Paths never leave the root.
 *
 * @param root - Folder holding the built web app.
 * @param pathname - Decoded path of the request, starting with `/`.
 * @returns The file, or that there is nothing to send.
 */
export async function findStaticFile(root: string, pathname: string): Promise<StaticLookup> {
	const base = resolve(root);
	const target = resolve(base, `.${pathname}`);

	if (target !== base && !target.startsWith(base + sep)) {
		return { kind: "missing" };
	}

	const asset = pathname.startsWith("/assets/");

	if (extname(target) !== "") {
		// Built assets carry a content hash in their name, so they never change under the same address.
		const file = await read(target, asset ? "public, max-age=31536000, immutable" : "no-cache");

		if (file.kind === "file" || asset) {
			return file;
		}
	} else if (asset) {
		return { kind: "missing" };
	}

	return read(resolve(base, "index.html"), "no-cache");
}
