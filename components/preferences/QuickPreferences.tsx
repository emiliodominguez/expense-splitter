import { Languages, Monitor, Moon, Sun } from "lucide-react";
import type { ReactNode } from "react";
import { setLocale, setTheme } from "@/lib/actions/preferences";
import { getI18n } from "@/lib/i18n/server";
import { getThemePreference, type ThemePreference } from "@/lib/preferences";
import { Button } from "@/components/ui/Button";
import styles from "./QuickPreferences.module.scss";

/**
 * Theme cycle order for the quick toggle.
 */
const NEXT_THEME: Record<ThemePreference, ThemePreference> = { system: "light", light: "dark", dark: "system" };

/**
 * Icon per theme preference.
 */
const THEME_ICON: Record<ThemePreference, ReactNode> = { system: <Monitor />, light: <Sun />, dark: <Moon /> };

/**
 * Compact theme + language toggles. Plain forms, so they work before hydration.
 * @returns The toggles.
 */
export async function QuickPreferences(): Promise<ReactNode> {
    const [{ t, locale }, theme] = await Promise.all([getI18n(), getThemePreference()]);
    const themeLabel = { system: t("settings.themeSystem"), light: t("settings.themeLight"), dark: t("settings.themeDark") }[theme];

    return (
        <div className={styles.group}>
            <form action={setTheme}>
                <input type="hidden" name="theme" value={NEXT_THEME[theme]} />
                <Button type="submit" variant="secondary" size="sm" icon={THEME_ICON[theme]} iconOnly title={`${t("settings.theme")}: ${themeLabel}`}>
                    {`${t("settings.theme")}: ${themeLabel}`}
                </Button>
            </form>
            <form action={setLocale}>
                <input type="hidden" name="locale" value={locale === "en" ? "es" : "en"} />
                <Button type="submit" variant="secondary" size="sm" icon={<Languages />} title={t("settings.language")}>
                    {locale === "en" ? "ES" : "EN"}
                </Button>
            </form>
        </div>
    );
}
