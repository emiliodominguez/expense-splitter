/**
 * A field of a log line. Only plain values: payloads, rows and requests are never logged, so private data stays out.
 */
export type LogField = string | number | boolean;

/**
 * Fields of a log line.
 */
export type LogFields = Readonly<Record<string, LogField>>;

/**
 * Name of what happened: dotted English, subject first, such as `server.started`. Never a sentence.
 */
export type LogEvent = `${Lowercase<string>}.${Lowercase<string>}`;

/**
 * Severity of a log line.
 */
export type LogLevel = "info" | "warn" | "error";

/**
 * Where log lines go.
 */
export type LogSink = (line: string) => void;

/**
 * Writes structured log lines: an event name plus machine-readable fields.
 */
export interface Log {
	info(event: LogEvent, fields?: LogFields): void;
	warn(event: LogEvent, fields?: LogFields): void;
	error(event: LogEvent, fields?: LogFields): void;
}

/**
 * Write a line to standard output.
 *
 * @param line - The serialized line.
 */
function toStandardOutput(line: string): void {
	process.stdout.write(`${line}\n`);
}

/**
 * Build a log that writes one JSON object per line. A field can never replace the line's time, level or event.
 *
 * @param sink - Where lines go; standard output by default.
 * @param now - Clock, replaceable in tests.
 * @returns The log.
 * @example
 * log.info("server.started", { port: 3000 });
 */
export function createLog(sink: LogSink = toStandardOutput, now: () => Date = () => new Date()): Log {
	/**
	 * Serialize and write one line.
	 *
	 * @param level - Severity.
	 * @param event - What happened.
	 * @param fields - Machine-readable fields.
	 */
	function write(level: LogLevel, event: LogEvent, fields: LogFields = {}): void {
		sink(JSON.stringify({ ...fields, time: now().toISOString(), level, event }));
	}

	return {
		info: write.bind(undefined, "info"),
		warn: write.bind(undefined, "warn"),
		error: write.bind(undefined, "error"),
	};
}
