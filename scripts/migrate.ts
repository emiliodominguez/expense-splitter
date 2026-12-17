import { runMigrations } from "../lib/db/migrate";

/**
 * CLI entry: applies pending migrations to `DATABASE_URL`.
 */
async function main(): Promise<void> {
    await runMigrations();
    console.log("✓ Database is up to date");
}

main().catch(function fail(error: unknown) {
    console.error(error);
    process.exit(1);
});
