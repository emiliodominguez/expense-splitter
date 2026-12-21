import { z } from "zod";

import { absent, found, type Lookup } from "#core/shared/domain/lookup";
import type { SmtpSettings } from "#platform/mail/smtp";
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

/**
 * Read a variable set to nothing as one that is not set: that is how a compose file hands over a variable its host
 * does not define.
 *
 * @param value - The variable's value.
 * @returns The value, or nothing when it is empty.
 */
function emptyAsUnset(value: unknown): unknown {
	return value === "" ? undefined : value;
}

// How long the mail server may stay silent before a message is given up.
const mailTimeoutMs = 10_000;

const mailProtocols = { "smtps:": true, "smtp:": false } as const;

/**
 * Whether a protocol is one mail is handed over with.
 *
 * @param protocol - A URL's protocol.
 * @returns Whether it is.
 */
function isMailProtocol(protocol: string): protocol is keyof typeof mailProtocols {
	return protocol in mailProtocols;
}

/**
 * Read where mail is handed over from its address: `smtps://user:password@host:465`, or `smtp://` for a catcher on the
 * same machine.
 *
 * @param address - The mail server's address.
 * @param from - The address messages are sent from.
 * @returns The settings, or nothing when the address is not one of a mail server.
 */
function mailSettings(address: string, from: string): SmtpSettings | undefined {
	if (!URL.canParse(address)) {
		return undefined;
	}

	const url = new URL(address);

	if (!isMailProtocol(url.protocol) || url.hostname === "" || url.port === "") {
		return undefined;
	}

	const settings = { host: url.hostname, port: Number(url.port), secure: mailProtocols[url.protocol], from, timeoutMs: mailTimeoutMs };

	if (url.username === "") {
		return settings;
	}

	try {
		return { ...settings, credentials: { username: decodeURIComponent(url.username), password: decodeURIComponent(url.password) } };
	} catch {
		// A `%` that escapes nothing.
		return undefined;
	}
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
	AMIGASTOS_MAIL_URL: z.preprocess(emptyAsUnset, z.string().optional()),
	AMIGASTOS_MAIL_FROM: z.preprocess(emptyAsUnset, z.email().optional()),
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
	/**
	 * Where mail is handed over, when the server can send any. Without it nobody can ask for a new password by mail.
	 */
	readonly mail: Lookup<SmtpSettings>;
}

/**
 * Read the mail settings: both the server's address and the sending address, or neither.
 *
 * @param address - The mail server's address, when set.
 * @param from - The sending address, when set.
 * @returns The settings, or that the server sends no mail. Half a setting, or an address that is not a mail server's,
 * stops the start.
 */
function readMail(address: string | undefined, from: string | undefined): Lookup<SmtpSettings> {
	if (address === undefined && from === undefined) {
		return absent;
	}

	const settings = address === undefined || from === undefined ? undefined : mailSettings(address, from);

	if (!settings) {
		throw new TypeError("AMIGASTOS_MAIL_URL and AMIGASTOS_MAIL_FROM go together: smtps://user:password@host:port and a sending address.");
	}

	return found(settings);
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
		mail: readMail(parsed.AMIGASTOS_MAIL_URL, parsed.AMIGASTOS_MAIL_FROM),
	};
}
