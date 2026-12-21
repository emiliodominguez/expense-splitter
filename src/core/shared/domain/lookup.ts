/**
 * What looking something up found: the thing, or that there is none. "None" is an answer of its own, never a missing value
 * a caller could forget to check.
 */
export type Lookup<Value> = { readonly found: true; readonly value: Value } | { readonly found: false };

/**
 * The answer of a lookup that found something.
 *
 * @param value - What was found.
 * @returns The lookup.
 */
export function found<Value>(value: Value): { readonly found: true; readonly value: Value } {
	return { found: true, value };
}

/**
 * The answer of a lookup that found nothing.
 */
export const absent = { found: false } as const;
