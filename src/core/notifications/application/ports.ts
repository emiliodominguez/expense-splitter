import type { AccountId, SessionId } from "#core/shared/domain/identifiers";

import type { DeviceSubscription, PushEndpoint } from "../domain/subscription";

/**
 * A device as it is kept: with the session it was signed in with when it subscribed.
 */
export interface KeptDevice {
	readonly sessionId: SessionId;
	readonly subscription: DeviceSubscription;
}

/**
 * Where the devices to notify are kept, by their address. A device belongs to the account that subscribed it last.
 */
export interface SubscriptionStore {
	/**
	 * Keep a device for an account and the session it is signed in with, taking it from whichever account had it.
	 */
	save(accountId: AccountId, sessionId: SessionId, subscription: DeviceSubscription, now: Date): void;
	/**
	 * Forget the devices of an account beyond the ones that subscribed most recently.
	 */
	keepNewest(accountId: AccountId, count: number): void;
	listOf(accountId: AccountId): readonly KeptDevice[];
	/**
	 * Forget a device, if it is the account's.
	 */
	deleteOf(accountId: AccountId, endpoint: PushEndpoint): void;
	/**
	 * Forget a device that no longer takes messages, whoever had it.
	 */
	delete(endpoint: PushEndpoint): void;
	deleteAll(accountId: AccountId): void;
}

/**
 * What became of a notice handed over for one device.
 */
export type Delivery =
	| { readonly kind: "sent" }
	/**
	 * The device no longer takes messages: it should be forgotten.
	 */
	| { readonly kind: "gone" }
	| { readonly kind: "failed" };

/**
 * Carries a message to one device. It never throws: what became of the message is its answer.
 */
export interface DeviceSender {
	/**
	 * The key devices are given when they subscribe, so they take messages from this server only.
	 */
	readonly publicKey: string;
	send(subscription: DeviceSubscription, payload: Uint8Array): Promise<Delivery>;
}
