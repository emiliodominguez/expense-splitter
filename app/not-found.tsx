import type { ReactNode } from "react";
import { EmptyState } from "@/components/ui/primitives";
import { Button } from "@/components/ui/Button";
import { getI18n } from "@/lib/i18n/server";
import styles from "./status.module.scss";

/**
 * 404 page.
 * @returns The page.
 */
export default async function NotFound(): Promise<ReactNode> {
    const { t } = await getI18n();

    return (
        <main className={styles.page}>
            <div className={styles.card}>
                <EmptyState emoji="🧭" title={t("common.notFoundTitle")} body={t("common.notFoundBody")} action={<Button href="/">{t("common.goHome")}</Button>} />
            </div>
        </main>
    );
}
