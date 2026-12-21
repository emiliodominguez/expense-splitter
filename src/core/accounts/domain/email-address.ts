import { type Opaque, opaqueText } from "#core/shared/domain/opaque";
import { fail, type Result, succeed } from "#core/shared/domain/result";

/**
 * An email address in the one form the app stores and compares: trimmed and lower case. Two spellings of the same
 * address are the same value, so an account is found however its owner types it.
 */
export type EmailAddress = Opaque<string, "EmailAddress">;

const maxLength = 254;
// One "@" with text on both sides and a dot in the domain. Whether the address exists is for a delivered message to prove.
const shape = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

/**
 * Check that text can be an email address and put it in its stored form.
 *
 * @param text - What a person typed.
 * @returns The address, or the failure when the text is not one.
 */
export function toEmailAddress(text: string): Result<EmailAddress, { readonly kind: "invalid-email" }> {
	const normalized = text.trim().toLowerCase();

	return normalized.length <= maxLength && shape.test(normalized) ? succeed(opaqueText<EmailAddress>(normalized)) : fail({ kind: "invalid-email" });
}
