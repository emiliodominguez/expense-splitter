import type { MetadataRoute } from "next";
import { createTranslator } from "@/lib/i18n/translator";

/**
 * Web app manifest. Kept locale-neutral (English) because it is cached by the OS at install time.
 * @returns The manifest.
 */
export default function manifest(): MetadataRoute.Manifest {
    const { t } = createTranslator("en");

    return {
        id: "/",
        name: `${t("app.name")} — ${t("app.tagline")}`,
        short_name: t("app.name"),
        description: t("app.description"),
        start_url: "/",
        scope: "/",
        display: "standalone",
        display_override: ["window-controls-overlay", "standalone"],
        orientation: "any",
        background_color: "#fff6ee",
        theme_color: "#ff6a1a",
        categories: ["finance", "travel", "productivity"],
        icons: [
            { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
            { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
            { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        shortcuts: [{ name: "New trip", url: "/trips/new", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] }],
    };
}
