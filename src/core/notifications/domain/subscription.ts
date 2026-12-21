import { type Opaque, opaqueText } from "#core/shared/domain/opaque";
import { fail, type Result, succeed } from "#core/shared/domain/result";

/**
 * The address at a browser's push service that stands for one device. The server posts to it, so it is only ever an
 * `https` address at one of the push services browsers use: nobody can make the server call anywhere else.
 */
export type PushEndpoint = Opaque<string, "PushEndpoint">;

/**
 * A device that agreed to be notified: where to send, and the two keys only its browser can read a message with.
 */
export interface DeviceSubscription {
	readonly endpoint: PushEndpoint;
	/**
	 * The device's public key: a point of the P-256 curve, uncompressed.
	 */
	readonly publicKey: Uint8Array;
	/**
	 * A secret shared with the device, so the push service in between cannot forge a message.
	 */
	readonly secret: Uint8Array;
}

/**
 * What a device says of itself when it asks to be notified, before it is checked.
 */
export interface SubscriptionDraft {
	readonly endpoint: string;
	readonly publicKey: Uint8Array;
	readonly secret: Uint8Array;
}

/**
 * Where browsers' push services take messages: Chrome and its kin, Firefox, Safari and Edge. A name starting with a dot
 * stands for every host under it.
 */
export const pushHosts = ["fcm.googleapis.com", ".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"] as const;

/**
 * How many bytes a device's public key takes.
 */
export const devicePublicKeyBytes = 65;

/**
 * How many bytes the secret shared with a device takes.
 */
export const deviceSecretBytes = 16;

/**
 * The longest address a push service hands out, with room to spare.
 */
export const endpointMaxLength = 2000;

/**
 * Most devices one account is notified on. One more pushes the one that subscribed longest ago out.
 */
export const maxDevicesPerAccount = 10;

/**
 * Whether a host is one of the push services browsers use.
 *
 * @param hostname - The host of an address.
 * @returns Whether it is.
 */
function isPushHost(hostname: string): boolean {
	return pushHosts.some(function matches(host) {
		return host.startsWith(".") ? hostname.endsWith(host) && hostname.length > host.length : hostname === host;
	});
}

/**
 * Read text as an address.
 *
 * @param text - The text.
 * @returns The address, or undefined when it is none.
 */
function addressOf(text: string): URL | undefined {
	try {
		return new URL(text);
	} catch {
		return undefined;
	}
}

/**
 * Check that a device can be notified where and how it says.
 *
 * @param draft - What the device said of itself.
 * @returns The subscription, or the failure when its address is not a push service's or its keys are not of their size.
 */
export function toDeviceSubscription(draft: SubscriptionDraft): Result<DeviceSubscription, { readonly kind: "invalid-subscription" }> {
	const address = draft.endpoint.length <= endpointMaxLength ? addressOf(draft.endpoint) : undefined;

	const reachable =
		address !== undefined &&
		address.protocol === "https:" &&
		address.port === "" &&
		address.username === "" &&
		address.password === "" &&
		isPushHost(address.hostname);

	if (!reachable || draft.publicKey.length !== devicePublicKeyBytes || draft.secret.length !== deviceSecretBytes) {
		return fail({ kind: "invalid-subscription" });
	}

	// The address as the parser wrote it back, so one device is not kept twice under two spellings.
	return succeed({ endpoint: opaqueText<PushEndpoint>(address.href), publicKey: draft.publicKey, secret: draft.secret });
}

/**
 * What a device shows when it is notified, already in its reader's language.
 */
export interface Notice {
	readonly title: string;
	readonly body: string;
	/**
	 * Where in the app pressing it leads.
	 */
	readonly path: string;
	/**
	 * Notices with the same tag take each other's place on the device instead of piling up.
	 */
	readonly tag: string;
}
