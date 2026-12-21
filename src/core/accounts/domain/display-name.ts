import { toLine } from "#core/shared/domain/line";
import { type Opaque, opaqueText } from "#core/shared/domain/opaque";
import { fail, type Result, succeed } from "#core/shared/domain/result";

/**
 * The name a person shows to the people they share expenses with: never blank, never longer than a line.
 */
export type DisplayName = Opaque<string, "DisplayName">;

export const displayNameMaxLength = 60;

/**
 * Check that text can be a display name, with the space around it and runs of space inside it removed.
 *
 * @param text - What a person typed.
 * @returns The name, or the failure when it is blank or too long.
 */
export function toDisplayName(text: string): Result<DisplayName, { readonly kind: "invalid-name" }> {
	const line = toLine(text, displayNameMaxLength);

	return line.found ? succeed(opaqueText<DisplayName>(line.value)) : fail({ kind: "invalid-name" });
}
