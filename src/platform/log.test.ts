import { describe, expect, test } from "vitest";

import { createLog } from "./log";

describe("log", () => {
	test("writes one JSON object per line with time, level, event and fields", () => {
		const lines: string[] = [];

		const log = createLog(
			(line) => lines.push(line),
			() => new Date("2026-01-02T03:04:05.000Z"),
		);

		log.warn("server.slow", { port: 3000, ready: true });

		expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([
			{ time: "2026-01-02T03:04:05.000Z", level: "warn", event: "server.slow", port: 3000, ready: true },
		]);
	});

	test("never lets a field replace the time, level or event", () => {
		const lines: string[] = [];

		const log = createLog(
			(line) => lines.push(line),
			() => new Date("2026-01-02T03:04:05.000Z"),
		);

		log.error("server.failed", { time: "never", level: "info", event: "fine" });

		expect(JSON.parse(lines[0]!)).toEqual({ time: "2026-01-02T03:04:05.000Z", level: "error", event: "server.failed" });
	});
});
