"use client";

import { Luggage, Plus, Receipt, Scale, Settings, Sparkles, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n/dictionaries";
import styles from "./NavLinks.module.scss";

/**
 * A navigation destination inside a trip.
 */
interface NavItem {
    /** Path segment after `/trips/:id` (empty for the overview). */
    segment: string;
    /** Label key. */
    label: MessageKey;
    /** Icon. */
    icon: LucideIcon;
}

/**
 * Primary trip sections (bottom tab bar on mobile).
 */
const PRIMARY: NavItem[] = [
    { segment: "", label: "nav.trip", icon: Luggage },
    { segment: "expenses", label: "nav.expenses", icon: Receipt },
    { segment: "balances", label: "nav.balances", icon: Scale },
    { segment: "wrap-up", label: "nav.wrapUp", icon: Sparkles },
];

/**
 * Settings lives in the sidebar on desktop and behind the avatar on mobile.
 */
const SETTINGS: NavItem = { segment: "settings", label: "nav.settings", icon: Settings };

/**
 * Props for the nav components.
 */
interface NavProps {
    /** Trip being navigated. */
    tripId: string;
}

/**
 * Decides whether a nav item matches the current path.
 * @param pathname - Current path.
 * @param base - Trip base path.
 * @param segment - Item segment.
 * @returns `true` when active.
 */
function isActive(pathname: string, base: string, segment: string): boolean {
    if (!segment) return pathname === base;

    return pathname === `${base}/${segment}` || pathname.startsWith(`${base}/${segment}/`);
}

/**
 * Vertical navigation for the desktop sidebar.
 * @param props - Nav props.
 * @returns The nav element.
 */
export function SidebarNav(props: NavProps): ReactNode {
    const pathname = usePathname();
    const { t } = useI18n();
    const base = `/trips/${props.tripId}`;

    return (
        <nav aria-label={t("nav.main")} className={styles.sidebarNav}>
            {[...PRIMARY, SETTINGS].map(function renderItem(item) {
                const active = isActive(pathname, base, item.segment);
                const Icon = item.icon;

                return (
                    <Link
                        key={item.segment}
                        href={item.segment ? `${base}/${item.segment}` : base}
                        className={styles.sidebarLink}
                        aria-current={active ? "page" : undefined}
                    >
                        <Icon size={20} strokeWidth={2.1} aria-hidden="true" />
                        {t(item.label)}
                    </Link>
                );
            })}
        </nav>
    );
}

/**
 * Bottom tab bar plus floating "add expense" button for phones and tablets.
 * @param props - Nav props.
 * @returns The tab bar element.
 */
export function TabBar(props: NavProps): ReactNode {
    const pathname = usePathname();
    const { t } = useI18n();
    const base = `/trips/${props.tripId}`;
    const isEditingExpense = /\/expenses\/(new|[^/]+)$/.test(pathname);

    return (
        <>
            {isEditingExpense ? null : (
                <Link href={`${base}/expenses/new`} className={styles.fab}>
                    <Plus size={26} strokeWidth={2.6} aria-hidden="true" />
                    <span className="visually-hidden">{t("nav.addExpense")}</span>
                </Link>
            )}
            <nav aria-label={t("nav.main")} className={styles.tabBar}>
                {PRIMARY.map(function renderTab(item) {
                    const active = isActive(pathname, base, item.segment);
                    const Icon = item.icon;

                    return (
                        <Link
                            key={item.segment}
                            href={item.segment ? `${base}/${item.segment}` : base}
                            className={styles.tab}
                            aria-current={active ? "page" : undefined}
                        >
                            <Icon size={23} strokeWidth={active ? 2.4 : 1.9} aria-hidden="true" />
                            <span>{t(item.label)}</span>
                        </Link>
                    );
                })}
            </nav>
        </>
    );
}
