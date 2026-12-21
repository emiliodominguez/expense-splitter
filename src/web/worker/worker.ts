import { noticeFrom, noticeIcon } from "./notice";
import { addressesIn, cacheNameOf, cachePrefix, isStylesheet, type Plan, planFor, shellAddress } from "./plan";

// Inside a service worker `self` is the worker's own scope. Declared here, in a module, it shadows the general one.
declare const self: ServiceWorkerGlobalScope;

// Set by the build: it changes whenever the page or anything it is made of does.
declare const SHELL_VERSION: string;

const cacheName = cacheNameOf(SHELL_VERSION);

/**
 * Fetch one of the app's own files, fresh from the server.
 *
 * @param address - Its address.
 * @returns The answer; throws when the server does not have it, so a half-kept app is never taken into use.
 */
async function fetchFresh(address: string): Promise<Response> {
	const response = await fetch(address, { cache: "no-store" });

	if (!response.ok) {
		throw new Error(`Could not keep ${address}: the server answered ${response.status}.`);
	}

	return response;
}

/**
 * Keep everything the app is made of: the page, what the page names, and what its stylesheets name.
 */
async function keepApp(): Promise<void> {
	const cache = await caches.open(cacheName);
	const page = await fetchFresh(shellAddress);
	const named = addressesIn(await page.clone().text());

	await cache.put(shellAddress, page);

	const further = await Promise.all(
		named.map(async function keep(address) {
			const response = await fetchFresh(address);
			const names = isStylesheet(address) ? addressesIn(await response.clone().text()) : [];

			await cache.put(address, response);

			return names;
		}),
	);

	await Promise.all(
		[...new Set(further.flat())].map(async function keep(address) {
			await cache.put(address, await fetchFresh(address));
		}),
	);
}

/**
 * Clear the places older versions of the app were kept in, and take over the pages already open.
 */
async function takeOver(): Promise<void> {
	const names = await caches.keys();

	await Promise.all(
		names
			.filter(function isOld(name) {
				return name.startsWith(cachePrefix) && name !== cacheName;
			})
			.map(async function clear(name) {
				await caches.delete(name);
			}),
	);

	await self.clients.claim();
}

/**
 * Answer a request from what was kept, or from the network when it was not.
 *
 * @param request - The request.
 * @param plan - What was decided for it.
 * @returns The answer.
 */
async function answer(request: Request, plan: Exclude<Plan, { readonly kind: "network" }>): Promise<Response> {
	const cache = await caches.open(cacheName);
	const kept = (await cache.match(plan.address)) ?? (plan.kind === "shell" ? await cache.match(shellAddress) : undefined);

	if (kept) {
		return kept;
	}

	const response = await fetch(request);

	if (plan.kind === "kept" && plan.keep && response.ok) {
		await cache.put(plan.address, response.clone());
	}

	return response;
}

/**
 * Take the person to a place in the app: in a window that is already open when there is one, in a new one otherwise.
 *
 * @param path - Where to go.
 */
async function openAt(path: string): Promise<void> {
	const [open] = await self.clients.matchAll({ type: "window" });

	if (open) {
		try {
			await open.focus();
			await open.navigate(path);

			return;
		} catch {
			// A window that will not be led there is left alone, and a new one opens.
		}
	}

	await self.clients.openWindow(path);
}

self.addEventListener("push", function onPush(event) {
	const notice = noticeFrom(event.data?.text());

	if (notice) {
		event.waitUntil(
			self.registration.showNotification(notice.title, {
				body: notice.body,
				tag: notice.tag,
				icon: noticeIcon,
				badge: noticeIcon,
				data: notice.path,
			}),
		);
	}
});

self.addEventListener("notificationclick", function onPress(event) {
	const path: unknown = event.notification.data;

	event.notification.close();
	event.waitUntil(openAt(typeof path === "string" ? path : shellAddress));
});

self.addEventListener("install", function onInstall(event) {
	// A new version takes over as soon as it is whole, instead of waiting for every open page to close.
	event.waitUntil(
		keepApp().then(async function activateNow() {
			await self.skipWaiting();
		}),
	);
});

self.addEventListener("activate", function onActivate(event) {
	event.waitUntil(takeOver());
});

self.addEventListener("fetch", function onFetch(event) {
	const plan = planFor({ method: event.request.method, mode: event.request.mode, url: event.request.url, origin: self.location.origin });

	if (plan.kind !== "network") {
		event.respondWith(answer(event.request, plan));
	}
});
