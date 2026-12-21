import { describe, expect, test } from "vitest";

import type { Outcome } from "./api";
import { nextToSend, operationOf, type Pending, pendingFor, queued, readOutbox, settle, settlementOf, without } from "./outbox";

/**
 * A waiting expense.
 *
 * @param operationId - The operation that names it.
 * @param groupId - The group it is for.
 * @param accountId - Who wrote it.
 * @returns The entry.
 */
function expense(operationId: string, groupId = "group-1", accountId = "account-1"): Pending {
	return {
		accountId,
		queuedAt: "2026-12-21T10:00:00.000Z",
		call: {
			name: "expenses/add",
			input: {
				operationId,
				groupId,
				expense: {
					description: "Dinner",
					amount: "1200",
					original: null,
					paidBy: "member-1",
					day: "2026-12-21",
					split: { kind: "equal", members: ["member-1"] },
					category: "food",
					note: null,
					repeats: null,
				},
			},
		},
		state: { kind: "waiting" },
	};
}

/**
 * A waiting payment.
 *
 * @param operationId - The operation that names it.
 * @returns The entry.
 */
function payment(operationId: string): Pending {
	return {
		accountId: "account-1",
		queuedAt: "2026-12-21T10:05:00.000Z",
		call: {
			name: "payments/add",
			input: { operationId, groupId: "group-1", payment: { from: "member-1", to: "member-2", amount: "500", day: "2026-12-21" } },
		},
		state: { kind: "waiting" },
	};
}

describe("reading what the device kept", () => {
	test("what was written comes back as written, in order", () => {
		const entries = [expense("operation-1"), payment("operation-2")];

		expect(readOutbox(structuredClone(entries), "account-1")).toEqual(entries);
	});

	test.each([[undefined], ["nonsense"], [{ entries: [] }], [7]])("%j is nothing waiting", (raw) => {
		expect(readOutbox(raw, "account-1")).toEqual([]);
	});

	test("an entry that no longer fits the contract is dropped, and the others stay", () => {
		const stale = { ...expense("operation-1"), call: { name: "expenses/remove", input: {} } };
		const extra = { ...expense("operation-2"), surprise: true };
		const zero = { ...payment("operation-3"), state: { kind: "refused" } };

		expect(readOutbox([stale, extra, zero, payment("operation-4")], "account-1").map(operationOf)).toEqual(["operation-4"]);
	});

	test("somebody else's entries are never this account's to send", () => {
		expect(readOutbox([expense("operation-1", "group-1", "account-2"), expense("operation-2")], "account-1").map(operationOf)).toEqual([
			"operation-2",
		]);
	});
});

describe("what waits", () => {
	test("an entry is added at the end, once", () => {
		const entries = queued(queued([expense("operation-1")], payment("operation-2")), payment("operation-2"));

		expect(entries.map(operationOf)).toEqual(["operation-1", "operation-2"]);
	});

	test("an entry sent or thrown away is gone, and only that one", () => {
		expect(without([expense("operation-1"), payment("operation-2")], "operation-1").map(operationOf)).toEqual(["operation-2"]);
		expect(without([expense("operation-1")], "operation-9").map(operationOf)).toEqual(["operation-1"]);
	});

	test("a refused entry keeps its reason and is not sent again", () => {
		const failure = { code: "errors.unknown-member", params: {} } as const;
		const entries = settle([expense("operation-1"), payment("operation-2")], "operation-1", { kind: "refused", failure });

		expect(entries[0]?.state).toEqual({ kind: "refused", failure });
		expect(entries[1]?.state).toEqual({ kind: "waiting" });
		expect(nextToSend(entries)).toEqual(payment("operation-2"));
	});

	test("entries go out oldest first, and nothing goes out when none waits", () => {
		expect(nextToSend([expense("operation-1"), payment("operation-2")])).toEqual(expense("operation-1"));
		expect(nextToSend([])).toBeUndefined();
		expect(
			nextToSend(settle([expense("operation-1")], "operation-1", { kind: "refused", failure: { code: "errors.invalid-amount", params: {} } })),
		).toBeUndefined();
	});

	test("a group shows only what was written for it", () => {
		const entries = [expense("operation-1"), expense("operation-2", "group-2"), payment("operation-3")];

		expect(pendingFor(entries, "group-1").map(operationOf)).toEqual(["operation-1", "operation-3"]);
		expect(pendingFor(entries, "group-3")).toEqual([]);
	});
});

describe("what becomes of an entry after a try at sending it", () => {
	const both = [expense("operation-1"), payment("operation-2")];

	/**
	 * Try an outcome on the first of two waiting entries.
	 *
	 * @param outcome - How the try ended.
	 * @returns The settlement and the entries after it.
	 */
	function after(outcome: Outcome<unknown>): { readonly kind: string; readonly left: readonly string[]; readonly next: string | undefined } {
		const settlement = settlementOf(outcome);
		const entries = settle(both, "operation-1", settlement);
		const next = nextToSend(entries);

		return { kind: settlement.kind, left: entries.map(operationOf), next: next ? operationOf(next) : undefined };
	}

	test("the server took it: it is gone and the next one goes", () => {
		expect(after({ kind: "ok", value: {} })).toEqual({ kind: "sent", left: ["operation-2"], next: "operation-2" });
	});

	test.each<[Outcome<unknown>]>([
		[{ kind: "unreachable" }],
		[{ kind: "failed", failure: { code: "errors.not-signed-in", params: {} } }],
		[{ kind: "failed", failure: { code: "errors.unexpected", params: {} } }],
		[{ kind: "failed", failure: { code: "errors.forbidden-origin", params: {} } }],
		[{ kind: "failed", failure: { code: "errors.too-many-requests", params: { seconds: 30 } } }],
	])("%j says nothing about the entry, so it waits and stays first", (outcome) => {
		expect(after(outcome)).toEqual({ kind: "waiting", left: ["operation-1", "operation-2"], next: "operation-1" });
	});

	test("one for a group that is gone has nowhere to be shown, so it is dropped", () => {
		expect(after({ kind: "failed", failure: { code: "errors.not-found", params: {} } })).toEqual({
			kind: "dropped",
			left: ["operation-2"],
			next: "operation-2",
		});
	});

	test.each<[Outcome<unknown>]>([
		[{ kind: "failed", failure: { code: "errors.unknown-member", params: {} } }],
		[{ kind: "failed", failure: { code: "errors.split-total-mismatch", params: {} } }],
		[{ kind: "failed", failure: { code: "errors.bad-request", params: {} } }],
	])("%j is kept for the person to see, and the next one goes", (outcome) => {
		expect(after(outcome)).toEqual({ kind: "refused", left: ["operation-1", "operation-2"], next: "operation-2" });
	});
});
