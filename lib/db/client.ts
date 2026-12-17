import { mkdirSync } from "node:fs";
import path from "node:path";
import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema";

/**
 * Drizzle database bound to the app schema.
 */
export type Database = LibSQLDatabase<typeof schema>;

/**
 * Default location of the local SQLite file (git-ignored).
 */
const DEFAULT_DATABASE_URL = "file:.data/expense-splitter.db";

/**
 * Survives Next.js dev-server HMR so we never open a second connection to the same file.
 */
const globalForDb = globalThis as unknown as { __expenseSplitterDb?: { client: Client; db: Database } };

/**
 * Scratch database for Vercel previews without `DATABASE_URL`: `/tmp` is the only writable
 * path there, and it is per-instance and wiped on cold starts.
 */
const EPHEMERAL_DATABASE_URL = "file:/tmp/expense-splitter.db";

/**
 * Resolves the database URL. `DATABASE_URL` may point at a local file (`file:…`) or a
 * remote libSQL/Turso database (`libsql://…`, with `DATABASE_AUTH_TOKEN`).
 * On Vercel, production requires it; previews fall back to a throwaway `/tmp` file.
 * @returns The libSQL connection URL.
 * @throws {Error} When running in Vercel production without `DATABASE_URL`.
 */
export function resolveDatabaseUrl(): string {
    if (process.env.DATABASE_URL) return process.env.DATABASE_URL;

    if (process.env.VERCEL_ENV === "production") {
        throw new Error("DATABASE_URL is required in production: point it at Turso (libsql://…).");
    }

    if (process.env.VERCEL) return EPHEMERAL_DATABASE_URL;

    return DEFAULT_DATABASE_URL;
}

/**
 * Makes sure the parent directory of a `file:` database exists; libSQL will not create it.
 * @param url - libSQL connection URL.
 */
function ensureLocalDirectory(url: string): void {
    if (!url.startsWith("file:")) return;

    const filePath = url.slice("file:".length);

    mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
}

/**
 * Opens the libSQL client and drizzle instance.
 * @returns Client and database handles.
 */
function connect(): { client: Client; db: Database } {
    const url = resolveDatabaseUrl();

    ensureLocalDirectory(url);

    const client = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN });

    return { client, db: drizzle({ client, schema }) };
}

/**
 * Returns the process-wide database handles, connecting lazily on first use.
 * @returns Client and database handles.
 */
export function getConnection(): { client: Client; db: Database } {
    globalForDb.__expenseSplitterDb ??= connect();

    return globalForDb.__expenseSplitterDb;
}

/**
 * Returns the drizzle database.
 * @returns The shared drizzle instance.
 */
export function getDb(): Database {
    return getConnection().db;
}
