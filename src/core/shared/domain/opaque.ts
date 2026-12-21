/**
 * A value the type system keeps apart from others of the same underlying type: a group's identifier is a string, but not
 * every string is a group's identifier, and a member's never stands for an expense's. The brand exists only for the
 * compiler; at run time the value is the plain value.
 */
export type Opaque<Type, Name extends string> = Type & { readonly __opaque: Name };

/**
 * Give text its opaque type. This is the one place text is cast: only the checking constructor of a type calls it, and
 * the storage that reads back what that constructor once accepted.
 *
 * @param value - Text that was checked, now or when it was stored.
 * @returns The same text, typed.
 */
export function opaqueText<Type extends Opaque<string, string>>(value: string): Type {
	return value as Type;
}

/**
 * Give an integer its opaque type, under the same rule as `opaqueText`.
 *
 * @param value - An integer that was checked, now or when it was stored.
 * @returns The same integer, typed.
 */
export function opaqueInteger<Type extends Opaque<bigint, string>>(value: bigint): Type {
	return value as Type;
}

/**
 * Give a record its opaque type, under the same rule as `opaqueText`.
 *
 * @param value - A record that was checked, now or when it was stored.
 * @returns The same record, typed.
 */
export function opaqueRecord<Type extends Opaque<object, string>>(value: object): Type {
	return value as Type;
}
