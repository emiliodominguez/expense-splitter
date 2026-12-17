"use client";

import { useEffect } from "react";

/**
 * Registers `/sw.js` in production builds. Skipped in development so HMR and fresh server
 * responses are never shadowed by a cache.
 *
 * @returns Nothing (side-effect only).
 */
export function ServiceWorker(): null {
    useEffect(function register() {
        if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

        navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(function report(error: unknown) {
            console.warn("Service worker registration failed", error);
        });
    }, []);

    return null;
}
