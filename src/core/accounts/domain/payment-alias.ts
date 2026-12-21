import { toLine } from "#core/shared/domain/line";
import { type Opaque, opaqueText } from "#core/shared/domain/opaque";
import { fail, type Result, succeed } from "#core/shared/domain/result";

/**
 * Where a person wants to be paid: a bank alias, a CVU, a key, a handle. It is shown as they wrote it to the people they
 * share a group with, who copy it into their own bank; the app never moves money, so it does not check what it names.
 */
export type PaymentAlias = Opaque<string, "PaymentAlias">;

export const paymentAliasMaxLength = 60;

/**
 * Check that text can be a payment alias, with the space around it and runs of space inside it removed.
 *
 * @param text - What a person typed.
 * @returns The alias, or the failure when it is blank or too long.
 */
export function toPaymentAlias(text: string): Result<PaymentAlias, { readonly kind: "invalid-payment-alias" }> {
	const line = toLine(text, paymentAliasMaxLength);

	return line.found ? succeed(opaqueText<PaymentAlias>(line.value)) : fail({ kind: "invalid-payment-alias" });
}
