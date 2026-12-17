/**
 * Runs once per server process before requests are handled: brings the SQLite schema up to date.
 */
export async function register(): Promise<void> {
    if (process.env.NEXT_RUNTIME !== "nodejs") return;

    const { runMigrations } = await import("./lib/db/migrate");

    await runMigrations();
}
