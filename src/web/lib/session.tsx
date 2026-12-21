import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import type { AccountDto } from "#contracts/accounts";

import { call, signedOutEvent } from "./api";
import { forgetViews, recallAccount, rememberAccount } from "./device";
import { useTranslation } from "./i18n";

/**
 * Whether this device is signed in: not known yet, no, yes and as whom, or the server could not be asked.
 */
export type SessionState =
	| { readonly kind: "loading" }
	| { readonly kind: "signed-out" }
	| { readonly kind: "signed-in"; readonly account: AccountDto }
	| { readonly kind: "unreachable" };

/**
 * The device's session and the ways the app changes it.
 */
export interface Session {
	readonly state: SessionState;
	/**
	 * The device is signed in as this account, or the account changed.
	 */
	readonly signedIn: (account: AccountDto) => void;
	/**
	 * The device is no longer signed in.
	 */
	readonly signedOut: () => void;
	/**
	 * Ask the server again, after it could not be reached.
	 */
	readonly retry: () => void;
}

const SessionContext = createContext<Session | undefined>(undefined);

/**
 * Ask the server once whether this device is signed in, and keep the answer for the app. The interface follows the
 * account's language while one is signed in. The device remembers who signed in, so the app opens without signal; it
 * forgets who that was and what it kept to show when the session ends, however it ends.
 *
 * @param props - Component props.
 * @param props.children - The app.
 * @returns The provider.
 */
export function SessionProvider({ children }: { readonly children: ReactNode }): ReactNode {
	const { setLocale } = useTranslation();
	const [state, setState] = useState<SessionState>({ kind: "loading" });
	const latest = useRef(0);

	const signedIn = useCallback(
		function signedIn(account: AccountDto) {
			setLocale(account.locale);
			setState({ kind: "signed-in", account });
			void rememberAccount(account);
		},
		[setLocale],
	);

	const askServer = useCallback(
		function askServer() {
			latest.current += 1;

			const mine = latest.current;

			void call("accounts/session", {}).then(function onAnswer(outcome) {
				if (latest.current !== mine) {
					return;
				}

				if (outcome.kind === "ok" && outcome.value.kind === "signed-in") {
					signedIn(outcome.value.account);
				} else if (outcome.kind === "ok") {
					setState({ kind: "signed-out" });
					void forgetViews();
				} else {
					// Without signal the app opens for whoever last signed in here, on what the device kept for them.
					void recallAccount().then(function openKept(account) {
						if (latest.current !== mine) {
							return;
						}

						if (account) {
							setLocale(account.locale);
							setState({ kind: "signed-in", account });
						} else {
							setState({ kind: "unreachable" });
						}
					});
				}
			});
		},
		[signedIn, setLocale],
	);

	useEffect(
		function askOnce() {
			askServer();

			return function cancel() {
				latest.current += 1;
			};
		},
		[askServer],
	);

	useEffect(function followServer() {
		/**
		 * The server said this device is not signed in.
		 */
		function onSignedOut(): void {
			// Whatever was being asked is void now, including the first ask about the session.
			latest.current += 1;
			setState({ kind: "signed-out" });
			void forgetViews();
		}

		addEventListener(signedOutEvent, onSignedOut);

		return function stop() {
			removeEventListener(signedOutEvent, onSignedOut);
		};
	}, []);

	const session = useMemo(
		function build(): Session {
			return {
				state,
				signedIn,
				signedOut() {
					setState({ kind: "signed-out" });
					void forgetViews();
				},
				retry() {
					setState({ kind: "loading" });
					askServer();
				},
			};
		},
		[state, signedIn, askServer],
	);

	return <SessionContext value={session}>{children}</SessionContext>;
}

/**
 * The device's session.
 *
 * @returns The session in use.
 */
export function useSession(): Session {
	const session = useContext(SessionContext);

	if (!session) {
		throw new Error("useSession needs a SessionProvider above it.");
	}

	return session;
}
