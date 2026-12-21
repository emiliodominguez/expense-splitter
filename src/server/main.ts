import { assertNever } from "#core/shared/domain/result";
import { createLog } from "#platform/log";

import manifest from "../../package.json" with { type: "json" };
import { startApp } from "./app";
import { readEnvironment } from "./environment";

const log = createLog();
const started = await startApp(readEnvironment(process.env), manifest.version, log);

if (!started.ok) {
	switch (started.error.kind) {
		case "database-ahead": {
			// A newer version of the app wrote to this database. Running older code on it could corrupt it, so stop here.
			log.error("database.ahead", { unknown: started.error.unknown.join(",") });
			break;
		}

		case "port-unavailable": {
			log.error("server.port-unavailable", { port: started.error.port });
			break;
		}

		default: {
			assertNever(started.error);
		}
	}

	process.exit(1);
}

const app = started.value;

/**
 * Stop the app when the process is asked to end.
 *
 * @param signal - The signal that asked.
 */
function shutDown(signal: string): void {
	log.info("server.stopping", { signal });

	void app.stop().then(function exit() {
		process.exit(0);
	});
}

process.on("SIGTERM", shutDown);
process.on("SIGINT", shutDown);
