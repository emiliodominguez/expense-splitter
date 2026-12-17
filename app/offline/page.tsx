import { RotateCw } from "lucide-react";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/ui/primitives";
import { Button } from "@/components/ui/Button";
import { getI18n } from "@/lib/i18n/server";
import styles from "../status.module.scss";

/**
 * Offline page metadata.
 * @returns Metadata.
 */
export async function generateMetadata(): Promise<Metadata> {
    const { t } = await getI18n();

    return { title: t("offline.title") };
}

/**
 * Fallback served by the service worker when a page is requested without connectivity.
 * @returns The page.
 */
export default async function OfflinePage(): Promise<ReactNode> {
    const { t } = await getI18n();

    return (
        <main className={styles.page}>
            <div className={styles.card}>
                <EmptyState
                    emoji="📡"
                    title={t("offline.title")}
                    body={t("offline.body")}
                    action={
                        <Button href="/" icon={<RotateCw />}>
                            {t("offline.retry")}
                        </Button>
                    }
                />
            </div>
        </main>
    );
}
