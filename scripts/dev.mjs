import { spawn } from "node:child_process";

import { build, createServer } from "vite";

// Development: the server is rebuilt on every change and restarted by Node's watcher, and Vite serves the web app with
// hot reload on http://localhost:5173, sending /api to the server on port 3000.
const watcher = await build({ configFile: "vite.server.config.ts", build: { watch: {} }, logLevel: "warn" });

/**
 * Wait for the first server bundle, so Node has a file to run.
 *
 * @returns A promise that settles once the bundle is written.
 */
function firstBundle() {
	return new Promise(function waitForEnd(resolve) {
		watcher.on("event", function onEvent(event) {
			if (event.code === "END") {
				resolve(undefined);
			}
		});
	});
}

await firstBundle();

const server = spawn(process.execPath, ["--watch", "--enable-source-maps", "out/server/main.js"], { stdio: "inherit" });
const web = await createServer({ configFile: "vite.web.config.ts" });

await web.listen();
web.printUrls();

/**
 * Stop everything this script started.
 */
async function stop() {
	server.kill();
	await watcher.close();
	await web.close();
	process.exit(0);
}

process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
