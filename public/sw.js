/**
 * Splitter service worker.
 *
 * - Hashed build assets, icons and fonts: cache-first (immutable).
 * - Page navigations: network-first; the last successful copy of each page is kept so
 *   recently opened trips stay readable offline. Falls back to `/offline`.
 * - RSC payloads, server actions (POST) and cross-origin requests: untouched.
 */

const VERSION = "v1";
const STATIC_CACHE = `splitter-static-${VERSION}`;
const PAGE_CACHE = `splitter-pages-${VERSION}`;
const OFFLINE_URL = "/offline";
const PRECACHE = [OFFLINE_URL, "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", function onInstall(event) {
    event.waitUntil(
        caches
            .open(STATIC_CACHE)
            .then(function precache(cache) {
                return cache.addAll(PRECACHE);
            })
            .then(function activateNow() {
                return self.skipWaiting();
            }),
    );
});

self.addEventListener("activate", function onActivate(event) {
    event.waitUntil(
        caches
            .keys()
            .then(function purge(keys) {
                return Promise.all(
                    keys
                        .filter(function isStale(key) {
                            return key.startsWith("splitter-") && key !== STATIC_CACHE && key !== PAGE_CACHE;
                        })
                        .map(function remove(key) {
                            return caches.delete(key);
                        }),
                );
            })
            .then(function claim() {
                return self.clients.claim();
            }),
    );
});

/**
 * Whether a request targets an immutable static asset.
 * @param {URL} url - Request URL.
 * @returns {boolean} `true` for cache-first assets.
 */
function isStaticAsset(url) {
    return url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/");
}

/**
 * Whether a request is a React Server Component payload (client navigation / refresh).
 * @param {Request} request - Incoming request.
 * @returns {boolean} `true` for RSC requests.
 */
function isRscRequest(request) {
    return request.headers.get("RSC") === "1" || new URL(request.url).searchParams.has("_rsc");
}

/**
 * Cache-first strategy.
 * @param {Request} request - Incoming request.
 * @returns {Promise<Response>} Cached or fetched response.
 */
async function cacheFirst(request) {
    const cached = await caches.match(request);

    if (cached) return cached;

    const response = await fetch(request);

    if (response.ok) {
        const cache = await caches.open(STATIC_CACHE);

        cache.put(request, response.clone());
    }

    return response;
}

/**
 * Network-first strategy for HTML navigations.
 * @param {Request} request - Navigation request.
 * @returns {Promise<Response>} Fresh, cached or offline response.
 */
async function networkFirst(request) {
    try {
        const response = await fetch(request);

        if (response.ok && response.type === "basic") {
            const cache = await caches.open(PAGE_CACHE);

            cache.put(request, response.clone());
        }

        return response;
    } catch {
        const cached = await caches.match(request);

        return cached || (await caches.match(OFFLINE_URL)) || Response.error();
    }
}

self.addEventListener("fetch", function onFetch(event) {
    const { request } = event;

    if (request.method !== "GET") return;

    const url = new URL(request.url);

    if (url.origin !== self.location.origin || isRscRequest(request)) return;

    if (isStaticAsset(url)) {
        event.respondWith(cacheFirst(request));
        return;
    }

    if (request.mode === "navigate") {
        event.respondWith(networkFirst(request));
    }
});
