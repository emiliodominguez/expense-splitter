import { randomUUID } from "node:crypto";
import { connect as connectPlain, type Socket } from "node:net";
import { connect as connectSecure } from "node:tls";

import { fail, type Result, succeed } from "#core/shared/domain/result";

/**
 * A plain-text message to one person.
 */
export interface MailMessage {
	readonly to: string;
	/**
	 * The name the message is shown as coming from, beside the sending address.
	 */
	readonly fromName: string;
	readonly subject: string;
	readonly text: string;
}

/**
 * The step of handing a message over at which the mail server said no.
 */
export type MailStep = "greeting" | "hello" | "sign-in" | "sender" | "recipient" | "data" | "message";

/**
 * Why a message did not go out: an address that cannot travel in a mail header, a server that could not be reached or
 * stopped answering, or a server that refused a step.
 */
export type MailFailure =
	| { readonly kind: "mail-malformed" }
	| { readonly kind: "mail-unreachable" }
	| { readonly kind: "mail-refused"; readonly step: MailStep; readonly code: number };

/**
 * Sends mail.
 */
export interface MailSender {
	send(message: MailMessage): Promise<Result<void, MailFailure>>;
}

/**
 * Where mail is handed over and as whom.
 */
export interface SmtpSettings {
	readonly host: string;
	readonly port: number;
	/**
	 * Whether the connection is encrypted from its first byte. Off only for a catcher on the same machine.
	 */
	readonly secure: boolean;
	/**
	 * The account at the mail server, when it asks for one.
	 */
	readonly credentials?: { readonly username: string; readonly password: string };
	/**
	 * The address messages are sent from.
	 */
	readonly from: string;
	/**
	 * How long the server may stay silent before the attempt is given up.
	 */
	readonly timeoutMs: number;
}

const lineEnd = "\r\n";
const base64LineLength = 76;

// What cannot be part of an address or a header without changing what the message says or who gets it.
const unsafeInAddress = /[\s<>]/u;
const unsafeInHeader = /[\r\n]/u;

/**
 * Text as base64 in lines short enough for any mail server.
 *
 * @param text - The text.
 * @returns Its base64, wrapped.
 */
function wrappedBase64(text: string): string {
	return (
		Buffer.from(text, "utf8")
			.toString("base64")
			.match(new RegExp(`.{1,${base64LineLength}}`, "gu")) ?? []
	).join(lineEnd);
}

/**
 * A header value that may hold any character.
 *
 * @param text - The value.
 * @returns It as an encoded word.
 */
function encodedWord(text: string): string {
	return `=?UTF-8?B?${Buffer.from(text, "utf8").toString("base64")}?=`;
}

/**
 * The message as it travels: headers, a blank line and the text in base64, which holds no line a server could mistake
 * for the end of the message.
 *
 * @param message - What to send.
 * @param from - The sending address.
 * @param now - When it is sent.
 * @returns The lines to hand over.
 */
function compose(message: MailMessage, from: string, now: Date): string {
	const domain = from.slice(from.lastIndexOf("@") + 1);

	return [
		`From: ${encodedWord(message.fromName)} <${from}>`,
		`To: <${message.to}>`,
		`Subject: ${encodedWord(message.subject)}`,
		`Date: ${now.toUTCString().replace("GMT", "+0000")}`,
		`Message-ID: <${randomUUID()}@${domain}>`,
		"MIME-Version: 1.0",
		"Content-Type: text/plain; charset=utf-8",
		"Content-Transfer-Encoding: base64",
		"",
		wrappedBase64(message.text),
	].join(lineEnd);
}

/**
 * The commands that hand a message over, in order, each with the answer that lets the next one go.
 *
 * @param settings - Where and as whom.
 * @param message - What to send.
 * @param now - When it is sent.
 * @returns The steps.
 */
function stepsFor(
	settings: SmtpSettings,
	message: MailMessage,
	now: Date,
): readonly { readonly step: MailStep; readonly command: string; readonly expect: number }[] {
	const { credentials } = settings;

	return [
		{ step: "hello", command: "EHLO localhost", expect: 250 },
		...(credentials
			? [
					{
						step: "sign-in" as const,
						command: `AUTH PLAIN ${Buffer.from(`\0${credentials.username}\0${credentials.password}`, "utf8").toString("base64")}`,
						expect: 235,
					},
				]
			: []),
		{ step: "sender", command: `MAIL FROM:<${settings.from}>`, expect: 250 },
		{ step: "recipient", command: `RCPT TO:<${message.to}>`, expect: 250 },
		{ step: "data", command: "DATA", expect: 354 },
		{ step: "message", command: `${compose(message, settings.from, now)}${lineEnd}.`, expect: 250 },
	];
}

/**
 * Read a connection line by line. Each call waits for the next line; once the connection has closed, for whatever
 * reason, every call answers with nothing.
 *
 * @param socket - The connection.
 * @returns Reads the next line.
 */
function lineReader(socket: Socket): () => Promise<string | undefined> {
	const lines: string[] = [];
	let pending = "";
	let closed = false;
	let wake: (() => void) | undefined;

	socket.setEncoding("utf8");

	socket.on("data", function keep(chunk: string) {
		pending += chunk;

		for (let end = pending.indexOf(lineEnd); end !== -1; end = pending.indexOf(lineEnd)) {
			lines.push(pending.slice(0, end));
			pending = pending.slice(end + lineEnd.length);
		}

		wake?.();
	});

	socket.on("close", function finish() {
		closed = true;
		wake?.();
	});

	return async function next() {
		if (lines.length === 0 && !closed) {
			await new Promise<void>(function wait(resolve) {
				wake = resolve;
			});
		}

		return lines.shift();
	};
}

/**
 * Hand one message over on an open connection.
 *
 * @param socket - The connection.
 * @param settings - Where and as whom.
 * @param message - What to send.
 * @param now - When it is sent.
 * @returns Nothing, or why it did not go out.
 */
async function converse(socket: Socket, settings: SmtpSettings, message: MailMessage, now: Date): Promise<Result<void, MailFailure>> {
	const nextLine = lineReader(socket);

	/**
	 * Wait for the server's answer to the last command. An answer may span lines; the last one has a space after its code.
	 *
	 * @returns The answer's code, or nothing when the connection ended first.
	 */
	async function reply(): Promise<number | undefined> {
		for (;;) {
			// One answer at a time, in order: the next line cannot be asked for before this one arrives.
			// oxlint-disable-next-line no-await-in-loop
			const line = await nextLine();

			if (line === undefined) {
				return undefined;
			}

			if (/^\d{3}(?: |$)/u.test(line)) {
				return Number(line.slice(0, 3));
			}
		}
	}

	const greeting = await reply();

	if (greeting !== 220) {
		return greeting === undefined ? fail({ kind: "mail-unreachable" }) : fail({ kind: "mail-refused", step: "greeting", code: greeting });
	}

	for (const { step, command, expect } of stepsFor(settings, message, now)) {
		socket.write(`${command}${lineEnd}`);

		// A conversation: each command waits for the answer to the one before.
		// oxlint-disable-next-line no-await-in-loop
		const code = await reply();

		if (code === undefined) {
			return fail({ kind: "mail-unreachable" });
		}

		if (code !== expect) {
			return fail({ kind: "mail-refused", step, code });
		}
	}

	// The message is already kept; the goodbye only lets the server close its side cleanly.
	socket.write(`QUIT${lineEnd}`);
	await reply();

	return succeed(undefined);
}

/**
 * Build a sender that hands each message to a mail server over SMTP, on a connection of its own. It never throws: a
 * server that is down, slow or unwilling is a failure the caller reads.
 *
 * @param settings - Where and as whom.
 * @param clock - Tells when a message is sent.
 * @returns The sender.
 */
export function createSmtpSender(settings: SmtpSettings, clock: () => Date): MailSender {
	return {
		async send(message) {
			if (unsafeInAddress.test(message.to) || unsafeInHeader.test(message.fromName) || unsafeInHeader.test(message.subject)) {
				return fail({ kind: "mail-malformed" });
			}

			const socket = settings.secure
				? connectSecure({ host: settings.host, port: settings.port, servername: settings.host })
				: connectPlain({ host: settings.host, port: settings.port });

			// A connection that fails closes, which ends the conversation; the error itself says nothing more of use.
			socket.on("error", function ignore() {
				return undefined;
			});

			socket.setTimeout(settings.timeoutMs, function giveUp() {
				socket.destroy();
			});

			try {
				return await converse(socket, settings, message, clock());
			} finally {
				socket.destroy();
			}
		},
	};
}
