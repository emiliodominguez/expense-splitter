import { type ReactNode, useState } from "react";

import type { GroupDto, TransferDto } from "#contracts/groups";

import { Button } from "../components/button";
import { Money } from "../components/money";
import { askText, copy, hand } from "../lib/ask";
import { useTranslation } from "../lib/i18n";
import { memberName } from "../lib/members";
import { groupPath } from "../lib/router";

import styles from "./group.module.scss";

/**
 * One payment that would help settle the group. Whoever has to pay sees where the other wants to be paid and can copy
 * it; whoever is owed can ask for it with a message; and anyone can write down that it was paid.
 *
 * @param props - Component props.
 * @param props.group - The group.
 * @param props.transfer - The payment.
 * @param props.onRecord - Told the person wants to write down that it was paid.
 * @returns The row.
 */
function TransferRow({
	group,
	transfer,
	onRecord,
}: {
	readonly group: GroupDto;
	readonly transfer: TransferDto;
	readonly onRecord: (transfer: TransferDto) => void;
}): ReactNode {
	const { t, locale } = useTranslation();
	const [copied, setCopied] = useState<"nothing" | "alias" | "ask">("nothing");

	const alias = group.members.find(function isReceiver(member) {
		return member.id === transfer.to;
	})?.paymentAlias;

	return (
		<li className={styles["transfer"]}>
			<span className={styles["row-main"]}>
				<span className={styles["row-title"]}>
					{t("group.transfer", { from: memberName(group, transfer.from), to: memberName(group, transfer.to) })}
				</span>
				<span className={styles["row-meta"]}>
					<Money amount={transfer.amount} currency={group.currency} />
				</span>
				{alias && transfer.from === group.me ? <span className={styles["row-meta"]}>{t("group.transfer-alias", { alias })}</span> : undefined}
			</span>
			<span className={styles["transfer-actions"]}>
				{alias && transfer.from === group.me ? (
					<Button
						kind="bare"
						icon={copied === "alias" ? "check" : "copy"}
						label={t(copied === "alias" ? "invite.copied" : "group.alias-copy")}
						onPress={function copyAlias() {
							void copy(alias).then(function mark(handed) {
								setCopied(handed === "copied" ? "alias" : "nothing");
							});
						}}
					/>
				) : undefined}
				{transfer.to === group.me ? (
					<Button
						kind="bare"
						icon={copied === "ask" ? "check" : "share"}
						label={t(copied === "ask" ? "invite.copied" : "ask.action")}
						onPress={function ask() {
							void hand(askText(t, locale, group, transfer, location.origin + groupPath(group.id))).then(function mark(handed) {
								setCopied(handed === "copied" ? "ask" : "nothing");
							});
						}}
					/>
				) : undefined}
				<Button
					icon="check"
					onPress={function record() {
						onRecord(transfer);
					}}
				>
					{t("group.transfer-record")}
				</Button>
			</span>
		</li>
	);
}

/**
 * The fewest payments that would settle the group.
 *
 * @param props - Component props.
 * @param props.group - The group.
 * @param props.onRecord - Told the person wants to write down that one of them was paid.
 * @returns The list, or that everyone is even.
 */
export function SettleUp({ group, onRecord }: { readonly group: GroupDto; readonly onRecord: (transfer: TransferDto) => void }): ReactNode {
	const { t } = useTranslation();

	if (group.transfers.length === 0) {
		return <p className={styles["note"]}>{t("group.settled")}</p>;
	}

	return (
		<ul className={styles["list"]}>
			{group.transfers.map(function toRow(transfer) {
				return <TransferRow key={`${transfer.from}-${transfer.to}`} group={group} transfer={transfer} onRecord={onRecord} />;
			})}
		</ul>
	);
}
