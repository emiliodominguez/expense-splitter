"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { isLocale } from "@/lib/i18n/dictionaries";
import { COOKIE, COOKIE_MAX_AGE, isThemePreference } from "@/lib/preferences";
import { readString } from "./form-state";

/**
 * Persists the UI locale.
 * @param formData - `locale` field.
 */
export async function setLocale(formData: FormData): Promise<void> {
    const locale = readString(formData, "locale");

    if (isLocale(locale)) (await cookies()).set(COOKIE.locale, locale, { maxAge: COOKIE_MAX_AGE, sameSite: "lax", path: "/" });

    revalidatePath("/", "layout");
}

/**
 * Persists the colour-scheme preference.
 * @param formData - `theme` field.
 */
export async function setTheme(formData: FormData): Promise<void> {
    const theme = readString(formData, "theme");

    if (isThemePreference(theme)) (await cookies()).set(COOKIE.theme, theme, { maxAge: COOKIE_MAX_AGE, sameSite: "lax", path: "/" });

    revalidatePath("/", "layout");
}
