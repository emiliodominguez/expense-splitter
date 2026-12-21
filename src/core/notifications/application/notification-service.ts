import type { Clock, UnitOfWork } from "#core/shared/application/ports";
import type { AccountId, SessionId } from "#core/shared/domain/identifiers";

import { type DeviceSubscription, maxDevicesPerAccount, type Notice, type PushEndpoint } from "../domain/subscription";
import type { DeviceSender, SubscriptionStore } from "./ports";

/**
 * What the notification service is assembled from.
 */
export interface NotificationServiceParts {
	readonly subscriptions: SubscriptionStore;
	readonly sender: DeviceSender;
	/**
	 * Says whether a session is still one its device is signed in with. A device whose session ended is told nothing more.
	 */
	readonly isSessionLive: (sessionId: SessionId) => boolean;
	readonly clock: Clock;
	readonly unitOfWork: UnitOfWork;
}

/**
 * How telling an account went: on how many of its devices the notice arrived, how many were forgotten because they are
 * gone or no longer signed in, and how many could not be reached this time.
 */
export interface Told {
	readonly sent: number;
	readonly gone: number;
	readonly failed: number;
}

/**
 * The devices people are notified on, and telling them.
 */
export interface NotificationService {
	/**
	 * The key a device needs to subscribe.
	 */
	readonly publicKey: string;
	/**
	 * Notify an account on a device from now on, for as long as the session it is signed in with lasts.
	 */
	subscribe(accountId: AccountId, sessionId: SessionId, subscription: DeviceSubscription): void;
	/**
	 * Stop notifying an account on a device.
	 */
	unsubscribe(accountId: AccountId, endpoint: PushEndpoint): void;
	/**
	 * Forget every device of an account that is being deleted.
	 */
	forgetAccount(accountId: AccountId): void;
	/**
	 * Show a notice on every device of an account that is still signed in. It never fails: an account with no devices is
	 * told on none, and a device that is gone or was signed out is forgotten instead of told.
	 */
	tell(accountId: AccountId, notice: Notice): Promise<Told>;
}

/**
 * Build the notification service.
 *
 * @param parts - Its store, sender, clock and unit of work.
 * @returns The service.
 */
export function createNotificationService(parts: NotificationServiceParts): NotificationService {
	const { subscriptions, sender, isSessionLive, clock, unitOfWork } = parts;

	return {
		publicKey: sender.publicKey,

		subscribe(accountId, sessionId, subscription) {
			unitOfWork.run(function keep() {
				subscriptions.save(accountId, sessionId, subscription, clock());
				subscriptions.keepNewest(accountId, maxDevicesPerAccount);
			});
		},

		unsubscribe(accountId, endpoint) {
			subscriptions.deleteOf(accountId, endpoint);
		},

		forgetAccount(accountId) {
			subscriptions.deleteAll(accountId);
		},

		async tell(accountId, notice) {
			const payload = new TextEncoder().encode(JSON.stringify(notice));

			const deliveries = await Promise.all(
				subscriptions.listOf(accountId).map(async function deliver({ sessionId, subscription }) {
					// Whoever signed out, or was signed out, is not shown what the account's groups are up to.
					const delivery = isSessionLive(sessionId) ? await sender.send(subscription, payload) : ({ kind: "gone" } as const);

					if (delivery.kind === "gone") {
						subscriptions.delete(subscription.endpoint);
					}

					return delivery.kind;
				}),
			);

			/**
			 * How many devices a notice ended a given way on.
			 *
			 * @param kind - The way.
			 * @returns The count.
			 */
			function count(kind: (typeof deliveries)[number]): number {
				return deliveries.filter((delivery) => delivery === kind).length;
			}

			return { sent: count("sent"), gone: count("gone"), failed: count("failed") };
		},
	};
}
