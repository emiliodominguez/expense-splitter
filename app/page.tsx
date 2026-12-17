import { Activity, CalendarDays, Plus, Users, Wallet } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { QuickPreferences } from "@/components/preferences/QuickPreferences";
import { Button } from "@/components/ui/Button";
import { EmptyState, Logo, Pill } from "@/components/ui/primitives";
import { TripCover } from "@/components/trip/TripCover";
import { listTrips } from "@/lib/data/queries";
import { getI18n } from "@/lib/i18n/server";
import styles from "./home.module.scss";

/**
 * Home: brand hero + trip list.
 * @returns The page.
 */
export default async function HomePage(): Promise<ReactNode> {
    const [i18n, trips] = await Promise.all([getI18n(), listTrips()]);
    const { t, tp } = i18n;

    return (
        <div className={styles.page}>
            <header className={styles.header}>
                <Logo name={t("app.name")} tagline={t("app.tagline")} />
                <QuickPreferences />
            </header>

            <main className={styles.layout}>
                <section className={styles.hero} aria-labelledby="home-title">
                    <Pill tone="lime" icon={<CalendarDays />} className={styles.eyebrow}>
                        {t("home.eyebrow")}
                    </Pill>
                    <h1 id="home-title" className={styles.title}>
                        {t("home.titleLead")} <mark className={styles.highlight}>{t("home.titleHighlight")}</mark>
                    </h1>
                    <p className={styles.subtitle}>{t("home.subtitle")}</p>
                    <ul className={styles.features}>
                        <li>
                            <Wallet aria-hidden="true" />
                            {t("home.featureSpend")}
                        </li>
                        <li>
                            <Users aria-hidden="true" />
                            {t("home.featureBalance")}
                        </li>
                        <li>
                            <Activity aria-hidden="true" />
                            {t("home.featureActivity")}
                        </li>
                    </ul>
                </section>

                <section className={styles.trips} aria-labelledby="trips-title">
                    <div className={styles.tripsHeader}>
                        <h2 id="trips-title" className={styles.tripsTitle}>
                            {t("home.yourTrips")}
                        </h2>
                        {trips.length ? (
                            <Button href="/trips/new" icon={<Plus />} size="sm">
                                {t("home.newTrip")}
                            </Button>
                        ) : null}
                    </div>

                    {trips.length ? (
                        <ul className={styles.grid}>
                            {trips.map(function renderTrip(trip) {
                                return (
                                    <li key={trip.id}>
                                        <Link href={`/trips/${trip.id}`} className={styles.card}>
                                            <TripCover
                                                trip={trip}
                                                members={trip.members}
                                                status={trip.expenseCount ? t("trip.statusActive") : t("trip.statusNew")}
                                                dates={i18n.dateRange(trip.startDate, trip.endDate)}
                                                size="card"
                                            />
                                            <span className={styles.cardFooter}>
                                                <span className={styles.cardPeople}>{tp("trip.people", trip.members.length)}</span>
                                                <span className={styles.cardTotal}>
                                                    <strong className="tabular">{i18n.money(trip.total, trip.currency)}</strong> {t("home.spent")}
                                                </span>
                                            </span>
                                        </Link>
                                    </li>
                                );
                            })}
                            <li>
                                <Link href="/trips/new" className={styles.newCard}>
                                    <span className={styles.newIcon}>
                                        <Plus size={28} aria-hidden="true" />
                                    </span>
                                    {t("home.newTrip")}
                                </Link>
                            </li>
                        </ul>
                    ) : (
                        <div className={styles.emptyCard}>
                            <EmptyState
                                emoji="🧳"
                                title={t("home.emptyTitle")}
                                body={t("home.emptyBody")}
                                action={
                                    <Button href="/trips/new" icon={<Plus />} size="lg">
                                        {t("home.newTrip")}
                                    </Button>
                                }
                            />
                        </div>
                    )}
                </section>
            </main>
        </div>
    );
}
