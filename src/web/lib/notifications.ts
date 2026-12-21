import { call } from "./api";
import { isAppleTouch, isStandalone } from "./device-app";

/**
 * Where this device stands on being notified: its browser cannot, an iPhone or iPad must have the app installed first,
 * the person blocked it in the browser, it is off, or it is on.
 */
export type NotifyState = "unsupported" | "ios" | "denied" | "off" | "on";

/**
 * What decides where a device stands on being notified.
 */
export interface NotifyFacts {
	/**
	 * Whether the browser can take messages for the app and show them.
	 */
	readonly supported: boolean;
	readonly appleTouch: boolean;
	/**
	 * Whether the app is running from the home screen.
	 */
	readonly standalone: boolean;
	/**
	 * What the person told the browser about notifications from the app.
	 */
	readonly permission: "default" | "denied" | "granted";
	/**
	 * Whether the browser holds a subscription for the app.
	 */
	readonly subscribed: boolean;
}

/**
 * Decide where a device stands on being notified.
 *
 * @param facts - What is known about the device and the browser.
 * @returns The state.
 */
export function notifyStateOf(facts: NotifyFacts): NotifyState {
	if (!facts.supported) {
		// Safari on an iPhone or iPad only notifies from an app on the home screen.
		return facts.appleTouch && !facts.standalone ? "ios" : "unsupported";
	}

	if (facts.permission === "denied") {
		return "denied";
	}

	return facts.permission === "granted" && facts.subscribed ? "on" : "off";
}

/**
 * Read a key written in base64url, as the server hands its own.
 *
 * @param text - The key.
 * @returns Its bytes.
 */
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
	const base64 = text.replaceAll("-", "+").replaceAll("_", "/");

	return Uint8Array.from(atob(base64), function toByte(character) {
		return character.codePointAt(0) ?? 0;
	});
}

/**
 * Whether this browser can take messages for the app and show them.
 *
 * @returns Whether it can.
 */
function isSupported(): boolean {
	return "serviceWorker" in navigator && "PushManager" in globalThis && "Notification" in globalThis;
}

/**
 * The subscription this browser holds for the app, if any.
 *
 * @returns The subscription with the worker's registration, or what there is of them.
 */
async function held(): Promise<{ readonly registration: ServiceWorkerRegistration | undefined; readonly subscription: PushSubscription | null }> {
	const registration = await navigator.serviceWorker.getRegistration();

	return { registration, subscription: (await registration?.pushManager.getSubscription()) ?? null };
}

/**
 * Where this device stands on being notified, right now.
 *
 * @returns The state.
 */
export async function readNotifyState(): Promise<NotifyState> {
	const supported = isSupported();

	return notifyStateOf({
		supported,
		appleTouch: isAppleTouch(navigator.userAgent, navigator.maxTouchPoints),
		standalone: isStandalone(),
		permission: supported ? Notification.permission : "default",
		subscribed: supported && (await held()).subscription !== null,
	});
}

/**
 * Tell the server about the subscription this browser holds.
 *
 * @param subscription - The subscription.
 * @returns Whether the server took it.
 */
async function register(subscription: PushSubscription): Promise<boolean> {
	const { endpoint, keys } = subscription.toJSON();
	const p256dh = keys?.["p256dh"];
	const auth = keys?.["auth"];

	if (endpoint === undefined || p256dh === undefined || auth === undefined) {
		return false;
	}

	return (await call("notifications/subscribe", { endpoint, keys: { p256dh, auth } })).kind === "ok";
}

/**
 * Start notifying this device: ask the person, subscribe with the browser and tell the server. A subscription the
 * server did not take is given back, so the device never looks notified when it is not.
 *
 * @returns Where the device stands afterwards, or that it could not be done.
 */
export async function turnOnNotifications(): Promise<NotifyState | "failed"> {
	if (!isSupported()) {
		return readNotifyState();
	}

	if ((await Notification.requestPermission()) !== "granted") {
		return readNotifyState();
	}

	try {
		const { registration, subscription: existing } = await held();
		const key = await call("notifications/key", {});

		if (!registration || key.kind !== "ok") {
			return "failed";
		}

		const subscription =
			existing ??
			(await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(key.value.publicKey) }));

		if (await register(subscription)) {
			return "on";
		}

		await subscription.unsubscribe();

		return "failed";
	} catch {
		return "failed";
	}
}

/**
 * Stop notifying this device: tell the server, then give the subscription back to the browser. The browser's side goes
 * even when the server cannot be told, so the device stops being notified either way.
 *
 * @returns Where the device stands afterwards.
 */
export async function turnOffNotifications(): Promise<NotifyState> {
	if (isSupported()) {
		try {
			const { subscription } = await held();

			if (subscription) {
				await call("notifications/unsubscribe", { endpoint: subscription.endpoint });
				await subscription.unsubscribe();
			}
		} catch {
			// A browser that will not say what it holds is asked again the next time the state is read.
		}
	}

	return readNotifyState();
}

/**
 * Make sure the server knows the subscription this browser holds as the signed-in account's: whoever signed in here
 * before, and whatever the server forgot, the device is notified for the person using it now.
 */
export async function claimNotifications(): Promise<void> {
	if (!isSupported() || Notification.permission !== "granted") {
		return;
	}

	try {
		const { subscription } = await held();

		if (subscription) {
			await register(subscription);
		}
	} catch {
		// Nothing depends on this: it is tried again the next time the app opens.
	}
}
