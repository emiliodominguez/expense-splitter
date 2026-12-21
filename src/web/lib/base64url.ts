import { toBase64 } from "./avatar";

/**
 * Read bytes written in base64url, as the server hands keys and challenges.
 *
 * @param text - The text.
 * @returns Its bytes.
 */
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
	const base64 = text.replaceAll("-", "+").replaceAll("_", "/");

	return Uint8Array.from(atob(base64), function toByte(character) {
		return character.codePointAt(0) ?? 0;
	});
}

/**
 * Write bytes in base64url, as the server reads what a browser's ceremony produced.
 *
 * @param bytes - The bytes.
 * @returns Their text, without padding.
 */
export function toBase64Url(bytes: ArrayBuffer | Uint8Array): string {
	return toBase64(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replaceAll("=", "");
}
