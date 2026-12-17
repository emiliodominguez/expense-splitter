import { Plus } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { TripListItem } from "@/lib/data/queries";
import type { TripInfo, TripMember } from "@/lib/domain/summary";
import { getI18n } from "@/lib/i18n/server";
import { Button } from "@/components/ui/Button";
import { Avatar, Logo, LogoMark } from "@/components/ui/primitives";
import { SidebarNav, TabBar } from "./NavLinks";
import styles from "./TripShell.module.scss";

/**
 * Props for {@link TripShell}.
 */
interface TripShellProps {
    /** Current trip. */
    trip: TripInfo;
    /** Member this device acts as, if chosen. */
    viewer: TripMember | null;
    /** All trips, for the switcher. */
    trips: TripListItem[];
    /** Page content. */
    children: ReactNode;
}

/**
 * Responsive application frame for trip pages: a sticky sidebar from `lg` up, and a compact
 * header + floating tab bar below it.
 *
 * @param props - Shell props.
 * @returns The shell element.
 */
export async function TripShell(props: TripShellProps): Promise<ReactNode> {
    const { t } = await getI18n();
    const base = `/trips/${props.trip.id}`;
    const otherTrips = props.trips.filter(function isOther(trip) {
        return trip.id !== props.trip.id;
    });

    return (
        <div className={styles.shell}>
            <aside className={styles.sidebar}>
                <Link href="/" className={styles.brand} aria-label={t("nav.allTrips")}>
                    <Logo name={t("app.name")} compact />
                </Link>

                <div className={styles.current} data-cover={props.trip.cover}>
                    <span className={styles.currentEmoji} aria-hidden="true">
                        {props.trip.emoji}
                    </span>
                    <span className={styles.currentName}>{props.trip.name}</span>
                </div>

                <SidebarNav tripId={props.trip.id} />

                <Button href={`${base}/expenses/new`} icon={<Plus />} block>
                    {t("nav.addExpense")}
                </Button>

                {otherTrips.length ? (
                    <div className={styles.switcher}>
                        <p className={styles.switcherTitle}>{t("nav.switchTrip")}</p>
                        {otherTrips.slice(0, 5).map(function renderTrip(trip) {
                            return (
                                <Link key={trip.id} href={`/trips/${trip.id}`} className={styles.switcherLink}>
                                    <span className={styles.switcherEmoji} data-cover={trip.cover} aria-hidden="true">
                                        {trip.emoji}
                                    </span>
                                    <span className={styles.switcherName}>{trip.name}</span>
                                </Link>
                            );
                        })}
                    </div>
                ) : null}

                <div className={styles.sidebarFooter}>
                    <Link href="/" className={styles.footerLink}>
                        ← {t("nav.allTrips")}
                    </Link>
                    {props.viewer ? (
                        <Link href={`${base}/settings`} className={styles.viewer}>
                            <Avatar name={props.viewer.name} tone={props.viewer.tone} size={34} />
                            <span>{props.viewer.name}</span>
                        </Link>
                    ) : null}
                </div>
            </aside>

            <div className={styles.main}>
                <header className={styles.mobileHeader}>
                    <Link href="/" className={styles.mobileBrand} aria-label={t("nav.allTrips")}>
                        <LogoMark size={36} />
                    </Link>
                    <span className={styles.mobileTitle}>
                        <span aria-hidden="true">{props.trip.emoji}</span> {props.trip.name}
                    </span>
                    <Link href={`${base}/settings`} className={styles.mobileViewer} aria-label={t("nav.settings")}>
                        {props.viewer ? <Avatar name={props.viewer.name} tone={props.viewer.tone} size={38} /> : <span className={styles.mobileViewerEmpty}>?</span>}
                    </Link>
                </header>
                <main className={styles.content}>{props.children}</main>
            </div>

            <TabBar tripId={props.trip.id} />
        </div>
    );
}
