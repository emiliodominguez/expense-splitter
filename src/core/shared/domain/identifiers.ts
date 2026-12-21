import { type Opaque, opaqueText } from "./opaque";

/**
 * Any opaque identifier.
 */
export type Identifier = Opaque<string, string>;

/**
 * Treat text as an identifier of one kind. Only boundaries call it: storage reading its rows, the server reading validated
 * requests, and generators minting new identifiers; everything else receives identifiers already typed.
 *
 * @param value - The identifier's text.
 * @returns The same text, typed as that identifier.
 * @example
 * const id = asIdentifier<AccountId>(text(row, "account_id"));
 */
export function asIdentifier<Id extends Identifier>(value: string): Id {
	return opaqueText<Id>(value);
}

/**
 * Something that mints new identifiers of the kind its caller expects.
 */
export interface IdentifierSource {
	next<Id extends Identifier>(): Id;
}

/**
 * Person who signs in.
 */
export type AccountId = Opaque<string, "AccountId">;

/**
 * One sign-in of an account on one device.
 */
export type SessionId = Opaque<string, "SessionId">;

/**
 * People sharing expenses for one occasion.
 */
export type GroupId = Opaque<string, "GroupId">;

/**
 * One person of a group, whether or not they have an account.
 */
export type MemberId = Opaque<string, "MemberId">;

/**
 * Something one member paid for others.
 */
export type ExpenseId = Opaque<string, "ExpenseId">;

/**
 * Money one member handed another to settle up.
 */
export type PaymentId = Opaque<string, "PaymentId">;

/**
 * One attempt to create something, named by whoever asks so that asking again creates nothing more.
 */
export type OperationId = Opaque<string, "OperationId">;
