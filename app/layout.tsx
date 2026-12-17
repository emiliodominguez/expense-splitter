import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { OfflineBanner } from "@/components/pwa/OfflineBanner";
import { ServiceWorker } from "@/components/pwa/ServiceWorker";
import { I18nProvider } from "@/lib/i18n/client";
import { getI18n } from "@/lib/i18n/server";
import { getThemePreference } from "@/lib/preferences";
import "../styles/globals.scss";

/**
 * Display + text face. Variable font, so one file covers 400–800.
 */
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-jakarta", display: "swap" });

/**
 * Browser chrome colours per scheme; must match `--bg` in `globals.scss`.
 */
const THEME_COLOR = { light: "#fff6ee", dark: "#13100e" } as const;

/**
 * Builds document metadata in the active locale.
 * @returns Metadata.
 */
export async function generateMetadata(): Promise<Metadata> {
    const { t } = await getI18n();

    return {
        title: { default: `${t("app.name")} · ${t("app.tagline")}`, template: `%s · ${t("app.name")}` },
        description: t("app.description"),
        applicationName: t("app.name"),
        appleWebApp: { capable: true, title: t("app.name"), statusBarStyle: "default" },
        formatDetection: { telephone: false },
    };
}

/**
 * Viewport settings. An explicit theme pins the browser chrome colour; `system` follows the OS.
 * @returns Viewport.
 */
export async function generateViewport(): Promise<Viewport> {
    const theme = await getThemePreference();
    const themeColor =
        theme === "system"
            ? [
                  { media: "(prefers-color-scheme: light)", color: THEME_COLOR.light },
                  { media: "(prefers-color-scheme: dark)", color: THEME_COLOR.dark },
              ]
            : THEME_COLOR[theme];

    return { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor };
}

/**
 * Root layout: fonts, theme attribute, i18n context and service worker registration.
 * @param props - Layout props.
 * @param props.children - Page tree.
 * @returns The document.
 */
export default async function RootLayout(props: Readonly<{ children: ReactNode }>): Promise<ReactNode> {
    const [{ locale }, theme] = await Promise.all([getI18n(), getThemePreference()]);

    return (
        <html lang={locale} data-theme={theme} className={jakarta.variable}>
            <body>
                <I18nProvider locale={locale}>
                    {props.children}
                    <OfflineBanner />
                </I18nProvider>
                <ServiceWorker />
            </body>
        </html>
    );
}
