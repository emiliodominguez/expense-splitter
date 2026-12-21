import { useCallback, useEffect, useRef, useState } from "react";
import type { z } from "zod";

import type { Outcome, Trouble } from "./api";
import { discard, keep, kept } from "./store";

/**
 * Where a task stands: nothing asked, an ask under way, or the last ask went wrong.
 */
type TaskState = { readonly kind: "idle" } | { readonly kind: "busy" } | { readonly kind: "failed"; readonly trouble: Trouble };

/**
 * One thing a screen asks the server to do at a time: whether it is under way, and what went wrong the last time.
 */
export interface Task {
	readonly busy: boolean;
	readonly trouble: Trouble | undefined;
	/**
	 * Ask the server, unless an earlier ask is still under way. An answer is handed to `onAnswer`; anything else becomes
	 * the trouble to show.
	 */
	run<Value>(ask: () => Promise<Outcome<Value>>, onAnswer: (value: Value) => void): void;
}

/**
 * Track one request at a time for a screen or a form.
 *
 * @returns The task.
 */
export function useTask(): Task {
	const [state, setState] = useState<TaskState>({ kind: "idle" });
	const running = useRef(false);
	const mounted = useRef(true);

	useEffect(function trackMount() {
		mounted.current = true;

		return function unmount() {
			mounted.current = false;
		};
	}, []);

	const run = useCallback(function run<Value>(ask: () => Promise<Outcome<Value>>, onAnswer: (value: Value) => void): void {
		if (running.current) {
			return;
		}

		running.current = true;
		setState({ kind: "busy" });

		void ask().then(function settle(outcome) {
			running.current = false;

			if (!mounted.current) {
				return;
			}

			if (outcome.kind === "ok") {
				setState({ kind: "idle" });
				onAnswer(outcome.value);
			} else {
				setState({ kind: "failed", trouble: outcome });
			}
		});
	}, []);

	return { busy: state.kind === "busy", trouble: state.kind === "failed" ? state.trouble : undefined, run };
}

/**
 * What loading something for a screen found so far.
 */
export type Loaded<Value> =
	| { readonly kind: "loading" }
	| {
			readonly kind: "ready";
			readonly value: Value;
			/**
			 * How current this is: the server just answered it; the device kept it and the server is being asked; or the
			 * device kept it and the server could not be reached.
			 */
			readonly age: "fresh" | "checking" | "saved";
	  }
	| { readonly kind: "trouble"; readonly trouble: Trouble };

/**
 * Where a view is kept on the device, and the contract what was kept is checked against when it is read back.
 */
export interface KeptAs<Value> {
	readonly name: string;
	readonly schema: z.ZodType<Value>;
}

/**
 * Load something when a screen opens and again whenever what it depends on changes, or the person comes back to the tab.
 *
 * @param ask - Asks the server. It must keep its identity between renders unless what it asks for changes.
 * @param keptAs - Where the answer is kept on the device, to show it while the server is asked and when it cannot be
 *   reached. It must keep its identity between renders too.
 * @returns What was found so far, a way to replace it with a newer answer, and a way to ask again.
 */
export function useLoaded<Value>(
	ask: () => Promise<Outcome<Value>>,
	keptAs?: KeptAs<Value>,
): {
	readonly loaded: Loaded<Value>;
	readonly replace: (value: Value) => void;
	readonly reload: () => void;
} {
	const [loaded, setLoaded] = useState<Loaded<Value>>({ kind: "loading" });
	const latest = useRef(0);

	const reload = useCallback(
		function reload() {
			latest.current += 1;

			const mine = latest.current;

			void ask().then(function settle(outcome) {
				// Only the newest ask may answer: an older one would put back what the screen already replaced.
				if (latest.current !== mine) {
					return;
				}

				if (keptAs && outcome.kind === "ok") {
					void keep(keptAs.name, outcome.value);
				} else if (keptAs && outcome.kind === "failed") {
					// The server refused: whatever was kept is no longer this person's to see.
					void discard(keptAs.name);
				}

				setLoaded(function next(current) {
					if (outcome.kind === "ok") {
						return { kind: "ready", value: outcome.value, age: "fresh" };
					}

					// A refresh that never reached the server leaves what is on screen: a moment without signal must not
					// take away what the person was reading. What the server refused is shown.
					return current.kind === "ready" && outcome.kind === "unreachable"
						? { ...current, age: "saved" }
						: { kind: "trouble", trouble: outcome };
				});
			});
		},
		[ask, keptAs],
	);

	useEffect(
		function loadOnOpen() {
			reload();

			return function cancel() {
				latest.current += 1;
			};
		},
		[reload],
	);

	useEffect(
		function refreshOnReturn() {
			/**
			 * Ask again when the tab is shown again: someone else may have added something meanwhile.
			 */
			function onVisible(): void {
				if (document.visibilityState === "visible") {
					reload();
				}
			}

			// Signal coming back is the moment a saved copy can be made current.
			addEventListener("online", reload);
			document.addEventListener("visibilitychange", onVisible);

			return function stop() {
				removeEventListener("online", reload);
				document.removeEventListener("visibilitychange", onVisible);
			};
		},
		[reload],
	);

	useEffect(
		function showKept() {
			if (!keptAs) {
				return undefined;
			}

			let current = true;

			void kept(keptAs.name).then(function onKept(raw) {
				const value = keptAs.schema.safeParse(raw);

				if (!current || !value.success) {
					return;
				}

				// What the device kept fills the wait for the server, and stands in for it when there is no signal. It
				// never replaces an answer, nor a refusal.
				setLoaded(function next(now) {
					if (now.kind === "loading") {
						return { kind: "ready", value: value.data, age: "checking" };
					}

					return now.kind === "trouble" && now.trouble.kind === "unreachable" ? { kind: "ready", value: value.data, age: "saved" } : now;
				});
			});

			return function cancel() {
				current = false;
			};
		},
		[keptAs],
	);

	const replace = useCallback(
		function replace(value: Value) {
			// An ask still under way was sent before this newer answer, so it no longer counts.
			latest.current += 1;
			setLoaded({ kind: "ready", value, age: "fresh" });

			if (keptAs) {
				void keep(keptAs.name, value);
			}
		},
		[keptAs],
	);

	return { loaded, replace, reload };
}
