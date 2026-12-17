import "server-only";

import { cookies, headers } from "next/headers";
import { isLocale, type Locale } from "@/lib/i18n/dictionaries";

/**
 * User-selectable colour scheme. `system` defers to `prefers-color-scheme`.
 */
export type ThemePreference = "system" | "light" | "dark";

/**
 * Cookie names. Kept here so actions and readers cannot drift.
 */
export const COOKIE = {
    locale: "es_locale",
    theme: "es_theme",
    viewerPrefix: "es_viewer_",
} as const;

/**
 * One year, in seconds.
 */
export const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/**
 * Narrows an arbitrary value to a theme preference.
 * @param value - Candidate value.
 * @returns `true` when valid.
 */
export function isThemePreference(value: unknown): value is ThemePreference {
    return value === "system" || value === "light" || value === "dark";
}

/**
 * Resolves the UI locale: explicit cookie first, then `Accept-Language`, then English.
 * @returns The active locale.
 */
export async function getLocale(): Promise<Locale> {
    const cookieStore = await cookies();
    const stored = cookieStore.get(COOKIE.locale)?.value;

    if (isLocale(stored)) return stored;

    const acceptLanguage = (await headers()).get("accept-language") ?? "";
    const preferred = acceptLanguage.split(",")[0]?.trim().slice(0, 2).toLowerCase();

    return isLocale(preferred) ? preferred : "en";
}

/**
 * Reads the stored colour-scheme preference.
 * @returns The theme preference (defaults to `system`).
 */
export async function getThemePreference(): Promise<ThemePreference> {
    const stored = (await cookies()).get(COOKIE.theme)?.value;

    return isThemePreference(stored) ? stored : "system";
}

/**
 * Reads which member the current browser acts as within a trip.
 * @param tripId - Trip scope.
 * @returns The member id, or `null` when none was chosen.
 */
export async function getViewerId(tripId: string): Promise<string | null> {
    return (await cookies()).get(COOKIE.viewerPrefix + tripId)?.value ?? null;
}
