// Base64url as browsers write bytes: no padding.
const base64url = /^[\w-]*$/u;

/**
 * Read bytes a browser wrote in base64url.
 *
 * @param text - The bytes as sent.
 * @returns The bytes; none when the text is not base64url, which nothing that is checked afterwards accepts.
 */
export function bytesOf(text: string): Uint8Array {
	return base64url.test(text) ? Buffer.from(text, "base64url") : new Uint8Array();
}
