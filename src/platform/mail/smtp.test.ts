import { afterEach, describe, expect, test } from "vitest";

import { type MailCatcher, startMailCatcher } from "./catcher";
import { createSmtpSender, type MailMessage, type SmtpSettings } from "./smtp";

const message: MailMessage = {
	to: "ana@example.com",
	fromName: "Amigastos",
	subject: "Elegí una contraseña nueva",
	text: "Hola Ana:\n\n.\nUn enlace",
};

let catcher: MailCatcher | undefined;

afterEach(() => {
	catcher?.close();
	catcher = undefined;
});

/**
 * Start a fake mail server for one test.
 *
 * @param answers - What it says to each command, by the command's first word; `.` is the end of the message.
 * @param greeting - What it says when a connection opens; null keeps it silent.
 * @returns Its settings and the lines it received.
 */
async function fakeServer(
	answers: Readonly<Record<string, string>> = {},
	greeting: string | null = "220 ready",
): Promise<{ settings: SmtpSettings; received: readonly string[] }> {
	catcher = await startMailCatcher(answers, greeting);

	return {
		settings: {
			host: "127.0.0.1",
			port: catcher.port,
			secure: false,
			credentials: { username: "user", password: "secret" },
			from: "amigastos@example.org",
			timeoutMs: 300,
		},
		received: catcher.received,
	};
}

/**
 * A fixed moment for the Date header.
 *
 * @returns The moment.
 */
function now(): Date {
	return new Date("2026-06-01T12:00:00.000Z");
}

describe("sending mail over SMTP", () => {
	test("hands the message over, signed in, with headers and text any server can carry", async () => {
		const { settings, received } = await fakeServer();

		expect(await createSmtpSender(settings, now).send(message)).toEqual({ ok: true, value: undefined });

		expect(received.slice(0, 5)).toEqual([
			"EHLO localhost",
			`AUTH PLAIN ${Buffer.from("\0user\0secret").toString("base64")}`,
			"MAIL FROM:<amigastos@example.org>",
			"RCPT TO:<ana@example.com>",
			"DATA",
		]);

		const blank = received.indexOf("");
		const headers = received.slice(5, blank);
		const body = received.slice(blank + 1, received.indexOf("."));

		expect(headers).toContain(`From: =?UTF-8?B?${Buffer.from("Amigastos").toString("base64")}?= <amigastos@example.org>`);
		expect(headers).toContain("To: <ana@example.com>");
		expect(headers).toContain(`Subject: =?UTF-8?B?${Buffer.from("Elegí una contraseña nueva").toString("base64")}?=`);
		expect(headers).toContain("Date: Mon, 01 Jun 2026 12:00:00 +0000");
		expect(headers).toContain("Content-Transfer-Encoding: base64");
		expect(Buffer.from(body.join(""), "base64").toString("utf8")).toBe(message.text);
		expect(received.at(-1)).toBe("QUIT");
	});

	test("skips signing in when the server asks for no account", async () => {
		const { settings, received } = await fakeServer();
		const { credentials: _credentials, ...open } = settings;

		expect((await createSmtpSender(open, now).send(message)).ok).toBe(true);
		expect(received.some((line) => line.startsWith("AUTH"))).toBe(false);
	});

	test("wraps a long text in lines no longer than a server takes", async () => {
		const { settings, received } = await fakeServer();

		await createSmtpSender(settings, now).send({ ...message, text: "largo ".repeat(200) });

		const body = received.slice(received.indexOf("") + 1, received.indexOf("."));

		expect(body.length).toBeGreaterThan(1);
		expect(Math.max(...body.map((line) => line.length))).toBe(76);
	});

	test.each([
		["greeting", {}, "554 no service", 554],
		["hello", { EHLO: "502 not here" }, "220 ready", 502],
		["sign-in", { AUTH: "535 wrong" }, "220 ready", 535],
		["sender", { MAIL: "550 no" }, "220 ready", 550],
		["recipient", { RCPT: "550 nobody" }, "220 ready", 550],
		["data", { DATA: "451 later" }, "220 ready", 451],
		["message", { ".": "552 too big" }, "220 ready", 552],
	] as const)("a server that refuses the %s step is a failure naming it", async (step, answers, greeting, code) => {
		const { settings } = await fakeServer(answers, greeting);

		expect(await createSmtpSender(settings, now).send(message)).toEqual({ ok: false, error: { kind: "mail-refused", step, code } });
	});

	test("a server that says nothing is given up on", async () => {
		const { settings } = await fakeServer({}, null);

		expect(await createSmtpSender({ ...settings, timeoutMs: 50 }, now).send(message)).toEqual({ ok: false, error: { kind: "mail-unreachable" } });
	});

	test("a server that is not there is a failure, not a fault", async () => {
		const { settings } = await fakeServer();

		catcher?.close();

		expect(await createSmtpSender({ ...settings, port: 1 }, now).send(message)).toEqual({ ok: false, error: { kind: "mail-unreachable" } });
	});

	test.each([
		["an address with a line break", { to: "ana@example.com\r\nBcc: eve@example.com" }],
		["an address with a bracket", { to: "ana@example.com>" }],
		["a subject with a line break", { subject: "Hola\r\nBcc: eve@example.com" }],
		["a sender name with a line break", { fromName: "Amigastos\nBcc: eve@example.com" }],
	])("%s never reaches the server", async (_case, change) => {
		const { settings, received } = await fakeServer();

		expect(await createSmtpSender(settings, now).send({ ...message, ...change })).toEqual({ ok: false, error: { kind: "mail-malformed" } });
		expect(received).toEqual([]);
	});
});
