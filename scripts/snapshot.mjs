import { createClient } from "@libsql/client";

/**
 * Writes a consistent copy of the live SQLite database with `VACUUM INTO`, safe while the app is serving.
 * Runs inside the app container (plain JS, so the production image needs no TypeScript runner).
 *
 * Usage: node scripts/snapshot.mjs <target-file>
 */
async function main() {
    const target = process.argv[2];
    const url = process.env.DATABASE_URL;

    if (!target) throw new Error("Usage: node scripts/snapshot.mjs <target-file>");
    if (!url?.startsWith("file:")) throw new Error("DATABASE_URL must point at a local SQLite file (file:…).");

    const client = createClient({ url });

    try {
        await client.execute({ sql: "VACUUM INTO ?", args: [target] });
    } finally {
        client.close();
    }
}

main().catch(function fail(error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
});
