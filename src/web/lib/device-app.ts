import { useSyncExternalStore } from "react";

/**
 * How this device can have the app on its home screen: it already does, the browser can ask the person, they must use
 * the share menu of an iPhone or iPad, or they must use the browser's own menu.
 */
export type InstallWay = "installed" | "prompt" | "ios" | "menu";

/**
 * What decides how the app is installed here.
 */
export interface InstallFacts {
	/**
	 * Whether the app is running from the home screen, in a window of its own.
	 */
	readonly standalone: boolean;
	/**
	 * Whether the browser offered to ask the person and that offer is still unused.
	 */
	readonly promptReady: boolean;
	readonly userAgent: string;
	readonly maxTouchPoints: number;
}

/**
 * Decide how the app is installed on a device.
 *
 * @param facts - What is known about the device and the browser.
 * @returns The way.
 */
export function installWayOf(facts: InstallFacts): InstallWay {
	if (facts.standalone) {
		return "installed";
	}

	if (facts.promptReady) {
		return "prompt";
	}

	return isAppleTouch(facts.userAgent, facts.maxTouchPoints) ? "ios" : "menu";
}

/**
 * Whether a device is an iPhone or an iPad. An iPad says it is a Mac; only a real one has no touch screen.
 *
 * @param userAgent - What the browser says it is.
 * @param maxTouchPoints - How many fingers its screen follows.
 * @returns Whether it is one.
 */
export function isAppleTouch(userAgent: string, maxTouchPoints: number): boolean {
	return /iPad|iPhone|iPod/u.test(userAgent) || (userAgent.includes("Macintosh") && maxTouchPoints > 1);
}

/**
 * The browser's offer to ask the person whether to install the app. It can be used once.
 */
interface InstallOffer extends Event {
	prompt(): Promise<unknown>;
	readonly userChoice: Promise<{ readonly outcome: "accepted" | "dismissed" }>;
}

/**
 * Whether an event is a browser's offer to install.
 *
 * @param event - The event.
 * @returns Whether it carries the offer.
 */
function isInstallOffer(event: Event): event is InstallOffer {
	return "prompt" in event && "userChoice" in event;
}

let offer: InstallOffer | undefined;
let installedNow = false;
let updateReady = false;

const listeners = new Set<() => void>();

/**
 * Tell every screen that reads this that something changed.
 */
function announce(): void {
	for (const listener of listeners) {
		listener();
	}
}

/**
 * Listen for changes.
 *
 * @param onChange - Called on every change.
 * @returns Stops listening.
 */
function subscribe(onChange: () => void): () => void {
	listeners.add(onChange);

	return function unsubscribe() {
		listeners.delete(onChange);
	};
}

/**
 * Whether the app is running from the home screen, in a window of its own.
 *
 * @returns Whether it is.
 */
export function isStandalone(): boolean {
	return installedNow || matchMedia("(display-mode: standalone)").matches || ("standalone" in navigator && navigator.standalone === true);
}

/**
 * How the app is installed on this device right now.
 *
 * @returns The way.
 */
function currentInstallWay(): InstallWay {
	return installWayOf({
		standalone: isStandalone(),
		promptReady: offer !== undefined,
		userAgent: navigator.userAgent,
		maxTouchPoints: navigator.maxTouchPoints,
	});
}

/**
 * Whether a newer version of the app took over while this page was open.
 *
 * @returns Whether reloading would show it.
 */
function currentUpdateReady(): boolean {
	return updateReady;
}

/**
 * Start watching what the browser says about installing and updating the app. Called once, before the first screen, so
 * an early offer is not missed.
 */
export function watchDeviceApp(): void {
	addEventListener("beforeinstallprompt", function keepOffer(event) {
		if (isInstallOffer(event)) {
			// The app shows its own way to install instead of the browser's banner.
			event.preventDefault();
			offer = event;
			announce();
		}
	});

	addEventListener("appinstalled", function onInstalled() {
		offer = undefined;
		installedNow = true;
		announce();
	});

	if ("serviceWorker" in navigator) {
		// A page that already had a worker and gets another is running the older version's code.
		const hadWorker = navigator.serviceWorker.controller !== null;

		navigator.serviceWorker.addEventListener("controllerchange", function onTakeOver() {
			if (hadWorker) {
				updateReady = true;
				announce();
			}
		});
	}
}

/**
 * Ask the person whether to install the app, with the browser's own question. Does nothing when the browser made no
 * offer or it was already used.
 */
export async function install(): Promise<void> {
	const asking = offer;

	if (!asking) {
		return;
	}

	offer = undefined;
	await asking.prompt();
	await asking.userChoice;
	announce();
}

/**
 * How the app is installed on this device, kept current.
 *
 * @returns The way.
 */
export function useInstallWay(): InstallWay {
	return useSyncExternalStore(subscribe, currentInstallWay);
}

/**
 * Whether a newer version of the app is waiting for a reload, kept current.
 *
 * @returns Whether it is.
 */
export function useUpdateReady(): boolean {
	return useSyncExternalStore(subscribe, currentUpdateReady);
}
