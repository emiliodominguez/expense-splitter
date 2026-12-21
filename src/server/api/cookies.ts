/**
 * Name of the cookie that carries a device's session token.
 */
export const sessionCookieName = "amigastos_session";

/**
 * Read one cookie from a request's `Cookie` header.
 *
 * @param header - The header's value, or undefined when the request sent none.
 * @param name - Cookie to read.
 * @returns Its value, or undefined when the request does not carry it.
 */
export function readCookie(header: string | undefined, name: string): string | undefined {
	for (const pair of (header ?? "").split(";")) {
		const separator = pair.indexOf("=");

		if (separator !== -1 && pair.slice(0, separator).trim() === name) {
			return pair.slice(separator + 1).trim();
		}
	}

	return undefined;
}

/**
 * What to do with the session cookie in an answer: set it for a lifetime, or remove it.
 */
export type SessionCookie = { readonly kind: "set"; readonly token: string; readonly maxAgeSeconds: number } | { readonly kind: "clear" };

/**
 * Write the `Set-Cookie` header for the session cookie. Scripts cannot read it, it is sent only to this site, and only
 * over HTTPS when the site is served that way.
 *
 * @param cookie - Whether to set or remove it.
 * @param secure - Whether the site is served over HTTPS.
 * @returns The header's value.
 */
export function writeSessionCookie(cookie: SessionCookie, secure: boolean): string {
	const value = cookie.kind === "set" ? cookie.token : "";
	const maxAge = cookie.kind === "set" ? cookie.maxAgeSeconds : 0;

	return [`${sessionCookieName}=${value}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAge}`, ...(secure ? ["Secure"] : [])].join("; ");
}
