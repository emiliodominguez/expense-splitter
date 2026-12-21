import { z } from "zod";

import { accountSchema } from "./accounts";

// Bounds on what a request may carry, above what the domain accepts: the domain decides what is valid. Bytes travel in
// base64url.
const bytesInput = z.string().max(4000);
const nameInput = z.string().max(400);
const passwordInput = z.string().max(2000);

const nothing = z.strictObject({});

/**
 * A passkey, as its owner sees it in the list of theirs.
 */
export const passkeySchema = z.strictObject({
	id: z.string().min(1),
	name: z.string().min(1),
	createdAt: z.iso.datetime(),
	/**
	 * When it last signed its owner in, if it ever did.
	 */
	lastUsedAt: z.iso.datetime().nullable(),
});

export type PasskeyDto = z.infer<typeof passkeySchema>;

const passkeyListSchema = z.strictObject({ passkeys: z.array(passkeySchema) });

/**
 * The passkey procedures. A ceremony is started here, run by the browser, and its outcome handed back: the challenge is
 * what ties the two calls together, and it works once.
 */
export const passkeysProcedures = {
	"passkeys/list": { access: "account", input: nothing, output: passkeyListSchema },
	/**
	 * Start adding a passkey, with the account's password. The answer is what the browser needs to make one.
	 */
	"passkeys/begin-add": {
		access: "account",
		input: z.strictObject({ password: passwordInput }),
		output: z.strictObject({
			challenge: z.string().min(1),
			site: z.string().min(1),
			user: z.strictObject({ id: z.string().min(1), name: z.string().min(1), displayName: z.string().min(1) }),
			/**
			 * The numbers of the key algorithms taken, the preferred one first.
			 */
			algorithms: z.array(z.number().int()),
			/**
			 * The passkeys the account already holds.
			 */
			held: z.array(z.string().min(1)),
		}),
	},
	"passkeys/add": {
		access: "account",
		input: z.strictObject({
			name: nameInput,
			clientData: bytesInput,
			authenticatorData: bytesInput,
			publicKey: bytesInput,
			algorithm: z.number().int(),
		}),
		output: passkeyListSchema,
	},
	"passkeys/remove": { access: "account", input: z.strictObject({ id: bytesInput }), output: passkeyListSchema },
	"passkeys/begin-sign-in": {
		access: "public",
		input: nothing,
		output: z.strictObject({ challenge: z.string().min(1), site: z.string().min(1) }),
	},
	"passkeys/sign-in": {
		access: "public",
		input: z.strictObject({ id: bytesInput, clientData: bytesInput, authenticatorData: bytesInput, signature: bytesInput }),
		output: accountSchema,
	},
} as const;
