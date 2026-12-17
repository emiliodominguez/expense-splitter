"use client";

import { WifiOff } from "lucide-react";
import { useOffline } from "next/offline";
import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n/client";
import styles from "./OfflineBanner.module.scss";

/**
 * Floating notice shown while Next.js reports the app as offline. Pending navigations and
 * Server Actions are retried automatically on reconnect (`experimental.useOffline`).
 *
 * @returns The banner, or nothing while online.
 */
export function OfflineBanner(): ReactNode {
    const isOffline = useOffline();
    const { t } = useI18n();

    if (!isOffline) return null;

    return (
        <div className={styles.banner} role="status">
            <WifiOff size={16} aria-hidden="true" />
            {t("offline.title")}
        </div>
    );
}
