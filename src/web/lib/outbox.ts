import { z } from "zod";

import { procedures } from "#contracts/api";
import { type Failure, failureSchema } from "#contracts/system";

import type { Outcome } from "./api";

/**
 * What can be written down without signal and sent later: the things a person adds. Each carries the operation that
 * names it, so sending it twice still adds it once.
 */
const pendingCallSchema = z.discriminatedUnion("name", [
	z.strictObject({ name: z.literal("expenses/add"), input: procedures["expenses/add"].input }),
	z.strictObject({ name: z.literal("payments/add"), input: procedures["payments/add"].input }),
]);

export type PendingCall = z.infer<typeof pendingCallSchema>;

/**
 * Something written down on this device that the server does not have yet: it is waiting for signal, or the server was
 * reached and refused it, which the person must see before it is thrown away.
 */
const pendingSchema = z.strictObject({
	/**
	 * Who wrote it. Nobody else's session sends it.
	 */
	accountId: z.string().min(1),
	/**
	 * When it was written down, as an ISO instant.
	 */
	queuedAt: z.string().min(1),
	call: pendingCallSchema,
	state: z.discriminatedUnion("kind", [
		z.strictObject({ kind: z.literal("waiting") }),
		z.strictObject({ kind: z.literal("refused"), failure: failureSchema }),
	]),
});

export type Pending = z.infer<typeof pendingSchema>;

/**
 * The operation that names a pending entry.
 *
 * @param entry - The entry.
 * @returns Its operation identifier.
 */
export function operationOf(entry: Pending): string {
	return entry.call.input.operationId;
}

/**
 * Read what the device kept waiting. An older version of the app may have written it, and another person may have used
 * the device: an entry that no longer fits the contract, or is not this account's, is dropped.
 *
 * @param raw - What was kept, unchecked.
 * @param accountId - The account signed in.
 * @returns This account's entries, oldest first.
 */
export function readOutbox(raw: unknown, accountId: string): readonly Pending[] {
	if (!Array.isArray(raw)) {
		return [];
	}

	return raw.flatMap(function read(item: unknown) {
		const entry = pendingSchema.safeParse(item);

		return entry.success && entry.data.accountId === accountId ? [entry.data] : [];
	});
}

/**
 * Add an entry to those waiting. An operation already there is not added again.
 *
 * @param entries - The entries so far.
 * @param entry - The new one.
 * @returns The entries with it at the end.
 */
export function queued(entries: readonly Pending[], entry: Pending): readonly Pending[] {
	return entries.some(function isSame(other) {
		return operationOf(other) === operationOf(entry);
	})
		? entries
		: [...entries, entry];
}

/**
 * Take an entry out: it was sent, or the person threw it away.
 *
 * @param entries - The entries so far.
 * @param operationId - The entry.
 * @returns The entries without it.
 */
export function without(entries: readonly Pending[], operationId: string): readonly Pending[] {
	return entries.filter(function isOther(entry) {
		return operationOf(entry) !== operationId;
	});
}

/**
 * What becomes of an entry after a try at sending it: the server has it; it keeps waiting; it is kept as refused for the
 * person to see; or it is dropped.
 */
export type Settlement =
	{ readonly kind: "sent" } | { readonly kind: "waiting" } | { readonly kind: "refused"; readonly failure: Failure } | { readonly kind: "dropped" };

/**
 * Decide what becomes of an entry after a try at sending it. Without signal, or with a refusal that says nothing about
 * the entry itself (no session, too many requests, a fault on the server), it waits for a later try. One written for a
 * group that is gone, or that the person is no longer in, has no place left to be shown or fixed, so it is dropped. Any
 * other refusal is about what was written, and is kept for the person to see.
 *
 * @param outcome - How the try ended.
 * @returns What becomes of the entry.
 */
export function settlementOf(outcome: Outcome<unknown>): Settlement {
	if (outcome.kind === "ok") {
		return { kind: "sent" };
	}

	if (outcome.kind === "unreachable") {
		return { kind: "waiting" };
	}

	switch (outcome.failure.code) {
		case "errors.not-signed-in":
		case "errors.too-many-requests":
		case "errors.unexpected":
		case "errors.forbidden-origin": {
			return { kind: "waiting" };
		}

		case "errors.not-found": {
			return { kind: "dropped" };
		}

		default: {
			return { kind: "refused", failure: outcome.failure };
		}
	}
}

/**
 * Carry out what was decided for an entry.
 *
 * @param entries - The entries so far.
 * @param operationId - The entry.
 * @param settlement - What becomes of it.
 * @returns The entries after it.
 */
export function settle(entries: readonly Pending[], operationId: string, settlement: Settlement): readonly Pending[] {
	if (settlement.kind === "waiting") {
		return entries;
	}

	if (settlement.kind === "refused") {
		const { failure } = settlement;

		return entries.map(function mark(entry) {
			return operationOf(entry) === operationId ? { ...entry, state: { kind: "refused", failure } } : entry;
		});
	}

	// Sent or dropped: either way it no longer waits here.
	return without(entries, operationId);
}

/**
 * The entry to send next: the oldest still waiting. Entries go out in the order they were written.
 *
 * @param entries - The entries.
 * @returns The entry, or undefined when nothing waits.
 */
export function nextToSend(entries: readonly Pending[]): Pending | undefined {
	return entries.find(function isWaiting(entry) {
		return entry.state.kind === "waiting";
	});
}

/**
 * The entries written for one group.
 *
 * @param entries - The entries.
 * @param groupId - The group.
 * @returns Its entries, oldest first.
 */
export function pendingFor(entries: readonly Pending[], groupId: string): readonly Pending[] {
	return entries.filter(function isForGroup(entry) {
		return entry.call.input.groupId === groupId;
	});
}
