import { z } from "zod";

/**
 * What the server answers when it is up: `GET /api/health`.
 */
export const healthSchema = z.strictObject({
	status: z.literal("ok"),
	version: z.string().min(1),
});

export type Health = z.infer<typeof healthSchema>;

/**
 * Languages the interface speaks, as they travel between the web app and the server.
 */
export const localeSchema = z.enum(["es-AR", "en", "pt-BR"]);

const noParams = z.strictObject({});

/**
 * The schema of a failure whose message needs no values.
 *
 * @param code - The failure's code.
 * @returns Its schema.
 */
function plain<Code extends string>(code: Code): z.ZodObject<{ code: z.ZodLiteral<Code>; params: typeof noParams }, z.core.$strict> {
	return z.strictObject({ code: z.literal(code), params: noParams });
}

/**
 * Body of every failed API answer: a code the interface translates, plus exactly the values that code's message needs.
 * Each code is also a key of the language catalogs; a policy test fails when one has no message or names a value its
 * message cannot use.
 */
export const failureSchema = z.discriminatedUnion("code", [
	plain("errors.bad-request"),
	plain("errors.not-found"),
	plain("errors.unexpected"),
	plain("errors.forbidden-origin"),
	plain("errors.not-signed-in"),
	z.strictObject({ code: z.literal("errors.too-many-requests"), params: z.strictObject({ seconds: z.number().int().positive() }) }),
	plain("errors.invalid-email"),
	plain("errors.invalid-name"),
	z.strictObject({ code: z.literal("errors.invalid-payment-alias"), params: z.strictObject({ maximum: z.number().int().positive() }) }),
	z.strictObject({ code: z.literal("errors.password-too-short"), params: z.strictObject({ minimum: z.number().int().positive() }) }),
	z.strictObject({ code: z.literal("errors.password-too-long"), params: z.strictObject({ maximum: z.number().int().positive() }) }),
	z.strictObject({ code: z.literal("errors.invalid-avatar"), params: z.strictObject({ kilobytes: z.number().int().positive() }) }),
	plain("errors.email-taken"),
	plain("errors.invalid-credentials"),
	plain("errors.wrong-password"),
	plain("errors.reset-unavailable"),
	plain("errors.invalid-reset"),
	plain("errors.invalid-subscription"),
	plain("errors.invalid-passkey"),
	z.strictObject({ code: z.literal("errors.invalid-passkey-name"), params: z.strictObject({ maximum: z.number().int().positive() }) }),
	z.strictObject({ code: z.literal("errors.too-many-passkeys"), params: z.strictObject({ maximum: z.number().int().positive() }) }),
	plain("errors.passkey-refused"),
	z.strictObject({ code: z.literal("errors.invalid-group-name"), params: z.strictObject({ maximum: z.number().int().positive() }) }),
	z.strictObject({ code: z.literal("errors.invalid-description"), params: z.strictObject({ maximum: z.number().int().positive() }) }),
	z.strictObject({ code: z.literal("errors.invalid-note"), params: z.strictObject({ maximum: z.number().int().positive() }) }),
	plain("errors.invalid-amount"),
	plain("errors.invalid-date"),
	plain("errors.unknown-member"),
	plain("errors.original-in-group-currency"),
	plain("errors.repeat-off-schedule"),
	z.strictObject({ code: z.literal("errors.repeat-too-far-back"), params: z.strictObject({ maximum: z.number().int().positive() }) }),
	plain("errors.same-member"),
	plain("errors.split-empty"),
	z.strictObject({ code: z.literal("errors.too-many-items"), params: z.strictObject({ maximum: z.number().int().positive() }) }),
	plain("errors.split-duplicate-member"),
	plain("errors.split-invalid-value"),
	plain("errors.split-total-mismatch"),
	plain("errors.split-percent-mismatch"),
	z.strictObject({ code: z.literal("errors.group-full"), params: z.strictObject({ maximum: z.number().int().positive() }) }),
	plain("errors.invalid-invite"),
	plain("errors.member-unavailable"),
	plain("errors.member-has-account"),
	plain("errors.member-in-use"),
	plain("errors.last-member"),
]);

export type Failure = z.infer<typeof failureSchema>;

export type FailureCode = Failure["code"];

/**
 * Every failure code, for checks that go through all of them.
 */
export const failureCodes: readonly FailureCode[] = failureSchema.options.map(function codeOf(option) {
	return option.shape.code.value;
});
