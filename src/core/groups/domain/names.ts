import { toLine } from "#core/shared/domain/line";
import { type Opaque, opaqueText } from "#core/shared/domain/opaque";
import { fail, type Result, succeed } from "#core/shared/domain/result";

/**
 * What a group is called: "Bariloche 2027", "Flat", "Mum's birthday".
 */
export type GroupName = Opaque<string, "GroupName">;

/**
 * What a member is called inside a group. A member needs no account, so this is not an account's name.
 */
export type MemberName = Opaque<string, "MemberName">;

/**
 * What an expense was for.
 */
export type Description = Opaque<string, "Description">;

/**
 * Whatever else someone wants remembered about an expense. It may run over several lines.
 */
export type Note = Opaque<string, "Note">;

export const groupNameMaxLength = 60;
export const noteMaxLength = 500;
export const memberNameMaxLength = 60;
export const descriptionMaxLength = 120;

/**
 * Check that text can name a group.
 *
 * @param text - What a person typed.
 * @returns The name, or the failure when it is blank or too long.
 */
export function toGroupName(text: string): Result<GroupName, { readonly kind: "invalid-group-name" }> {
	const line = toLine(text, groupNameMaxLength);

	return line.found ? succeed(opaqueText<GroupName>(line.value)) : fail({ kind: "invalid-group-name" });
}

/**
 * Check that text can name a member.
 *
 * @param text - What a person typed.
 * @returns The name, or the failure when it is blank or too long.
 */
export function toMemberName(text: string): Result<MemberName, { readonly kind: "invalid-member-name" }> {
	const line = toLine(text, memberNameMaxLength);

	return line.found ? succeed(opaqueText<MemberName>(line.value)) : fail({ kind: "invalid-member-name" });
}

/**
 * Check that text can describe an expense.
 *
 * @param text - What a person typed.
 * @returns The description, or the failure when it is blank or too long.
 */
export function toDescription(text: string): Result<Description, { readonly kind: "invalid-description" }> {
	const line = toLine(text, descriptionMaxLength);

	return line.found ? succeed(opaqueText<Description>(line.value)) : fail({ kind: "invalid-description" });
}

/**
 * Check that text can be the note of an expense. Its line breaks stay; the space around it goes.
 *
 * @param text - What a person typed.
 * @returns The note, or the failure when it is blank or too long.
 */
export function toNote(text: string): Result<Note, { readonly kind: "invalid-note" }> {
	const trimmed = text.trim();
	const length = [...new Intl.Segmenter().segment(trimmed)].length;

	return length >= 1 && length <= noteMaxLength ? succeed(opaqueText<Note>(trimmed)) : fail({ kind: "invalid-note" });
}
