import { createLog } from "#platform/log";
import { openDatabase, writeSnapshot } from "#platform/sqlite/database";

import { readEnvironment } from "./environment";

// Usage: node out/server/snapshot.js <target file>
// Writes a consistent copy of the live database while the server keeps running; the backup script encrypts it.
const log = createLog();
const target = process.argv[2];

if (!target) {
	log.error("snapshot.missing-target");
	process.exit(2);
}

const database = openDatabase(readEnvironment(process.env).database);

writeSnapshot(database, target);
database.close();
log.info("snapshot.written");
