import { resolve } from "node:path";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * Build of the web app: a static page the server serves, with hashed assets under assets/. The server adds the Content
 * Security Policy, so the page carries no inline script or style. In development, API calls go to the local server.
 */
export default defineConfig({
	root: resolve(import.meta.dirname, "src/web"),
	plugins: [react()],
	css: {
		modules: { generateScopedName: "[local]-[hash:base64:5]" },
	},
	server: {
		port: 5173,
		proxy: { "/api": "http://127.0.0.1:3000" },
	},
	build: {
		outDir: resolve(import.meta.dirname, "out/web"),
		emptyOutDir: true,
		assetsInlineLimit: 0,
		sourcemap: false,
		modulePreload: { polyfill: false },
	},
});
