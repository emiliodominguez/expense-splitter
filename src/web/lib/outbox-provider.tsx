import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import type { AccountDto } from "#contracts/accounts";
import type { GroupDto } from "#contracts/groups";

import { call, type Outcome } from "./api";
import { nextToSend, operationOf, type Pending, type PendingCall, queued, readOutbox, settle, settlementOf, without } from "./outbox";
import { keep, kept, keptNames } from "./store";

/**
 * How sending something a person added ended: the server has it, or there was no signal and it waits on this device.
 */
export type Sent = { readonly kind: "saved"; readonly group: GroupDto } | { readonly kind: "queued" };

/**
 * What a person wrote on this device and the server does not have yet, and the ways to add to it and empty it.
 */
export interface Outbox {
	readonly entries: readonly Pending[];
	/**
	 * How many entries were sent since the app opened. It changes when a group gained something this way.
	 */
	readonly sentCount: number;
	/**
	 * Send something a person added. Without signal it is kept and sent later, and the answer says so.
	 */
	readonly send: (pending: PendingCall) => Promise<Outcome<Sent>>;
	/**
	 * Throw an entry away.
	 */
	readonly discard: (operationId: string) => void;
}

const OutboxContext = createContext<Outbox | undefined>(undefined);

// While something waits, the app tries again this often, besides whenever signal or the tab comes back.
const retryMs = 30_000;

/**
 * Ask the server to do what an entry says.
 *
 * @param pending - What was written down.
 * @returns How the server answered.
 */
async function deliver(pending: PendingCall): Promise<Outcome<GroupDto>> {
	return pending.name === "expenses/add" ? call(pending.name, pending.input) : call(pending.name, pending.input);
}

/**
 * Keep what a signed-in person adds without signal, and send it when signal is back.
 *
 * @param props - Component props.
 * @param props.account - The account signed in.
 * @param props.children - The app.
 * @returns The provider.
 */
export function OutboxProvider({ account, children }: { readonly account: AccountDto; readonly children: ReactNode }): ReactNode {
	const [entries, setEntries] = useState<readonly Pending[]>([]);
	const [sentCount, setSentCount] = useState(0);
	const current = useRef<readonly Pending[]>([]);
	const sending = useRef(false);

	const change = useCallback(
		function change(next: (entries: readonly Pending[]) => readonly Pending[]) {
			current.current = next(current.current);
			setEntries(current.current);
			void keep(keptNames.outbox(account.id), current.current);
		},
		[account.id],
	);

	const flush = useCallback(
		function flush() {
			if (sending.current) {
				return;
			}

			/**
			 * Send the oldest waiting entry, then the next, until none waits or the server cannot be reached.
			 */
			async function drain(): Promise<void> {
				const entry = nextToSend(current.current);

				if (!entry) {
					return;
				}

				const outcome = await deliver(entry.call);

				const settlement = settlementOf(outcome);

				// It waits, and so do those written after it: entries go out in the order they were written.
				if (settlement.kind === "waiting") {
					return;
				}

				change(function apply(all) {
					return settle(all, operationOf(entry), settlement);
				});

				if (settlement.kind === "sent") {
					setSentCount(function next(count) {
						return count + 1;
					});
				}

				await drain();
			}

			sending.current = true;

			void drain().finally(function done() {
				sending.current = false;
			});
		},
		[change],
	);

	useEffect(
		function loadKept() {
			let mounted = true;

			void kept(keptNames.outbox(account.id)).then(function onKept(raw) {
				if (!mounted) {
					return;
				}

				// Whatever was added in the moment before the kept entries arrived stays, after them.
				change(function merge(added) {
					return added.reduce(queued, readOutbox(raw, account.id));
				});

				flush();
			});

			return function unmount() {
				mounted = false;
			};
		},
		[account.id, change, flush],
	);

	useEffect(
		function retryWhenItMaySucceed() {
			/**
			 * Try again when the tab is looked at again.
			 */
			function onVisible(): void {
				if (document.visibilityState === "visible") {
					flush();
				}
			}

			const timer = setInterval(flush, retryMs);

			addEventListener("online", flush);
			document.addEventListener("visibilitychange", onVisible);

			return function stop() {
				clearInterval(timer);
				removeEventListener("online", flush);
				document.removeEventListener("visibilitychange", onVisible);
			};
		},
		[flush],
	);

	const outbox = useMemo(
		function build(): Outbox {
			return {
				entries,
				sentCount,
				async send(pending) {
					const outcome = await deliver(pending);

					if (outcome.kind === "ok") {
						return { kind: "ok", value: { kind: "saved", group: outcome.value } };
					}

					if (outcome.kind === "failed") {
						return outcome;
					}

					change(function add(all) {
						return queued(all, { accountId: account.id, queuedAt: new Date().toISOString(), call: pending, state: { kind: "waiting" } });
					});

					return { kind: "ok", value: { kind: "queued" } };
				},
				discard(operationId) {
					change(function remove(all) {
						return without(all, operationId);
					});
				},
			};
		},
		[entries, sentCount, change, account.id],
	);

	return <OutboxContext value={outbox}>{children}</OutboxContext>;
}

/**
 * What waits on this device to be sent.
 *
 * @returns The outbox in use.
 */
export function useOutbox(): Outbox {
	const outbox = useContext(OutboxContext);

	if (!outbox) {
		throw new Error("useOutbox needs an OutboxProvider above it.");
	}

	return outbox;
}
