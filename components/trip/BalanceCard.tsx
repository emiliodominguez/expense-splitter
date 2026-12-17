import { ArrowDownLeft, ArrowUpRight, Check } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { setViewer } from "@/lib/actions/trips";
import type { TripContext } from "@/lib/data/trip-context";
import type { Translator } from "@/lib/i18n/translator";
import { Avatar, Pill } from "@/components/ui/primitives";
import styles from "./BalanceCard.module.scss";

/**
 * Props for {@link BalanceCard}.
 */
interface BalanceCardProps {
    /** Trip context. */
    context: TripContext;
    /** Translator. */
    i18n: Translator;
}

/**
 * Dark "your balance" card. Without a chosen viewer it turns into a member picker.
 * @param props - Card props.
 * @returns The card element.
 */
export function BalanceCard(props: BalanceCardProps): ReactNode {
    const { context, i18n } = props;
    const { t, tp, money } = i18n;
    const currency = context.trip.currency;

    if (!context.viewer) {
        const pick = setViewer.bind(null, context.trip.id);

        return (
            <section className={styles.card} aria-labelledby="balance-title">
                <div className={styles.top}>
                    <h2 id="balance-title" className={styles.eyebrow}>
                        {t("overview.pickViewer")}
                    </h2>
                    {context.summary.transfers.length ? <Pill tone="lime">{tp("overview.openTransfers", context.summary.transfers.length)}</Pill> : null}
                </div>
                <p className={styles.helper}>{t("overview.pickViewerBody")}</p>
                <form action={pick} className={styles.picker}>
                    {context.members.map(function renderMember(member) {
                        return (
                            <button key={member.id} type="submit" name="memberId" value={member.id} className={styles.pick}>
                                <Avatar name={member.name} tone={member.tone} size={44} />
                                <span>{member.name}</span>
                            </button>
                        );
                    })}
                </form>
            </section>
        );
    }

    const balance = context.summary.balanceById.get(context.viewer.id);
    const net = balance?.net ?? 0;
    const state = net > 0 ? "in" : net < 0 ? "out" : "square";

    return (
        <section className={styles.card} aria-labelledby="balance-title">
            <div className={styles.top}>
                <h2 id="balance-title" className={styles.eyebrow}>
                    {t("overview.yourBalance")}
                </h2>
                <Pill tone={state === "out" ? "soft" : "lime"} icon={state === "in" ? <ArrowDownLeft /> : state === "out" ? <ArrowUpRight /> : <Check />}>
                    {state === "in" ? t("overview.youGetBack") : state === "out" ? t("overview.youOwe") : t("overview.allSquare")}
                </Pill>
            </div>
            <p className={styles.amount} data-state={state}>
                <span className="tabular">{money(Math.abs(net), currency)}</span>
                <span className={styles.amountNote}>{t("overview.settledLive")}</span>
            </p>
            <dl className={styles.stats}>
                <div>
                    <dt>{t("overview.paidByYou")}</dt>
                    <dd className="tabular">{money(balance?.paid ?? 0, currency)}</dd>
                </div>
                <div>
                    <dt>{t("overview.yourShare")}</dt>
                    <dd className="tabular">{money(balance?.share ?? 0, currency)}</dd>
                </div>
            </dl>
            {context.summary.transfers.length ? (
                <Link href={`/trips/${context.trip.id}/balances`} className={styles.footerLink}>
                    {tp("overview.openTransfers", context.summary.transfers.length)} ›
                </Link>
            ) : null}
        </section>
    );
}
