import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { BalanceCard } from "@/components/trip/BalanceCard";
import { TripCover } from "@/components/trip/TripCover";
import { ActivityList, CategoryBars, SpendCard } from "@/components/trip/widgets";
import { Button } from "@/components/ui/Button";
import { SectionHeader } from "@/components/ui/primitives";
import { getTripContext } from "@/lib/data/trip-context";
import { getI18n } from "@/lib/i18n/server";
import styles from "./overview.module.scss";

/**
 * Trip overview: cover, personal balance, spend vs budget, recent activity, categories.
 * @param props - Route props.
 * @param props.params - Route params.
 * @returns The page.
 */
export default async function TripOverviewPage(props: { params: Promise<{ tripId: string }> }): Promise<ReactNode> {
    const { tripId } = await props.params;
    const [context, i18n] = await Promise.all([getTripContext(tripId), getI18n()]);
    const { t } = i18n;
    const base = `/trips/${tripId}`;
    const status = context.summary.isSettled ? t("trip.statusSettled") : context.expenses.length ? t("trip.statusActive") : t("trip.statusNew");

    return (
        <div className={styles.grid}>
            <div className={styles.cover}>
                <TripCover trip={context.trip} members={context.members} status={status} dates={i18n.dateRange(context.trip.startDate, context.trip.endDate)} />
            </div>

            <div className={styles.balance}>
                <BalanceCard context={context} i18n={i18n} />
            </div>

            <div className={styles.cta}>
                <Button href={`${base}/expenses/new`} icon={<Plus />} size="lg" block>
                    {t("nav.addExpense")}
                </Button>
            </div>

            <div className={styles.spend}>
                <SpendCard context={context} i18n={i18n} />
            </div>

            <section className={`${styles.panel} ${styles.activity}`} aria-labelledby="activity-title">
                <SectionHeader
                    id="activity-title"
                    title={t("overview.recentActivity")}
                    action={context.expenses.length ? { href: `${base}/expenses`, label: t("common.seeAll") } : undefined}
                />
                <ActivityList context={context} i18n={i18n} limit={7} />
            </section>

            <section className={`${styles.panel} ${styles.categories}`} aria-labelledby="categories-title">
                <SectionHeader id="categories-title" title={t("overview.categories")} />
                <CategoryBars context={context} i18n={i18n} />
            </section>
        </div>
    );
}
