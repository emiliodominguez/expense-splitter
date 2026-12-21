import { resolve } from "node:path";

import { defineConfig } from "vite";

/**
 * Build of the server: self-contained Node bundles (the server and the backup snapshot) with every dependency inlined, so a
 * container only needs Node and the output directory.
 */
export default defineConfig({
	build: {
		ssr: true,
		target: "node26",
		outDir: resolve(import.meta.dirname, "out/server"),
		emptyOutDir: true,
		minify: false,
		sourcemap: true,
		rolldownOptions: {
			input: {
				main: resolve(import.meta.dirname, "src/server/main.ts"),
				snapshot: resolve(import.meta.dirname, "src/server/snapshot-main.ts"),
			},
			output: { format: "es", entryFileNames: "[name].js" },
		},
	},
	ssr: { noExternal: true, target: "node" },
});
