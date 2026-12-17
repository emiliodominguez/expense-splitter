import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { PageHeading } from "@/components/shell/PageHeading";
import { CategoryBars, viewerImpact } from "@/components/trip/widgets";
import { Button } from "@/components/ui/Button";
import { CategoryIcon, EmptyState, SectionHeader } from "@/components/ui/primitives";
import { getTripContext } from "@/lib/data/trip-context";
import { CATEGORY_IDS, isCategoryId, type CategoryId } from "@/lib/domain/categories";
import type { TripExpense } from "@/lib/domain/summary";
import type { MessageKey } from "@/lib/i18n/dictionaries";
import { getI18n } from "@/lib/i18n/server";
import styles from "./expenses.module.scss";

/**
 * Route props.
 */
interface ExpensesPageProps {
    params: Promise<{ tripId: string }>;
    searchParams: Promise<{ category?: string }>;
}

/**
 * Page metadata.
 * @returns Metadata.
 */
export async function generateMetadata(): Promise<Metadata> {
    const { t } = await getI18n();

    return { title: t("expenses.title") };
}

/**
 * Groups expenses by `spentOn`, preserving the (newest-first) input order.
 * @param expenses - Expenses sorted by day desc.
 * @returns Day groups.
 */
function groupByDay(expenses: TripExpense[]): Array<{ day: string; total: number; items: TripExpense[] }> {
    const groups: Array<{ day: string; total: number; items: TripExpense[] }> = [];

    for (const expense of expenses) {
        const last = groups[groups.length - 1];

        if (last && last.day === expense.spentOn) {
            last.items.push(expense);
            last.total += expense.amount;
        } else {
            groups.push({ day: expense.spentOn, total: expense.amount, items: [expense] });
        }
    }

    return groups;
}

/**
 * Expense ledger with category filter, grouped by day; summary rail on desktop.
 * @param props - Route props.
 * @returns The page.
 */
export default async function ExpensesPage(props: ExpensesPageProps): Promise<ReactNode> {
    const [{ tripId }, searchParams] = await Promise.all([props.params, props.searchParams]);
    const [context, i18n] = await Promise.all([getTripContext(tripId), getI18n()]);
    const { t, tp, money } = i18n;
    const currency = context.trip.currency;
    const base = `/trips/${tripId}`;
    const filter: CategoryId | null = isCategoryId(searchParams.category) ? searchParams.category : null;
    const visible = filter
        ? context.expenses.filter(function inCategory(expense) {
              return expense.category === filter;
          })
        : context.expenses;
    const usedCategories = CATEGORY_IDS.filter(function isUsed(category) {
        return context.summary.byCategory.some(function matches(entry) {
            return entry.category === category;
        });
    });
    const average = context.expenses.length ? Math.round(context.summary.total / context.expenses.length) : 0;

    /**
     * Renders the viewer-relative line for an expense.
     * @param expense - Expense.
     * @returns Impact element.
     */
    function renderImpact(expense: TripExpense): ReactNode {
        if (!context.viewer) return null;

        const impact = viewerImpact(expense, context.viewer.id);

        if (impact === null) return <span className={styles.impact}>{t("expenses.notInvolved")}</span>;
        if (impact === 0) return null;

        return (
            <span className={styles.impact} data-sign={impact > 0 ? "in" : "out"}>
                {impact > 0 ? t("expenses.youLent", { amount: money(impact, currency) }) : t("expenses.youBorrowed", { amount: money(-impact, currency) })}
            </span>
        );
    }

    return (
        <>
            <PageHeading
                title={t("expenses.title")}
                subtitle={`${tp("expenses.count", context.expenses.length)} · ${money(context.summary.total, currency)}`}
                actions={
                    <Button href={`${base}/expenses/new`} icon={<Plus />} className={styles.desktopOnly}>
                        {t("nav.addExpense")}
                    </Button>
                }
            />

            <div className={styles.layout}>
                <div className={styles.main}>
                    {usedCategories.length > 1 ? (
                        <nav className={styles.filters} aria-label={t("expenses.filterLabel")}>
                            <Link href={`${base}/expenses`} className={styles.filter} aria-current={filter === null ? "true" : undefined}>
                                {t("expenses.all")}
                            </Link>
                            {usedCategories.map(function renderFilter(category) {
                                return (
                                    <Link
                                        key={category}
                                        href={`${base}/expenses?category=${category}`}
                                        className={styles.filter}
                                        aria-current={filter === category ? "true" : undefined}
                                    >
                                        {t(`category.${category}` as MessageKey)}
                                    </Link>
                                );
                            })}
                        </nav>
                    ) : null}

                    {!context.expenses.length ? (
                        <div className={styles.card}>
                            <EmptyState
                                emoji="🧾"
                                title={t("expenses.emptyTitle")}
                                body={t("expenses.emptyBody")}
                                action={
                                    <Button href={`${base}/expenses/new`} icon={<Plus />}>
                                        {t("nav.addExpense")}
                                    </Button>
                                }
                            />
                        </div>
                    ) : !visible.length ? (
                        <div className={styles.card}>
                            <EmptyState emoji="🔍" title={t("expenses.emptyFiltered")} />
                        </div>
                    ) : (
                        groupByDay(visible).map(function renderDay(group) {
                            return (
                                <section key={group.day} className={styles.day} aria-label={i18n.date(group.day, "weekday")}>
                                    <header className={styles.dayHeader}>
                                        <h2>{i18n.date(group.day, "weekday")}</h2>
                                        <span className="tabular">{money(group.total, currency)}</span>
                                    </header>
                                    <ul className={styles.card}>
                                        {group.items.map(function renderExpense(expense) {
                                            const payer = context.memberById.get(expense.paidById);

                                            return (
                                                <li key={expense.id}>
                                                    <Link href={`${base}/expenses/${expense.id}`} className={styles.row}>
                                                        <CategoryIcon category={expense.category} size={46} />
                                                        <span className={styles.rowText}>
                                                            <span className={styles.rowTitle}>{expense.title}</span>
                                                            <span className={styles.rowMeta}>
                                                                {t("expenses.paidBy", { name: payer?.name ?? "?" })} · {tp("expenses.splitWays", expense.shares.length)}
                                                            </span>
                                                        </span>
                                                        <span className={styles.rowAmounts}>
                                                            <span className={`${styles.rowAmount} tabular`}>{money(expense.amount, currency)}</span>
                                                            {renderImpact(expense)}
                                                        </span>
                                                    </Link>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </section>
                            );
                        })
                    )}
                </div>

                {context.expenses.length ? (
                    <aside className={styles.rail}>
                        <section className={styles.panel} aria-labelledby="summary-title">
                            <SectionHeader id="summary-title" title={t("expenses.summary")} />
                            <dl className={styles.stats}>
                                <div>
                                    <dt>{t("overview.totalSpend")}</dt>
                                    <dd className="tabular">{money(context.summary.total, currency)}</dd>
                                </div>
                                <div>
                                    <dt>{t("expenses.average")}</dt>
                                    <dd className="tabular">{money(average, currency)}</dd>
                                </div>
                                {context.summary.biggestExpense ? (
                                    <div className={styles.statWide}>
                                        <dt>{t("expenses.largest")}</dt>
                                        <dd>
                                            <span className="tabular">{money(context.summary.biggestExpense.amount, currency)}</span>
                                            <small>{context.summary.biggestExpense.title}</small>
                                        </dd>
                                    </div>
                                ) : null}
                            </dl>
                        </section>
                        <section className={styles.panel} aria-labelledby="categories-title">
                            <SectionHeader id="categories-title" title={t("overview.categories")} />
                            <CategoryBars context={context} i18n={i18n} />
                        </section>
                    </aside>
                ) : null}
            </div>
        </>
    );
}
