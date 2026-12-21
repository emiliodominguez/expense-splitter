import { createServer } from "node:net";

/**
 * A mail server on this machine that keeps what it is sent instead of delivering it.
 */
export interface MailCatcher {
	readonly port: number;
	/**
	 * Every line received, in order, across all connections.
	 */
	readonly received: readonly string[];
	/**
	 * The text of each message accepted so far, decoded.
	 *
	 * @returns The texts, oldest first.
	 */
	texts(): readonly string[];
	close(): void;
}

/**
 * What the catcher says to a command it has no scripted answer for.
 *
 * @param word - The command's first word.
 * @returns The usual answer.
 */
function usualAnswer(word: string): string {
	if (word === "DATA") {
		return "354 go on";
	}

	return word === "AUTH" ? "235 welcome" : "250-first\r\n250 ok";
}

/**
 * Start a mail server that answers each command from a script and keeps what it was sent.
 *
 * @param answers - What it says to each command, by the command's first word; `.` is the end of the message.
 * @param greeting - What it says when a connection opens; null keeps it silent.
 * @returns The catcher, listening.
 */
export async function startMailCatcher(answers: Readonly<Record<string, string>> = {}, greeting: string | null = "220 ready"): Promise<MailCatcher> {
	const received: string[] = [];
	const texts: string[] = [];

	const server = createServer((socket) => {
		let body: string[] | undefined;
		let pastHeaders = false;
		let pending = "";

		if (greeting !== null) {
			socket.write(`${greeting}\r\n`);
		}

		socket.on("data", (chunk) => {
			pending += chunk.toString("utf8");

			for (let end = pending.indexOf("\r\n"); end !== -1; end = pending.indexOf("\r\n")) {
				const line = pending.slice(0, end);

				pending = pending.slice(end + 2);
				received.push(line);

				if (body) {
					if (line === ".") {
						const answer = answers["."] ?? "250 kept";

						if (answer.startsWith("250")) {
							texts.push(Buffer.from(body.join(""), "base64").toString("utf8"));
						}

						body = undefined;
						socket.write(`${answer}\r\n`);
					} else if (pastHeaders) {
						body.push(line);
					} else {
						pastHeaders = line === "";
					}
				} else {
					const word = line.split(" ")[0] ?? "";
					const answer = answers[word] ?? usualAnswer(word);

					if (word === "DATA" && answer.startsWith("354")) {
						body = [];
						pastHeaders = false;
					}

					socket.write(`${answer}\r\n`);
				}
			}
		});
	});

	await new Promise<void>((resolve) => {
		server.listen(0, "127.0.0.1", resolve);
	});

	const address = server.address();

	if (address === null || typeof address === "string") {
		throw new Error("The mail catcher has no port.");
	}

	return {
		port: address.port,
		received,
		texts() {
			return texts;
		},
		close() {
			server.close();
		},
	};
}
