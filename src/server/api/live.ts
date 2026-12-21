import type { IncomingMessage, ServerResponse } from "node:http";

import { type LiveEvent, liveEvents, liveGroupPrefix } from "#contracts/api";
import type { AccountService, SessionToken } from "#core/accounts/index";
import type { GroupService } from "#core/groups/index";
import { type AccountId, asIdentifier, type GroupId } from "#core/shared/domain/identifiers";
import { absent, found, type Lookup } from "#core/shared/domain/lookup";
import { opaqueText } from "#core/shared/domain/opaque";

import { readCookie, sessionCookieName } from "./cookies";
import { sendFailure } from "./router";

/**
 * Tells whoever is watching a group that it changed. It carries no data: a watcher asks for the group again, through
 * the same door and the same checks as everyone else.
 */
export interface GroupHub {
	/**
	 * Watch a group.
	 *
	 * @returns A way to stop watching.
	 */
	subscribe(groupId: GroupId, listener: () => void): () => void;
	readonly announce: (groupId: GroupId) => void;
}

/**
 * Build a hub that lives in this process.
 *
 * @returns The hub.
 */
export function createGroupHub(): GroupHub {
	const listeners = new Map<GroupId, Set<() => void>>();

	return {
		subscribe(groupId, listener) {
			const watching = listeners.get(groupId) ?? new Set();

			watching.add(listener);
			listeners.set(groupId, watching);

			return function unsubscribe() {
				watching.delete(listener);

				if (watching.size === 0 && listeners.get(groupId) === watching) {
					listeners.delete(groupId);
				}
			};
		},

		announce(groupId) {
			// A listener may stop watching while it is told; a set takes that in its stride.
			for (const listener of listeners.get(groupId) ?? []) {
				listener();
			}
		},
	};
}

/**
 * What the live streams are assembled from.
 */
export interface LiveOptions {
	readonly hub: GroupHub;
	readonly accounts: AccountService;
	readonly groups: GroupService;
	/**
	 * How often a quiet stream says it is still there, so proxies keep it open and a dead one is noticed.
	 */
	readonly heartbeatMs: number;
	/**
	 * Most streams one account may hold open at once.
	 */
	readonly maxStreamsPerAccount: number;
}

/**
 * The live streams of the app: one per open group screen.
 */
export interface Live {
	/**
	 * Answer a request under the live prefix with a stream of events, or with the failure that keeps the caller out.
	 */
	readonly handle: (pathname: string, request: IncomingMessage, response: ServerResponse) => void;
	/**
	 * End every open stream, so the server can stop.
	 */
	close(): void;
}

// How long a browser waits before it reconnects a stream that dropped.
const reconnectMs = 3000;

/**
 * One event of a stream, in the wire format of server-sent events.
 *
 * @param name - The event.
 * @returns Its text.
 */
function frame(name: LiveEvent): string {
	return `event: ${name}\ndata: {}\n\n`;
}

/**
 * Build the live streams.
 *
 * @param options - The hub, the services that say who may watch what, and the limits.
 * @returns The streams.
 */
export function createLive(options: LiveOptions): Live {
	const { hub, accounts, groups } = options;
	const open = new Set<() => void>();
	const streamsOf = new Map<AccountId, number>();

	/**
	 * The account a session token belongs to, if the session is still good and the account is in the group.
	 *
	 * @param token - The device's session token.
	 * @param groupId - The group it wants to watch.
	 * @returns The account, or why not: no session, or no such group for them.
	 */
	function watcher(token: string | undefined, groupId: GroupId): Lookup<AccountId> | { readonly found: false; readonly reason: "signed-out" } {
		const authenticated = token === undefined ? undefined : accounts.authenticate(opaqueText<SessionToken>(token));

		if (!authenticated?.ok) {
			return { found: false, reason: "signed-out" };
		}

		const accountId = authenticated.value.account.id;

		return groups.get(accountId, groupId).ok ? found(accountId) : absent;
	}

	return {
		handle(pathname, request, response) {
			const segment = pathname.slice(liveGroupPrefix.length);

			if (request.method !== "GET" || segment === "" || segment.includes("/")) {
				sendFailure(response, { code: "errors.not-found", params: {} });

				return;
			}

			const groupId = asIdentifier<GroupId>(segment);
			const token = readCookie(request.headers.cookie, sessionCookieName);
			const allowed = watcher(token, groupId);

			if (!allowed.found) {
				sendFailure(response, { code: "reason" in allowed ? "errors.not-signed-in" : "errors.not-found", params: {} });

				return;
			}

			const accountId = allowed.value;
			const held = streamsOf.get(accountId) ?? 0;

			if (held >= options.maxStreamsPerAccount) {
				sendFailure(response, { code: "errors.too-many-requests", params: { seconds: Math.ceil(reconnectMs / 1000) } });

				return;
			}

			streamsOf.set(accountId, held + 1);

			response.writeHead(200, {
				"Content-Type": "text/event-stream; charset=utf-8",
				"Cache-Control": "no-store",
				// Tells a buffering proxy to pass each event on as it is written.
				"X-Accel-Buffering": "no",
			});

			response.write(`retry: ${reconnectMs}\n\n${frame(liveEvents.ready)}`);

			const heartbeat = setInterval(function beat() {
				response.write(": still here\n\n");
			}, options.heartbeatMs);

			heartbeat.unref();

			let ended = false;

			/**
			 * Stop the stream and give back what it held. Safe to call more than once.
			 */
			function end(): void {
				if (ended) {
					return;
				}

				ended = true;
				clearInterval(heartbeat);
				unsubscribe();
				open.delete(end);

				const remaining = (streamsOf.get(accountId) ?? 1) - 1;

				if (remaining > 0) {
					streamsOf.set(accountId, remaining);
				} else {
					streamsOf.delete(accountId);
				}

				response.end();
			}

			const unsubscribe = hub.subscribe(groupId, function onChanged() {
				// The watcher may have signed out, left or lost the group since the stream opened: check again each time.
				if (watcher(token, groupId).found) {
					response.write(frame(liveEvents.changed));
				} else {
					response.write(frame(liveEvents.gone));
					end();
				}
			});

			open.add(end);
			request.on("close", end);
		},

		close() {
			for (const end of open) {
				end();
			}
		},
	};
}
