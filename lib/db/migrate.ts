import path from "node:path";
import { migrate } from "drizzle-orm/libsql/migrator";
import { getConnection, resolveDatabaseUrl } from "./client";

/**
 * Memoised migration run so concurrent callers share one attempt per process.
 */
let pending: Promise<void> | null = null;

/**
 * Applies connection pragmas (local files only) and pending migrations from `./drizzle`.
 * Idempotent and safe to call from `instrumentation.ts`, scripts and tests.
 *
 * @returns Resolves once the schema is current.
 */
export function runMigrations(): Promise<void> {
    pending ??= applyMigrations().catch(function resetOnFailure(error: unknown) {
        pending = null;
        throw error;
    });

    return pending;
}

/**
 * Performs the actual migration work.
 * @returns Resolves once done.
 */
async function applyMigrations(): Promise<void> {
    const { client, db } = getConnection();

    if (resolveDatabaseUrl().startsWith("file:")) {
        // WAL is persisted in the file; it lets readers proceed while a write is in flight.
        await client.execute("PRAGMA journal_mode = WAL");
    }

    await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
}
