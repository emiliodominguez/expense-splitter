import { z } from "zod";

// Bounds on what a request may carry, above what the domain accepts: the domain decides what is valid.
const endpointInput = z.string().max(4000);
const keyInput = z.string().max(200);

const nothing = z.strictObject({});

/**
 * What a device shows when it is notified. The server writes it in the reader's language and seals it for that device;
 * the app's worker reads it and shows it.
 */
export const noticeSchema = z.strictObject({
	title: z.string().min(1),
	body: z.string().min(1),
	/**
	 * Where in the app pressing the notice leads.
	 */
	path: z.string().startsWith("/"),
	/**
	 * Notices with the same tag take each other's place instead of piling up.
	 */
	tag: z.string().min(1),
});

export type NoticeDto = z.infer<typeof noticeSchema>;

/**
 * The notification procedures. A device subscribes with what its browser's push manager hands over, the two keys in
 * base64url, after asking for the server's key.
 */
export const notificationsProcedures = {
	"notifications/key": { access: "account", input: nothing, output: z.strictObject({ publicKey: z.string().min(1) }) },
	"notifications/subscribe": {
		access: "account",
		input: z.strictObject({ endpoint: endpointInput, keys: z.strictObject({ p256dh: keyInput, auth: keyInput }) }),
		output: nothing,
	},
	"notifications/unsubscribe": { access: "account", input: z.strictObject({ endpoint: endpointInput }), output: nothing },
} as const;
