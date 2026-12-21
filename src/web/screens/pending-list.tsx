import type { ReactNode } from "react";

import type { GroupDto } from "#contracts/groups";

import { Button } from "../components/button";
import { Money } from "../components/money";
import { troubleMessage } from "../lib/api";
import { useTranslation } from "../lib/i18n";
import { memberName } from "../lib/members";
import { operationOf, type Pending, pendingFor } from "../lib/outbox";
import { useOutbox } from "../lib/outbox-provider";

import styles from "./group.module.scss";

/**
 * What an entry is, in a few words, and the amount it carries.
 *
 * @param entry - The entry.
 * @param group - The group it was written for.
 * @param paymentLine - Words a payment between two people.
 * @returns Its title and amount in minor units.
 */
function summaryOf(
	entry: Pending,
	group: GroupDto,
	paymentLine: (from: string, to: string) => string,
): { readonly title: string; readonly amount: string } {
	if (entry.call.name === "expenses/add") {
		return { title: entry.call.input.expense.description, amount: entry.call.input.expense.amount };
	}

	const { payment } = entry.call.input;

	return { title: paymentLine(memberName(group, payment.from), memberName(group, payment.to)), amount: payment.amount };
}

/**
 * What a person added to a group on this device and the server does not have yet: waiting for signal, or refused, with
 * the reason. Nothing here counts in the balances until it is sent.
 *
 * @param props - Component props.
 * @param props.group - The group on screen.
 * @returns The list, or nothing when nothing waits.
 */
export function PendingList({ group }: { readonly group: GroupDto }): ReactNode {
	const { t } = useTranslation();
	const outbox = useOutbox();
	const pending = pendingFor(outbox.entries, group.id);

	if (pending.length === 0) {
		return undefined;
	}

	return (
		<div className={styles["pending"]}>
			<h3 className={styles["subsection-title"]}>{t("outbox.title")}</h3>
			<p className={styles["note"]}>{t("outbox.note")}</p>
			<ul className={styles["list"]}>
				{pending.map(function toRow(entry) {
					const summary = summaryOf(entry, group, function paymentLine(from, to) {
						return t("payment.line", { from, to });
					});

					return (
						<li key={operationOf(entry)} className={styles["line"]}>
							<span className={styles["row-main"]}>
								<span className={styles["row-name"]}>{summary.title}</span>
								<span className={styles["row-meta"]} data-tone={entry.state.kind === "refused" ? "bad" : "plain"}>
									{entry.state.kind === "waiting"
										? t("outbox.waiting")
										: t("outbox.refused", { reason: troubleMessage(t, { kind: "failed", failure: entry.state.failure }) })}
								</span>
							</span>
							<Money amount={summary.amount} currency={group.currency} />
							<Button
								kind="bare"
								icon="trash"
								label={t("outbox.discard")}
								onPress={function discard() {
									outbox.discard(operationOf(entry));
								}}
							/>
						</li>
					);
				})}
			</ul>
		</div>
	);
}
