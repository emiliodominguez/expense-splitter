import type { Server } from "node:http";

import { createAccounts, createScryptHasher } from "#core/accounts/index";
import { createGroups, type GroupActivity } from "#core/groups/index";
import { createNotifications } from "#core/notifications/index";
import type { SessionId } from "#core/shared/domain/identifiers";
import { absent, found } from "#core/shared/domain/lookup";
import { fail, type Result, succeed } from "#core/shared/domain/result";
import { randomIdentifiers } from "#platform/identifiers";
import type { Log } from "#platform/log";
import { createSmtpSender } from "#platform/mail/smtp";
import { openDatabase } from "#platform/sqlite/database";
import { migrate, type MigrationFailure } from "#platform/sqlite/migrations";
import { createUnitOfWork } from "#platform/sqlite/unit-of-work";

import { createAccountsRunners } from "./api/accounts-procedures";
import { createAvatars } from "./api/avatars";
import { createGroupsRunners } from "./api/groups-procedures";
import { createGroupHub, createLive } from "./api/live";
import { createNotificationsRunners } from "./api/notifications-procedures";
import { createPasskeysRunners } from "./api/passkeys-procedures";
import { indexRunners } from "./api/procedure";
import { createRateLimiter, type RateLimit } from "./api/rate-limiter";
import { createApi } from "./api/router";
import type { Environment } from "./environment";
import { createHttpServer } from "./http";
import { migrations } from "./migrations";
import { createNotifier } from "./notifier";
import { createResetCourier } from "./reset-mail";

/**
 * Why the server could not take the port it was given: another process holds it, or this one may not use it.
 */
export interface PortUnavailable {
	readonly kind: "port-unavailable";
	readonly port: number;
}

/**
 * Why the app could not start.
 */
export type StartFailure = MigrationFailure | PortUnavailable;

/**
 * The app once it is taking requests.
 */
export interface RunningApp {
	/**
	 * Port it listens on, which is the system's pick when the settings asked for port 0.
	 */
	readonly port: number;
	/**
	 * Stop taking requests, let the ones in flight finish and close the database, so a restart never cuts a write short.
	 * Asking again while it stops, or after, waits for the same stop.
	 */
	stop(): Promise<void>;
}

// How often one client may call the procedures that check a password. Loose enough for a household signing up from one
// address, tight enough that guessing passwords gets nowhere.
const passwordAttemptLimit: RateLimit = { attempts: 20, windowMs: 10 * 60 * 1000 };
const sessionPurgeIntervalMs = 60 * 60 * 1000;

// How often expenses that come back are looked at. They are dated by the day, so an hour late is the worst case.
const repeatIntervalMs = 60 * 60 * 1000;

// Proxies drop a connection that says nothing for about a minute.
const liveHeartbeatMs = 25_000;

// A person with the app open on a few devices and tabs, with room to spare; a script opening streams without end is stopped.
const maxLiveStreamsPerAccount = 12;

/**
 * The current time.
 *
 * @returns Now.
 */
function systemClock(): Date {
	return new Date();
}

// What the system answers when a port cannot be taken. Any other listening error is a fault and is thrown.
const portErrors = new Set(["EADDRINUSE", "EACCES"]);

/**
 * Start listening.
 *
 * @param server - Server to start.
 * @param port - Port to take; 0 lets the system pick.
 * @returns The port taken, or the failure when it cannot be.
 */
async function listen(server: Server, port: number): Promise<Result<number, PortUnavailable>> {
	try {
		await new Promise<void>(function start(resolve, reject) {
			server.once("error", reject);

			server.listen(port, function onListening() {
				// From here on an error belongs to a request, not to starting.
				server.off("error", reject);
				resolve();
			});
		});
	} catch (error) {
		if (error instanceof Error && "code" in error && typeof error.code === "string" && portErrors.has(error.code)) {
			return fail({ kind: "port-unavailable", port });
		}

		throw error;
	}

	const address = server.address();

	if (address === null || typeof address === "string") {
		throw new Error("The server is listening without a port.");
	}

	return succeed(address.port);
}

/**
 * Start the app: open the database, bring its schema up to date, assemble the API and listen. This is the one place the pieces are put
 * together, for the real process and for the tests that prove they connect.
 *
 * @param environment - The server's settings.
 * @param version - Version the health check reports.
 * @param log - Where the app reports what it does.
 * @param push - Makes the requests to browsers' push services. The network's own by default; tests pass their own.
 * @returns The running app, or why it could not start. Nothing is left open on a failure.
 */
export async function startApp(environment: Environment, version: string, log: Log, push?: typeof fetch): Promise<Result<RunningApp, StartFailure>> {
	const database = openDatabase(environment.database);

	try {
		const migrated = migrate(database, migrations);

		if (!migrated.ok) {
			database.close();

			return migrated;
		}

		log.info("database.ready", { migrations: migrated.value.length });

		const unitOfWork = createUnitOfWork(database);
		const hub = createGroupHub();

		// A link leads to the first address the app is opened from, and push services are told to find the server there.
		const [origin] = environment.origins;

		if (origin === undefined) {
			throw new Error("The app is opened from no address.");
		}

		// The accounts are assembled last: what is put together before them reaches them through this once they are. Until
		// then nobody is told anything and no session is good, which is true of a server that takes no requests yet.
		const late: { tell: (activity: GroupActivity) => void; isSessionLive: (sessionId: SessionId) => boolean } = {
			tell() {},
			isSessionLive() {
				return false;
			},
		};

		const notifications = createNotifications({
			database,
			clock: systemClock,
			unitOfWork,
			subject: origin,
			isSessionLive(sessionId) {
				return late.isSessionLive(sessionId);
			},
			...(push ? { post: push } : {}),
		});

		const groups = createGroups({
			database,
			ids: randomIdentifiers,
			clock: systemClock,
			unitOfWork,
			onGroupChanged: hub.announce,
			onActivity(activity) {
				late.tell(activity);
			},
		});

		const courier = environment.mail.found
			? found(createResetCourier({ sender: createSmtpSender(environment.mail.value, systemClock), origin, log }))
			: absent;

		const { accounts, passkeys } = await createAccounts({
			database,
			hasher: createScryptHasher(),
			ids: randomIdentifiers,
			clock: systemClock,
			unitOfWork,
			courier,
			// A passkey is made for the host the app is opened at, and answers only on the app's own pages.
			site: { id: new URL(origin).hostname, origins: environment.origins },
			onAccountDeleted(accountId) {
				groups.forgetAccount(accountId);
				notifications.forgetAccount(accountId);
			},
		});

		late.tell = createNotifier({ accounts, notifications, log });
		late.isSessionLive = (sessionId) => accounts.isSessionLive(sessionId);

		accounts.purgeExpired();

		/**
		 * Write down the expenses that came back. A fault in one of them is logged and never stops the server.
		 */
		function postRepeats(): void {
			try {
				groups.postDue();
			} catch (error) {
				log.error("repeats.failed", { message: error instanceof Error ? error.message : String(error) });
			}
		}

		postRepeats();

		const api = createApi({
			runners: indexRunners({
				...createAccountsRunners(accounts),
				...createNotificationsRunners(notifications),
				...createPasskeysRunners(passkeys),
				...createGroupsRunners(groups, {
					aliasOf(accountId) {
						return accounts.paymentAliasOf(accountId);
					},
					avatarOf(accountId) {
						return accounts.avatarKeyOf(accountId);
					},
				}),
			}),
			accounts,
			origins: environment.origins,
			trustProxy: environment.trustProxy,
			passwordAttempts: createRateLimiter(passwordAttemptLimit, systemClock),
		});

		const live = createLive({ hub, accounts, groups, heartbeatMs: liveHeartbeatMs, maxStreamsPerAccount: maxLiveStreamsPerAccount });
		const server = createHttpServer({ webRoot: environment.webRoot, version, api, live: live.handle, avatars: createAvatars(accounts), log });
		const listening = await listen(server, environment.port);

		if (!listening.ok) {
			database.close();

			return listening;
		}

		log.info("server.started", { port: listening.value, version });

		const purge = setInterval(function purgeExpired() {
			accounts.purgeExpired();
		}, sessionPurgeIntervalMs);

		purge.unref();

		const repeat = setInterval(postRepeats, repeatIntervalMs);

		repeat.unref();

		let stopping: Promise<void> | undefined;

		return succeed({
			port: listening.value,
			stop() {
				stopping ??= new Promise<void>(function close(resolve) {
					clearInterval(purge);
					clearInterval(repeat);
					// A live stream never goes idle, so the server would wait on it forever.
					live.close();

					server.close(function onClosed() {
						database.close();
						log.info("server.stopped");
						resolve();
					});

					server.closeIdleConnections();
				});

				return stopping;
			},
		});
	} catch (error) {
		database.close();

		throw error;
	}
}
