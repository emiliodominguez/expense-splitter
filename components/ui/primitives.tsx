import {
    BedDouble,
    CarTaxiFront,
    ShoppingBag,
    ShoppingCart,
    Sparkles,
    Utensils,
    Waves,
    type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { initialsOf } from "@/lib/domain/appearance";
import { CATEGORIES, type CategoryId } from "@/lib/domain/categories";
import styles from "./primitives.module.scss";

/**
 * Lucide icon per category.
 */
export const CATEGORY_ICONS: Record<CategoryId, LucideIcon> = {
    food: Utensils,
    transport: CarTaxiFront,
    stay: BedDouble,
    activities: Waves,
    groceries: ShoppingCart,
    shopping: ShoppingBag,
    other: Sparkles,
};

/**
 * Props for {@link Avatar}.
 */
interface AvatarProps {
    /** Display name (initials are derived from it). */
    name: string;
    /** Colour slot. */
    tone: number;
    /** Pixel size. Defaults to 40. */
    size?: number;
    /** Optional status badge in the corner. */
    badge?: "in" | "out";
    /** Render the name for assistive tech (off when a visible label sits next to it). */
    labelled?: boolean;
}

/**
 * Initials avatar with a stable colour slot.
 * @param props - Avatar props.
 * @returns The avatar element.
 */
export function Avatar(props: AvatarProps): ReactNode {
    const size = props.size ?? 40;

    return (
        <span
            className={styles.avatar}
            data-tone={props.tone}
            style={{ "--size": `${size}px` } as CSSProperties}
            role={props.labelled ? "img" : undefined}
            aria-label={props.labelled ? props.name : undefined}
            aria-hidden={props.labelled ? undefined : true}
        >
            {initialsOf(props.name)}
            {props.badge ? <span className={styles.avatarBadge} data-kind={props.badge} /> : null}
        </span>
    );
}

/**
 * Props for {@link AvatarStack}.
 */
interface AvatarStackProps {
    /** Members to show. */
    members: Array<{ id: string; name: string; tone: number }>;
    /** Avatar size. */
    size?: number;
    /** Max avatars before collapsing into `+N`. */
    max?: number;
}

/**
 * Overlapping avatar row, as on the trip cover.
 * @param props - Stack props.
 * @returns The stack element.
 */
export function AvatarStack(props: AvatarStackProps): ReactNode {
    const max = props.max ?? 5;
    const visible = props.members.slice(0, max);
    const hidden = props.members.length - visible.length;
    const label = props.members
        .map(function toName(member) {
            return member.name;
        })
        .join(", ");

    return (
        <span className={styles.stack} role="img" aria-label={label} style={{ "--size": `${props.size ?? 32}px` } as CSSProperties}>
            {visible.map(function renderAvatar(member) {
                return <Avatar key={member.id} name={member.name} tone={member.tone} size={props.size ?? 32} />;
            })}
            {hidden > 0 ? <span className={styles.stackMore}>+{hidden}</span> : null}
        </span>
    );
}

/**
 * Props for {@link Pill}.
 */
interface PillProps {
    /** Colour treatment. */
    tone?: "lime" | "primary" | "soft" | "neutral" | "night" | "positive" | "negative";
    /** Leading icon. */
    icon?: ReactNode;
    /** Smaller, uppercase variant. */
    small?: boolean;
    /** Extra class names. */
    className?: string;
    /** Content. */
    children: ReactNode;
}

/**
 * Rounded label chip (e.g. "On budget", "Debt minimizer on").
 * @param props - Pill props.
 * @returns The pill element.
 */
export function Pill(props: PillProps): ReactNode {
    return (
        <span className={[styles.pill, props.small ? styles.pillSmall : "", props.className ?? ""].join(" ")} data-tone={props.tone ?? "neutral"}>
            {props.icon ? (
                <span className={styles.pillIcon} aria-hidden="true">
                    {props.icon}
                </span>
            ) : null}
            {props.children}
        </span>
    );
}

/**
 * Props for {@link CategoryIcon}.
 */
interface CategoryIconProps {
    /** Category to render. */
    category: CategoryId;
    /** Tile size in pixels. Defaults to 44. */
    size?: number;
}

/**
 * Tinted icon tile for a category. Decorative: the category name is always rendered as text nearby.
 * @param props - Icon props.
 * @returns The tile element.
 */
export function CategoryIcon(props: CategoryIconProps): ReactNode {
    const Icon = CATEGORY_ICONS[props.category];
    const meta = CATEGORIES[props.category];
    const size = props.size ?? 44;

    return (
        <span
            className={styles.categoryIcon}
            aria-hidden="true"
            style={{ "--size": `${size}px`, "--accent": meta.color, "--tint": meta.tint } as CSSProperties}
        >
            <Icon size={Math.round(size * 0.46)} strokeWidth={2.2} />
        </span>
    );
}

/**
 * Props for {@link EmptyState}.
 */
interface EmptyStateProps {
    /** Big decorative glyph. */
    emoji: string;
    /** Headline. */
    title: string;
    /** Supporting copy. */
    body?: string;
    /** Optional call to action. */
    action?: ReactNode;
}

/**
 * Friendly placeholder for empty lists.
 * @param props - Empty state props.
 * @returns The element.
 */
export function EmptyState(props: EmptyStateProps): ReactNode {
    return (
        <div className={styles.empty}>
            <span className={styles.emptyEmoji} aria-hidden="true">
                {props.emoji}
            </span>
            <h3 className={styles.emptyTitle}>{props.title}</h3>
            {props.body ? <p className={styles.emptyBody}>{props.body}</p> : null}
            {props.action}
        </div>
    );
}

/**
 * Props for {@link SectionHeader}.
 */
interface SectionHeaderProps {
    /** Heading text. */
    title: string;
    /** Optional link on the right. */
    action?: { href: string; label: string };
    /** Optional trailing content (replaces `action`). */
    aside?: ReactNode;
    /** Heading id for `aria-labelledby`. */
    id?: string;
}

/**
 * Uppercase section heading with an optional "See all" link.
 * @param props - Header props.
 * @returns The header element.
 */
export function SectionHeader(props: SectionHeaderProps): ReactNode {
    return (
        <div className={styles.sectionHeader}>
            <h2 id={props.id} className={styles.sectionTitle}>
                {props.title}
            </h2>
            {props.aside ??
                (props.action ? (
                    <Link href={props.action.href} className={styles.sectionAction}>
                        {props.action.label} ›
                    </Link>
                ) : null)}
        </div>
    );
}

/**
 * Brand mark: rounded orange tile with a split-coin glyph.
 * @param props - Mark props.
 * @param props.size - Pixel size.
 * @returns The SVG element.
 */
export function LogoMark(props: { size?: number }): ReactNode {
    const size = props.size ?? 40;

    return (
        <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className={styles.logoMark}>
            <rect width="64" height="64" rx="18" fill="var(--primary)" />
            <circle cx="32" cy="32" r="17" fill="#fff" />
            <path d="M32 15a17 17 0 0 1 0 34Z" fill="var(--lime)" />
            <path d="M32 13v38" stroke="var(--primary)" strokeWidth="4" strokeLinecap="round" />
        </svg>
    );
}

/**
 * Brand lock-up: mark + wordmark + tagline.
 * @param props - Logo props.
 * @param props.name - Wordmark text.
 * @param props.tagline - Optional tagline shown after a divider.
 * @param props.compact - Hide the tagline.
 * @returns The logo element.
 */
export function Logo(props: { name: string; tagline?: string; compact?: boolean }): ReactNode {
    return (
        <span className={styles.logo}>
            <LogoMark size={props.compact ? 34 : 44} />
            <span className={styles.logoName} data-compact={props.compact || undefined}>
                {props.name}
            </span>
            {props.tagline && !props.compact ? <span className={styles.logoTagline}>{props.tagline}</span> : null}
        </span>
    );
}
