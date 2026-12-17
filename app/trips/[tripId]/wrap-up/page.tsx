import { CalendarDays, CircleCheck, Crown, Download, Flame, PartyPopper, Scale, Trophy } from "lucide-react";
import type { Metadata } from "next";
import type { CSSProperties, ReactNode } from "react";
import { PageHeading } from "@/components/shell/PageHeading";
import { ShareButton } from "@/components/trip/ShareButton";
import { CategoryBars } from "@/components/trip/widgets";
import { Button } from "@/components/ui/Button";
import { AvatarStack, CategoryIcon, EmptyState, Pill, SectionHeader } from "@/components/ui/primitives";
import { getTripContext } from "@/lib/data/trip-context";
import type { MessageKey } from "@/lib/i18n/dictionaries";
import { getI18n } from "@/lib/i18n/server";
import styles from "./wrap-up.module.scss";

/**
 * Page metadata.
 * @returns Metadata.
 */
export async function generateMetadata(): Promise<Metadata> {
    const { t } = await getI18n();

    return { title: t("wrap.title") };
}

/**
 * Trip wrap-up: headline tally, highlight stats, spend charts, share and export.
 * @param props - Route props.
 * @param props.params - Route params.
 * @returns The page.
 */
export default async function WrapUpPage(props: { params: Promise<{ tripId: string }> }): Promise<ReactNode> {
    const { tripId } = await props.params;
    const [context, i18n] = await Promise.all([getTripContext(tripId), getI18n()]);
    const { t, tp, money } = i18n;
    const { summary, trip } = context;
    const currency = trip.currency;
    const dates = i18n.dateRange(trip.startDate, trip.endDate);

    if (!context.expenses.length) {
        return (
            <>
                <PageHeading title={t("wrap.title")} />
                <div className={styles.card}>
                    <EmptyState emoji="📸" title={t("wrap.emptyTitle")} body={t("wrap.emptyBody")} />
                </div>
            </>
        );
    }

    const topCategory = summary.byCategory[0];
    const priciestDay = summary.byDay.reduce(function pickMax(max, day) {
        return day.amount > max.amount ? day : max;
    }, summary.byDay[0]);
    const maxDay = priciestDay?.amount ?? 0;
    const topPayer = summary.topPayer ? context.memberById.get(summary.topPayer.memberId) : null;
    const labelEveryDay = summary.byDay.length <= 10;

    return (
        <div className={styles.page}>
            <PageHeading
                title={t("wrap.headline", { name: trip.name })}
                eyebrow={
                    <Pill tone="lime" small icon={summary.isSettled ? <PartyPopper /> : <Scale />}>
                        {summary.isSettled ? t("wrap.mission") : t("wrap.almost")}
                    </Pill>
                }
                subtitle={
                    <span className={styles.subtitle}>
                        {dates ? (
                            <>
                                <CalendarDays size={16} aria-hidden="true" /> {dates} ·{" "}
                            </>
                        ) : null}
                        {tp("trip.people", context.members.length)}
                    </span>
                }
            />

            <div className={styles.grid}>
                {/* ------------------------------------------------ Postcard */}
                <figure className={styles.postcard} data-cover={trip.cover}>
                    <div className={styles.postcardArt}>
                        <span aria-hidden="true">{trip.emoji}</span>
                    </div>
                    <figcaption className={styles.postcardCaption}>
                        <strong>{trip.name}</strong>
                        {dates ? <span>{dates}</span> : null}
                    </figcaption>
                </figure>

                {/* ------------------------------------------------ Tally */}
                <section className={styles.tally} aria-labelledby="tally-title">
                    <div className={styles.tallyTop}>
                        <h2 id="tally-title" className={styles.eyebrow}>
                            {t("wrap.tally")}
                        </h2>
                        {summary.isSettled ? (
                            <Pill tone="lime" icon={<CircleCheck />}>
                                {t("wrap.allSettled")}
                            </Pill>
                        ) : (
                            <Pill tone="soft">{tp("wrap.pending", summary.transfers.length)}</Pill>
                        )}
                    </div>
                    <p className={`${styles.tallyAmount} tabular`}>{money(summary.total, currency)}</p>
                    <p className={styles.tallyBody}>{summary.isSettled ? t("wrap.zeroOutstanding") : t("wrap.outstanding")}</p>
                    <div className={styles.tallyCrew}>
                        <AvatarStack members={context.members} size={44} max={6} />
                        <span className="tabular">{t("wrap.perPerson", { amount: money(summary.perPerson, currency, { compact: summary.perPerson >= 1_000_000 }) })}</span>
                    </div>
                    {summary.isSettled ? null : (
                        <Button href={`/trips/${tripId}/balances`} variant="night" block>
                            {t("wrap.goSettle")}
                        </Button>
                    )}
                </section>

                {/* ------------------------------------------------ Highlights */}
                <ul className={styles.highlights}>
                    {summary.biggestExpense ? (
                        <li className={styles.highlight}>
                            <span className={styles.highlightIcon} aria-hidden="true">
                                <Trophy size={20} />
                            </span>
                            <span className={styles.highlightLabel}>{t("wrap.biggest")}</span>
                            <strong className="tabular">{money(summary.biggestExpense.amount, currency)}</strong>
                            <span className={styles.highlightNote}>{summary.biggestExpense.title}</span>
                        </li>
                    ) : null}
                    {topPayer && summary.topPayer ? (
                        <li className={styles.highlight}>
                            <span className={styles.highlightIcon} aria-hidden="true">
                                <Crown size={20} />
                            </span>
                            <span className={styles.highlightLabel}>{t("wrap.topPayer")}</span>
                            <strong>{topPayer.name}</strong>
                            <span className={`${styles.highlightNote} tabular`}>{money(summary.topPayer.paid, currency)}</span>
                        </li>
                    ) : null}
                    {topCategory ? (
                        <li className={styles.highlight}>
                            <CategoryIcon category={topCategory.category} size={40} />
                            <span className={styles.highlightLabel}>{t("wrap.topCategory")}</span>
                            <strong>{t(`category.${topCategory.category}` as MessageKey)}</strong>
                            <span className={`${styles.highlightNote} tabular`}>{money(topCategory.amount, currency)}</span>
                        </li>
                    ) : null}
                    {priciestDay ? (
                        <li className={styles.highlight}>
                            <span className={styles.highlightIcon} aria-hidden="true">
                                <Flame size={20} />
                            </span>
                            <span className={styles.highlightLabel}>{t("wrap.busiestDay")}</span>
                            <strong>{i18n.date(priciestDay.day)}</strong>
                            <span className={`${styles.highlightNote} tabular`}>{money(priciestDay.amount, currency)}</span>
                        </li>
                    ) : null}
                </ul>

                {/* ------------------------------------------------ Per day */}
                <section className={`${styles.card} ${styles.daysCard}`} aria-labelledby="days-title">
                    <SectionHeader id="days-title" title={t("wrap.byDay")} />
                    <div className={styles.days} role="img" aria-label={t("wrap.byDay")}>
                        {summary.byDay.map(function renderDay(day) {
                            const isMax = day.day === priciestDay?.day;

                            return (
                                <div key={day.day} className={styles.dayColumn} title={`${i18n.date(day.day, "weekday")}: ${money(day.amount, currency)}`}>
                                    <span className={styles.dayValue} data-visible={labelEveryDay || isMax || undefined}>
                                        {money(day.amount, currency, { compact: true })}
                                    </span>
                                    <span className={styles.dayTrack}>
                                        <span
                                            className={styles.dayBar}
                                            data-max={isMax || undefined}
                                            style={{ "--height": `${maxDay ? (day.amount / maxDay) * 100 : 0}%` } as CSSProperties}
                                        />
                                    </span>
                                    <span className={styles.dayLabel}>{i18n.date(day.day)}</span>
                                </div>
                            );
                        })}
                    </div>
                    <table className="visually-hidden">
                        <caption>{t("wrap.byDay")}</caption>
                        <tbody>
                            {summary.byDay.map(function renderRow(day) {
                                return (
                                    <tr key={day.day}>
                                        <th scope="row">{i18n.date(day.day, "weekday")}</th>
                                        <td>{money(day.amount, currency)}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </section>

                {/* ------------------------------------------------ Categories */}
                <section className={`${styles.card} ${styles.categoriesCard}`} aria-labelledby="where-title">
                    <SectionHeader id="where-title" title={t("wrap.byCategory")} />
                    <CategoryBars context={context} i18n={i18n} />
                </section>

                {/* ------------------------------------------------ Actions */}
                <div className={styles.actions}>
                    <ShareButton title={trip.name} text={`${trip.emoji} ${trip.name} — ${money(summary.total, currency)}`} path={`/trips/${tripId}`} />
                    <Button href={`/trips/${tripId}/wrap-up/ledger.csv`} download variant="secondary" icon={<Download />} block>
                        {t("wrap.export")}
                    </Button>
                </div>
            </div>
        </div>
    );
}
