import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { defineConfig } from "vite";

const output = resolve(import.meta.dirname, "out/web");

/**
 * What tells this build of the web app from any other: a hash of its page and of the files beside it. The page names
 * every built script and stylesheet by a hash of its contents, so this changes exactly when the app does.
 *
 * @returns The version; throws when the web app has not been built yet, since the worker is built after it.
 */
function shellVersion(): string {
	const hash = createHash("sha256");

	for (const entry of readdirSync(output, { withFileTypes: true }).toSorted(function byName(left, right) {
		return left.name.localeCompare(right.name);
	})) {
		// The worker's own file is the one being written.
		if (entry.isFile() && entry.name !== "sw.js") {
			hash.update(entry.name).update(readFileSync(resolve(output, entry.name)));
		}
	}

	return hash.digest("hex").slice(0, 16);
}

/**
 * Build of the service worker: one self-contained file at the root of the built web app, so it controls every address.
 * It runs after the web app's build and into the same folder.
 */
export default defineConfig({
	publicDir: false,
	define: { SHELL_VERSION: JSON.stringify(shellVersion()) },
	build: {
		outDir: output,
		emptyOutDir: false,
		sourcemap: false,
		lib: {
			entry: resolve(import.meta.dirname, "src/web/worker/worker.ts"),
			formats: ["es"],
			fileName() {
				return "sw.js";
			},
		},
	},
});
