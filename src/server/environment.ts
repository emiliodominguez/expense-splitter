import { z } from "zod";

import type { DatabaseLocation } from "#platform/sqlite/database";

/**
 * Whether an address is an origin as a browser names it: scheme, host and port, with nothing after.
 *
 * @param address - A valid URL.
 * @returns Whether it is exactly its own origin.
 */
function isBareOrigin(address: string): boolean {
	return new URL(address).origin === address;
}

const environmentSchema = z.object({
	PORT: z.coerce.number().int().min(0).max(65_535).default(3000),
	AMIGASTOS_DATABASE: z.string().min(1).default("data/amigastos.sqlite"),
	AMIGASTOS_WEB_DIR: z.string().min(1).default("out/web"),
	AMIGASTOS_ORIGINS: z
		.string()
		.default("http://localhost:5173,http://localhost:3000")
		.transform(function split(list) {
			return list.split(",").map(function trim(origin) {
				return origin.trim();
			});
		})
		.pipe(z.array(z.url({ protocol: /^https?$/u }).refine(isBareOrigin)).min(1)),
	AMIGASTOS_TRUST_PROXY: z.enum(["true", "false"]).default("false"),
});

/**
 * What the server needs to know to start.
 */
export interface Environment {
	/**
	 * Port to listen on; 0 lets the system pick a free one.
	 */
	readonly port: number;
	/**
	 * Where the database lives.
	 */
	readonly database: DatabaseLocation;
	/**
	 * Folder holding the built web app.
	 */
	readonly webRoot: string;
	/**
	 * Origins the web app is served from; only pages from these may call the API.
	 */
	readonly origins: readonly string[];
	/**
	 * Whether a proxy in front reports each client's address. Without one, the address is the connection's own.
	 */
	readonly trustProxy: boolean;
}

/**
 * Read the server's settings from environment variables, with a default for each. A malformed value stops the start
 * instead of running with a guess.
 *
 * @param variables - The process environment.
 * @returns The parsed settings.
 */
export function readEnvironment(variables: Readonly<Record<string, string | undefined>>): Environment {
	const parsed = environmentSchema.parse(variables);

	return {
		port: parsed.PORT,
		database: { kind: "file", path: parsed.AMIGASTOS_DATABASE },
		webRoot: parsed.AMIGASTOS_WEB_DIR,
		origins: parsed.AMIGASTOS_ORIGINS,
		trustProxy: parsed.AMIGASTOS_TRUST_PROXY === "true",
	};
}
