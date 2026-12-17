import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PageHeading } from "@/components/shell/PageHeading";
import { TripForm } from "@/components/trip/TripForm";
import { Logo } from "@/components/ui/primitives";
import { createTrip } from "@/lib/actions/trips";
import { getI18n } from "@/lib/i18n/server";
import styles from "../../home.module.scss";

/**
 * Page metadata.
 * @returns Metadata.
 */
export async function generateMetadata(): Promise<Metadata> {
    const { t } = await getI18n();

    return { title: t("newTrip.title") };
}

/**
 * Create-trip page.
 * @returns The page.
 */
export default async function NewTripPage(): Promise<ReactNode> {
    const { t } = await getI18n();

    return (
        <div className={styles.page}>
            <header className={styles.header}>
                <Logo name={t("app.name")} tagline={t("app.tagline")} />
            </header>
            <main>
                <PageHeading title={t("newTrip.title")} subtitle={t("newTrip.subtitle")} back={{ href: "/", label: t("common.back") }} />
                <TripForm
                    mode="create"
                    action={createTrip}
                    initial={{ name: "", emoji: "🏝️", cover: "sunset", currency: "USD", startDate: "", endDate: "", budget: "" }}
                />
            </main>
        </div>
    );
}
