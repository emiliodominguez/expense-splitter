import { absent, found, type Lookup } from "#core/shared/domain/lookup";

/**
 * A row as SQLite returns it: values by column name.
 */
export type Row = Readonly<Record<string, unknown>>;

/**
 * Read a text column. A row without it, or with another type in it, means the query and the schema disagree: a bug.
 *
 * @param row - Row read from the database.
 * @param column - Column name.
 * @returns The text.
 */
export function text(row: Row, column: string): string {
	const value = row[column];

	if (typeof value !== "string") {
		throw new TypeError(`Column ${column} is not text.`);
	}

	return value;
}

/**
 * Read a whole-number column, as SQLite hands it over when the statement reads big integers.
 *
 * @param row - Row read from the database.
 * @param column - Column name.
 * @returns The number.
 */
export function integer(row: Row, column: string): bigint {
	const value = row[column];

	if (typeof value !== "bigint") {
		throw new TypeError(`Column ${column} is not a whole number.`);
	}

	return value;
}

/**
 * Read a column of bytes.
 *
 * @param row - Row read from the database.
 * @param column - Column name.
 * @returns The bytes.
 */
export function bytes(row: Row, column: string): Uint8Array {
	const value = row[column];

	if (!(value instanceof Uint8Array)) {
		throw new TypeError(`Column ${column} is not bytes.`);
	}

	return value;
}

/**
 * Read a text column that may hold nothing.
 *
 * @param row - Row read from the database.
 * @param column - Column name.
 * @returns The text, or that the column is empty.
 */
export function optionalText(row: Row, column: string): Lookup<string> {
	return row[column] === null ? absent : found(text(row, column));
}

/**
 * Read a column holding a moment in time, stored as ISO 8601 text.
 *
 * @param row - Row read from the database.
 * @param column - Column name.
 * @returns The moment.
 */
export function instant(row: Row, column: string): Date {
	const value = new Date(text(row, column));

	if (Number.isNaN(value.getTime())) {
		throw new TypeError(`Column ${column} is not a moment in time.`);
	}

	return value;
}

/**
 * Whether an error is SQLite refusing a write because a unique value already exists.
 *
 * @param error - What a statement threw.
 * @returns True for a uniqueness refusal.
 */
export function isUniqueViolation(error: unknown): boolean {
	// SQLITE_CONSTRAINT_UNIQUE and SQLITE_CONSTRAINT_PRIMARYKEY, the extended codes of the two uniqueness refusals.
	return error instanceof Error && "errcode" in error && (error.errcode === 2067 || error.errcode === 1555);
}
