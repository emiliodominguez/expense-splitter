/**
 * URL-safe alphabet for ids (no look-alike characters).
 */
const ALPHABET = "23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";

/**
 * Creates a short, URL-friendly random id using the Web Crypto API.
 * 12 characters over a 55-symbol alphabet ≈ 69 bits of entropy.
 *
 * @param length - Number of characters.
 * @returns A random id.
 */
export function createId(length = 12): string {
    const bytes = crypto.getRandomValues(new Uint8Array(length * 2));
    let id = "";

    for (let index = 0; index < bytes.length && id.length < length; index++) {
        // Rejection sampling keeps the distribution uniform.
        if (bytes[index] < 220) id += ALPHABET[bytes[index] % ALPHABET.length];
    }

    return id.length === length ? id : createId(length);
}
