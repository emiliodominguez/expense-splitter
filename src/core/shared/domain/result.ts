/**
 * Outcome of an operation whose expected failures are part of its signature. Each operation declares its own failure union,
 * listing only what it can produce, so callers handle every case and nothing else. Bugs and broken invariants still throw.
 */
export type Result<Value, Failure> = { readonly ok: true; readonly value: Value } | { readonly ok: false; readonly error: Failure };

/**
 * A successful outcome.
 *
 * @param value - What the operation produced.
 * @returns The result.
 */
export function succeed<Value>(value: Value): { readonly ok: true; readonly value: Value } {
	return { ok: true, value };
}

/**
 * A failed outcome.
 *
 * @param error - Which expected failure happened, with only the data that case needs.
 * @returns The result.
 */
export function fail<const Failure>(error: Failure): { readonly ok: false; readonly error: Failure } {
	return { ok: false, error };
}

/**
 * Close a `switch` over a union: once every case is handled the value is `never`, so adding a case breaks the build here
 * until it is handled. Reaching it at run time means a value escaped its type, which is a bug.
 *
 * @param value - The value no case matched.
 * @returns Never; it always throws.
 */
export function assertNever(value: never): never {
	throw new Error(`Unhandled case: ${JSON.stringify(value)}`);
}
