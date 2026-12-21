import { z } from "zod";

import { limits } from "./limits";
import { localeSchema } from "./system";

// Bounds on what a request may carry, well above what the domain accepts: the domain decides what is valid and says why;
// these only keep a request from being arbitrarily large.
const emailInput = z.string().max(400);
const nameInput = z.string().max(400);
const passwordInput = z.string().max(2000);
// Base64 writes three bytes as four characters.
const avatarInputMaxLength = Math.ceil(limits.avatarMaxBytes / 3) * 4;

/**
 * A person's account, as the interface shows it.
 */
export const accountSchema = z.strictObject({
	id: z.string().min(1),
	email: z.string().min(1),
	name: z.string().min(1),
	locale: localeSchema,
	/**
	 * Where the person wants to be paid, when they have said.
	 */
	paymentAlias: z.string().min(1).nullable(),
	/**
	 * The key of the picture the person wears, when they chose one. The picture is fetched under the avatar prefix.
	 */
	avatar: z.string().min(1).nullable(),
});

export type AccountDto = z.infer<typeof accountSchema>;

/**
 * Whether the device asking is signed in, and to which account.
 */
export const sessionStateSchema = z.discriminatedUnion("kind", [
	z.strictObject({ kind: z.literal("signed-in"), account: accountSchema }),
	z.strictObject({ kind: z.literal("signed-out") }),
]);

export type SessionState = z.infer<typeof sessionStateSchema>;

const nothing = z.strictObject({});

/**
 * The account procedures: what each takes, what it answers, and whether it needs a signed-in device.
 */
export const accountsProcedures = {
	"accounts/session": { access: "public", input: nothing, output: sessionStateSchema },
	"accounts/sign-up": {
		access: "public",
		input: z.strictObject({ email: emailInput, name: nameInput, password: passwordInput, locale: localeSchema }),
		output: accountSchema,
	},
	"accounts/sign-in": { access: "public", input: z.strictObject({ email: emailInput, password: passwordInput }), output: accountSchema },
	"accounts/sign-out": { access: "account", input: nothing, output: nothing },
	"accounts/update-profile": {
		access: "account",
		input: z.strictObject({ name: nameInput, locale: localeSchema, paymentAlias: nameInput.nullable() }),
		output: accountSchema,
	},
	/**
	 * Wear a picture: a WebP, JPEG or PNG in base64, no heavier than a picture may be.
	 */
	"accounts/set-avatar": { access: "account", input: z.strictObject({ image: z.string().max(avatarInputMaxLength) }), output: accountSchema },
	"accounts/remove-avatar": { access: "account", input: nothing, output: accountSchema },
	"accounts/change-password": {
		access: "account",
		input: z.strictObject({ currentPassword: passwordInput, newPassword: passwordInput }),
		output: nothing,
	},
	"accounts/request-reset": { access: "public", input: z.strictObject({ email: emailInput }), output: nothing },
	"accounts/reset-password": {
		access: "public",
		input: z.strictObject({ token: z.string().max(200), newPassword: passwordInput }),
		output: accountSchema,
	},
	"accounts/delete": { access: "account", input: z.strictObject({ password: passwordInput }), output: nothing },
} as const;
