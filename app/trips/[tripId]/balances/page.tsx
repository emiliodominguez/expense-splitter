import { Check, CircleCheck, Leaf, Undo2, Wand2, Zap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { PageHeading } from "@/components/shell/PageHeading";
import { Avatar, EmptyState, Pill, SectionHeader } from "@/components/ui/primitives";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { recordTransfer, settleAll, undoSettlement } from "@/lib/actions/settlements";
import { getTripContext } from "@/lib/data/trip-context";
import { getI18n } from "@/lib/i18n/server";
import styles from "./balances.module.scss";

/**
 * Route props.
 */
interface BalancesPageProps {
    params: Promise<{ tripId: string }>;
    searchParams: Promise<{ view?: string }>;
}

/**
 * Page metadata.
 * @returns Metadata.
 */
export async function generateMetadata(): Promise<Metadata> {
    const { t } = await getI18n();

    return { title: t("balances.title") };
}

/**
 * Settle-up plan (minimised transfers) and per-member summary. On phones the two views are
 * tabs; on desktop they sit side by side.
 *
 * @param props - Route props.
 * @returns The page.
 */
export default async function BalancesPage(props: BalancesPageProps): Promise<ReactNode> {
    const [{ tripId }, searchParams] = await Promise.all([props.params, props.searchParams]);
    const [context, i18n] = await Promise.all([getTripContext(tripId), getI18n()]);
    const { t, tp, money } = i18n;
    const { summary, trip } = context;
    const currency = trip.currency;
    const base = `/trips/${tripId}/balances`;
    const view = searchParams.view === "summary" ? "summary" : "settle";
    const saved = Math.max(0, summary.directTransferCount - summary.transfers.length);
    const maxAbsNet = summary.balances.reduce(function maxAbs(max, balance) {
        return Math.max(max, Math.abs(balance.net));
    }, 0);

    /**
     * Resolves a member, falling back to a placeholder.
     * @param memberId - Member id.
     * @returns Member display data.
     */
    function memberOf(memberId: string): { id: string; name: string; tone: number } {
        return context.memberById.get(memberId) ?? { id: memberId, name: "?", tone: 0 };
    }

    return (
        <>
            <PageHeading title={t("balances.title")} />

            <nav className={styles.tabs} aria-label={t("balances.title")}>
                <Link href={base} className={styles.tab} aria-current={view === "settle" ? "page" : undefined}>
                    {t("balances.settleUp")}
                </Link>
                <Link href={`${base}?view=summary`} className={styles.tab} aria-current={view === "summary" ? "page" : undefined}>
                    {t("balances.summary")}
                </Link>
            </nav>

            <div className={styles.layout}>
                {/* ------------------------------------------------ Settle up */}
                <section className={styles.column} data-active={view === "settle" || undefined} aria-labelledby="settle-title">
                    <div className={styles.intro}>
                        <Pill tone="lime" small icon={<Wand2 />}>
                            {t("balances.minimizerOn")}
                        </Pill>
                        <h2 id="settle-title" className={styles.introTitle}>
                            {t("balances.whoOwes")}
                        </h2>
                        <p className={styles.introBody}>{t("balances.whoOwesBody")}</p>
                    </div>

                    {!context.expenses.length ? (
                        <div className={styles.card}>
                            <EmptyState emoji="🤝" title={t("balances.whoOwes")} body={t("balances.noExpenses")} />
                        </div>
                    ) : !summary.transfers.length ? (
                        <div className={styles.card}>
                            <EmptyState emoji="🎉" title={t("balances.allSettled")} body={t("balances.allSettledBody")} />
                        </div>
                    ) : (
                        <>
                            <ul className={styles.transfers}>
                                {summary.transfers.map(function renderTransfer(transfer) {
                                    const from = memberOf(transfer.fromMemberId);
                                    const to = memberOf(transfer.toMemberId);

                                    return (
                                        <li key={`${transfer.fromMemberId}-${transfer.toMemberId}`} className={styles.transfer}>
                                            <span className={styles.party}>
                                                <Avatar name={from.name} tone={from.tone} size={52} badge="out" />
                                                <span className={styles.partyName}>{from.name}</span>
                                            </span>
                                            <span className={styles.flow}>
                                                <span className={styles.owes}>
                                                    <small>{t("balances.owes")}</small>
                                                    <span className="tabular">{money(transfer.amount, currency)}</span>
                                                </span>
                                                <span className={styles.arrow} aria-hidden="true" />
                                                <form action={recordTransfer.bind(null, tripId)}>
                                                    <input type="hidden" name="from" value={transfer.fromMemberId} />
                                                    <input type="hidden" name="to" value={transfer.toMemberId} />
                                                    <SubmitButton variant="ghost" size="sm" icon={<Check />} className={styles.markPaid}>
                                                        {t("balances.markPaid")}
                                                    </SubmitButton>
                                                </form>
                                            </span>
                                            <span className={styles.party}>
                                                <Avatar name={to.name} tone={to.tone} size={52} badge="in" />
                                                <span className={styles.partyName}>{to.name}</span>
                                            </span>
                                        </li>
                                    );
                                })}
                            </ul>

                            <div className={styles.facts}>
                                <Pill tone="positive" icon={<Leaf />}>
                                    {tp("balances.toZero", summary.transfers.length)}
                                </Pill>
                                {saved > 0 ? (
                                    <Pill tone="soft" icon={<Zap />}>
                                        {tp("balances.saves", saved)}
                                    </Pill>
                                ) : null}
                            </div>

                            <form action={settleAll.bind(null, tripId)} className={styles.settleAll}>
                                <span className={styles.settleAllIcon} aria-hidden="true">
                                    <Zap size={22} />
                                </span>
                                <span className={styles.settleAllText}>
                                    <strong>
                                        {t("balances.settleAll")} <small>· {t("balances.pending", { count: summary.transfers.length })}</small>
                                    </strong>
                                    <span>{t("balances.settleAllBody")}</span>
                                </span>
                                <SubmitButton variant="lime" size="sm" icon={<CircleCheck />}>
                                    {t("balances.settleAll")}
                                </SubmitButton>
                            </form>
                        </>
                    )}
                </section>

                {/* ------------------------------------------------ Summary */}
                <section className={styles.column} data-active={view === "summary" || undefined} aria-labelledby="summary-title">
                    <div className={styles.card}>
                        <SectionHeader id="summary-title" title={t("balances.summary")} />
                        <ul className={styles.members}>
                            {summary.balances.map(function renderBalance(balance) {
                                const member = memberOf(balance.memberId);
                                const width = maxAbsNet ? (Math.abs(balance.net) / maxAbsNet) * 50 : 0;

                                return (
                                    <li key={balance.memberId} className={styles.member}>
                                        <div className={styles.memberHead}>
                                            <Avatar name={member.name} tone={member.tone} size={40} />
                                            <span className={styles.memberName}>
                                                {member.name}
                                                {member.id === context.viewer?.id ? <small> {t("common.youSuffix")}</small> : null}
                                            </span>
                                            <span className={styles.memberNet} data-sign={balance.net > 0 ? "in" : balance.net < 0 ? "out" : "zero"}>
                                                {balance.net > 0
                                                    ? t("balances.getsBack", { amount: money(balance.net, currency) })
                                                    : balance.net < 0
                                                      ? t("balances.owesAmount", { amount: money(-balance.net, currency) })
                                                      : t("balances.square")}
                                            </span>
                                        </div>
                                        <span className={styles.diverging} aria-hidden="true">
                                            <span
                                                className={styles.divergingBar}
                                                data-sign={balance.net >= 0 ? "in" : "out"}
                                                style={{ "--width": `${width}%` } as CSSProperties}
                                            />
                                        </span>
                                        <dl className={styles.memberStats}>
                                            <div>
                                                <dt>{t("balances.paid")}</dt>
                                                <dd className="tabular">{money(balance.paid, currency)}</dd>
                                            </div>
                                            <div>
                                                <dt>{t("balances.share")}</dt>
                                                <dd className="tabular">{money(balance.share, currency)}</dd>
                                            </div>
                                            <div>
                                                <dt>{t("balances.net")}</dt>
                                                <dd className="tabular">{money(balance.net, currency, { signDisplay: "exceptZero" })}</dd>
                                            </div>
                                        </dl>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>

                    <div className={styles.card}>
                        <SectionHeader title={t("balances.history")} />
                        {context.settlements.length ? (
                            <ul className={styles.history}>
                                {context.settlements.map(function renderSettlement(settlement) {
                                    const from = memberOf(settlement.fromMemberId);
                                    const to = memberOf(settlement.toMemberId);

                                    return (
                                        <li key={settlement.id} className={styles.historyItem}>
                                            <span className={styles.historyText}>
                                                <strong>{t("activity.settled", { from: from.name, to: to.name })}</strong>
                                                <span>{i18n.relative(settlement.createdAt)}</span>
                                            </span>
                                            <span className={`${styles.historyAmount} tabular`}>{money(settlement.amount, currency)}</span>
                                            <form action={undoSettlement.bind(null, tripId, settlement.id)}>
                                                <SubmitButton variant="ghost" size="sm" icon={<Undo2 />} iconOnly title={t("balances.undo")}>
                                                    {t("balances.undo")}
                                                </SubmitButton>
                                            </form>
                                        </li>
                                    );
                                })}
                            </ul>
                        ) : (
                            <p className={styles.muted}>{t("balances.historyEmpty")}</p>
                        )}
                    </div>
                </section>
            </div>
        </>
    );
}
