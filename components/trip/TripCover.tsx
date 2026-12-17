import { CalendarDays } from "lucide-react";
import type { ReactNode } from "react";
import type { TripInfo, TripMember } from "@/lib/domain/summary";
import { AvatarStack, Pill } from "@/components/ui/primitives";
import styles from "./TripCover.module.scss";

/**
 * Props for {@link TripCover}.
 */
interface TripCoverProps {
    /** Trip to render. */
    trip: TripInfo;
    /** Members for the avatar stack. */
    members: TripMember[];
    /** Status label in the top pill (e.g. "Current trip"). */
    status: string;
    /** Formatted date range, if any. */
    dates: string | null;
    /** Size variant: `hero` on the overview, `card` in lists. */
    size?: "hero" | "card";
}

/**
 * Illustrated trip cover: theme gradient, sun + wave art, emoji, status, dates and crew.
 * @param props - Cover props.
 * @returns The cover element.
 */
export function TripCover(props: TripCoverProps): ReactNode {
    const size = props.size ?? "hero";

    return (
        <div className={styles.cover} data-cover={props.trip.cover} data-size={size}>
            <svg className={styles.art} viewBox="0 0 400 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
                <circle cx="318" cy="62" r="38" fill="rgba(255,255,255,0.28)" />
                <circle cx="318" cy="62" r="62" fill="rgba(255,255,255,0.10)" />
                <path d="M0 150 C 70 120, 140 175, 210 150 S 340 120, 400 145 V220 H0Z" fill="rgba(255,255,255,0.14)" />
                <path d="M0 178 C 80 155, 150 200, 240 178 S 350 160, 400 176 V220 H0Z" fill="rgba(0,0,0,0.10)" />
            </svg>
            <span className={styles.emoji} aria-hidden="true">
                {props.trip.emoji}
            </span>

            <div className={styles.body}>
                <Pill tone="primary" small>
                    {props.status}
                </Pill>
                <h2 className={styles.name}>{props.trip.name}</h2>
                <div className={styles.meta}>
                    {props.dates ? (
                        <span className={styles.dates}>
                            <CalendarDays size={15} aria-hidden="true" />
                            {props.dates}
                        </span>
                    ) : (
                        <span />
                    )}
                    {props.members.length ? (
                        <span className={styles.crew}>
                            <AvatarStack members={props.members} size={size === "hero" ? 32 : 26} max={size === "hero" ? 6 : 4} />
                        </span>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
