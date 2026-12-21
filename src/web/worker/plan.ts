import { apiPrefix } from "#contracts/paths";

/**
 * Where the app's page is kept. Every address a person can open is this one page.
 */
export const shellAddress = "/";

/**
 * Where built files live. Their names carry a hash of their contents, so one never changes under the same address.
 */
const assetsPrefix = "/assets/";

/**
 * What the worker does with a request: leave it to the network; answer with the kept page; or answer with a kept file,
 * keeping it from now on when it is a built one it had not seen.
 */
export type Plan =
	| { readonly kind: "network" }
	| {
			readonly kind: "shell";
			/**
			 * What was opened. One of the app's own files opened by itself (an icon, the manifest) is that file.
			 */
			readonly address: string;
	  }
	| { readonly kind: "kept"; readonly address: string; readonly keep: boolean };

/**
 * The facts of a request that decide what the worker does with it.
 */
export interface RequestFacts {
	readonly method: string;
	/**
	 * How the browser is asking: `navigate` when a person opens or reloads a page.
	 */
	readonly mode: string;
	readonly url: string;
	/**
	 * The origin the worker itself was loaded from.
	 */
	readonly origin: string;
}

/**
 * Decide what to do with a request. The API always goes to the network: what it answers is somebody's money as it is
 * right now, and the app itself keeps what may be shown without signal. Everything else the app is made of is answered
 * from what was kept, so it opens with no signal at all.
 *
 * @param request - The request's facts.
 * @returns The plan.
 */
export function planFor(request: RequestFacts): Plan {
	const url = new URL(request.url);

	if (request.method !== "GET" || url.origin !== request.origin || url.pathname.startsWith(apiPrefix)) {
		return { kind: "network" };
	}

	if (request.mode === "navigate") {
		return { kind: "shell", address: url.pathname };
	}

	return { kind: "kept", address: url.pathname, keep: url.pathname.startsWith(assetsPrefix) };
}

/**
 * The addresses of this site a page or a stylesheet names: scripts, stylesheets, icons, the manifest and the fonts.
 *
 * @param text - The text of an HTML page or a stylesheet.
 * @returns Each address once, in the order first named.
 */
export function addressesIn(text: string): readonly string[] {
	const named = [...text.matchAll(/(?:href|src)="(\/[^"/][^"]*)"|url\(["']?(\/[^"')/][^"')]*)["']?\)/gu)].map(function addressOf(match) {
		return match[1] ?? match[2] ?? "";
	});

	return [...new Set(named)];
}

/**
 * Whether an address is a stylesheet, which may name further files.
 *
 * @param address - The address.
 * @returns True for a stylesheet.
 */
export function isStylesheet(address: string): boolean {
	return address.endsWith(".css");
}

/**
 * The name of the place this version of the app is kept in.
 *
 * @param version - What tells one build of the app from another.
 * @returns The name.
 */
export function cacheNameOf(version: string): string {
	return `${cachePrefix}${version}`;
}

/**
 * What every place the app was ever kept in is named after, so an old one is recognized and cleared.
 */
export const cachePrefix = "amigastos-";
