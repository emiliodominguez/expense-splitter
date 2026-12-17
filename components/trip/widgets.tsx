import { ArrowRight, Banknote } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import type { TripContext } from "@/lib/data/trip-context";
import type { BudgetStatus, TripExpense } from "@/lib/domain/summary";
import type { MessageKey } from "@/lib/i18n/dictionaries";
import type { Translator } from "@/lib/i18n/translator";
import { CategoryIcon, Pill } from "@/components/ui/primitives";
import styles from "./widgets.module.scss";

/**
 * Shared props for trip widgets.
 */
interface WidgetProps {
    /** Trip context. */
    context: TripContext;
    /** Translator. */
    i18n: Translator;
}

/**
 * Pill tone and label per budget status.
 */
const BUDGET_PILL: Record<Exclude<BudgetStatus, "none">, { tone: "lime" | "soft" | "negative"; label: MessageKey }> = {
    "on-track": { tone: "lime", label: "budget.onTrack" },
    close: { tone: "soft", label: "budget.close" },
    over: { tone: "negative", label: "budget.over" },
};

/**
 * Total trip spend with budget progress.
 * @param props - Widget props.
 * @returns The card.
 */
export function SpendCard(props: WidgetProps): ReactNode {
    const { context, i18n } = props;
    const { summary, trip } = context;
    const pill = summary.budgetStatus === "none" ? null : BUDGET_PILL[summary.budgetStatus];

    return (
        <section className={styles.card} aria-labelledby="spend-title">
            <div className={styles.spendRow}>
                <span className={styles.spendIcon} aria-hidden="true">
                    <Banknote size={24} />
                </span>
                <div className={styles.spendText}>
                    <h2 id="spend-title" className={styles.eyebrow}>
                        {i18n.t("overview.totalSpend")}
                    </h2>
                    <p className={`${styles.spendAmount} tabular`}>{i18n.money(summary.total, trip.currency)}</p>
                </div>
                <div className={styles.spendAside}>
                    {pill ? <Pill tone={pill.tone}>{i18n.t(pill.label)}</Pill> : null}
                    <span className={styles.muted}>
                        {trip.budget ? i18n.t("overview.cap", { amount: i18n.money(trip.budget, trip.currency) }) : i18n.t("overview.noCap")}
                    </span>
                </div>
            </div>
            {trip.budget ? (
                <div
                    className={styles.progress}
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(summary.budgetRatio * 100)}
                    aria-label={i18n.t("budget.used", { percent: i18n.percent(summary.budgetRatio) })}
                    data-status={summary.budgetStatus}
                >
                    <span style={{ width: `${Math.min(100, summary.budgetRatio * 100)}%` }} />
                </div>
            ) : null}
            {context.members.length ? (
                <p className={styles.muted}>{i18n.t("overview.perPerson", { amount: i18n.money(summary.perPerson, trip.currency) })}</p>
            ) : null}
        </section>
    );
}

/**
 * Props for {@link ActivityList}.
 */
interface ActivityListProps extends WidgetProps {
    /** Max items. */
    limit?: number;
}

/**
 * Newest-first feed of expenses and settlements.
 * @param props - List props.
 * @returns The list.
 */
export function ActivityList(props: ActivityListProps): ReactNode {
    const { context, i18n } = props;
    const items = context.summary.activity.slice(0, props.limit ?? 6);
    const currency = context.trip.currency;

    /**
     * Resolves a member's display name.
     * @param memberId - Member id.
     * @returns Name, or "?" if the member vanished.
     */
    function nameOf(memberId: string): string {
        return context.memberById.get(memberId)?.name ?? "?";
    }

    if (!items.length) return <p className={styles.empty}>{i18n.t("overview.noActivity")}</p>;

    return (
        <ul className={styles.activity}>
            {items.map(function renderItem(item) {
                if (item.kind === "settlement") {
                    const settlement = item.settlement;

                    return (
                        <li key={`s-${settlement.id}`} className={styles.activityItem}>
                            <span className={styles.settleIcon} aria-hidden="true">
                                <ArrowRight size={20} />
                            </span>
                            <span className={styles.activityText}>
                                <span className={styles.activityTitle}>
                                    {i18n.t("activity.settled", { from: nameOf(settlement.fromMemberId), to: nameOf(settlement.toMemberId) })}
                                </span>
                                <span className={styles.activityMeta}>{i18n.relative(settlement.createdAt)}</span>
                            </span>
                            <span className={`${styles.activityAmount} ${styles.positive} tabular`}>{i18n.money(settlement.amount, currency)}</span>
                        </li>
                    );
                }

                return (
                    <li key={`e-${item.expense.id}`}>
                        <Link href={`/trips/${context.trip.id}/expenses/${item.expense.id}`} className={styles.activityItem}>
                            <CategoryIcon category={item.expense.category} size={42} />
                            <span className={styles.activityText}>
                                <span className={styles.activityTitle}>{item.expense.title}</span>
                                <span className={styles.activityMeta}>
                                    {i18n.t("activity.paidFor", { name: nameOf(item.expense.paidById) })} · {i18n.relative(item.expense.createdAt)}
                                </span>
                            </span>
                            <span className={`${styles.activityAmount} tabular`}>{i18n.money(item.expense.amount, currency)}</span>
                        </Link>
                    </li>
                );
            })}
        </ul>
    );
}

/**
 * Ranked category breakdown: single-hue horizontal bars with direct labels (identity is
 * carried by the label + icon, never by colour alone).
 *
 * @param props - Widget props.
 * @returns The chart.
 */
export function CategoryBars(props: WidgetProps): ReactNode {
    const { context, i18n } = props;
    const { byCategory, total } = context.summary;
    const max = byCategory[0]?.amount ?? 0;

    if (!byCategory.length) return <p className={styles.empty}>{i18n.t("overview.noActivity")}</p>;

    return (
        <ul className={styles.bars}>
            {byCategory.map(function renderBar(entry) {
                const share = total ? entry.amount / total : 0;
                const label = i18n.t(`category.${entry.category}` as MessageKey);

                return (
                    <li key={entry.category} className={styles.bar} title={`${label}: ${i18n.money(entry.amount, context.trip.currency)} (${i18n.percent(share)})`}>
                        <CategoryIcon category={entry.category} size={36} />
                        <div className={styles.barBody}>
                            <div className={styles.barLabels}>
                                <span className={styles.barName}>{label}</span>
                                <span className={`${styles.barValue} tabular`}>
                                    {i18n.money(entry.amount, context.trip.currency)}
                                    <span className={styles.barPercent}>{i18n.percent(share)}</span>
                                </span>
                            </div>
                            <span className={styles.barTrack} aria-hidden="true">
                                <span className={styles.barFill} style={{ "--fill": `${max ? (entry.amount / max) * 100 : 0}%` } as CSSProperties} />
                            </span>
                        </div>
                    </li>
                );
            })}
        </ul>
    );
}

/**
 * Computes the viewer's stake in an expense: positive when they lent, negative when they owe.
 * @param expense - Expense.
 * @param viewerId - Viewer member id.
 * @returns Net effect in minor units, or `null` when the viewer is not involved.
 */
export function viewerImpact(expense: TripExpense, viewerId: string): number | null {
    const share =
        expense.shares.find(function isViewer(candidate) {
            return candidate.memberId === viewerId;
        })?.amount ?? 0;
    const paid = expense.paidById === viewerId ? expense.amount : 0;

    if (!share && !paid) return null;

    return paid - share;
}
