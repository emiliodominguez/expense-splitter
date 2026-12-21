import { type ReactNode, useState } from "react";

import { currencyDecimals, type GroupDto, type PaymentDto } from "#contracts/groups";

import { AmountField } from "../components/amount-field";
import { Button } from "../components/button";
import { TextField } from "../components/field";
import { Money, Problem } from "../components/money";
import { Select } from "../components/select";
import { Sheet } from "../components/sheet";
import { call, troubleMessage } from "../lib/api";
import { formatDay, today } from "../lib/dates";
import { useTranslation } from "../lib/i18n";
import { memberName, memberOptions } from "../lib/members";
import { amountToInput, parsePositiveAmount } from "../lib/money";
import { useOutbox } from "../lib/outbox-provider";
import { useTask } from "../lib/task";

import styles from "./forms.module.scss";

/**
 * What a new payment starts as: who pays whom and how much, when a suggestion was picked.
 */
export interface PaymentStart {
	readonly from: string;
	readonly to: string;
	readonly amount: string;
}

/**
 * Record money one member handed another.
 *
 * @param props - Component props.
 * @param props.group - The group it belongs to.
 * @param props.start - What the form starts filled with.
 * @param props.onSaved - Told the group as it is after the change.
 * @param props.onClose - Told the form was dismissed.
 * @returns The sheet.
 */
export function PaymentSheet({
	group,
	start,
	onSaved,
	onClose,
}: {
	readonly group: GroupDto;
	readonly start: PaymentStart | undefined;
	readonly onSaved: (group: GroupDto) => void;
	readonly onClose: () => void;
}): ReactNode {
	const { t, locale } = useTranslation();
	const task = useTask();
	const outbox = useOutbox();
	const decimals = currencyDecimals[group.currency];

	const other = group.members.find(function isOther(member) {
		return member.id !== group.me;
	});

	const [operationId] = useState(function mint() {
		return crypto.randomUUID();
	});

	const [from, setFrom] = useState(start?.from ?? group.me);
	const [to, setTo] = useState(start?.to ?? other?.id ?? group.me);
	const [amountText, setAmountText] = useState(start ? amountToInput(start.amount, decimals, locale) : "");
	const [day, setDay] = useState(today());
	const validAmount = parsePositiveAmount(amountText, decimals, locale);

	const options = memberOptions(t, group);

	return (
		<Sheet title={t("payment.new")} onClose={onClose}>
			<form
				className={styles["form"]}
				onSubmit={function submit(event) {
					event.preventDefault();

					if (validAmount !== undefined) {
						task.run(
							function ask() {
								return outbox.send({
									name: "payments/add",
									input: { operationId, groupId: group.id, payment: { from, to, amount: validAmount, day } },
								});
							},
							function done(sent) {
								// Without signal it is kept on the device, and the group shows it as waiting.
								if (sent.kind === "saved") {
									onSaved(sent.group);
								} else {
									onClose();
								}
							},
						);
					}
				}}
			>
				<div className={styles["pair"]}>
					<Select label={t("payment.from")} value={from} options={options} onChange={setFrom} />
					<Select label={t("payment.to")} value={to} options={options} onChange={setTo} />
				</div>
				<div className={styles["pair"]}>
					<AmountField text={amountText} onChange={setAmountText} currency={group.currency} />
					<TextField label={t("expense.day")} value={day} onChange={setDay} type="date" required />
				</div>
				{from === to ? (
					<p className={styles["hint"]} data-tone="bad">
						{t("errors.same-member")}
					</p>
				) : undefined}
				{task.trouble ? <Problem>{troubleMessage(t, task.trouble)}</Problem> : undefined}
				<Button kind="primary" type="submit" busy={task.busy} disabled={validAmount === undefined || from === to} wide>
					{t("payment.record")}
				</Button>
			</form>
		</Sheet>
	);
}

/**
 * Look at a payment already recorded, and remove it if it was a mistake.
 *
 * @param props - Component props.
 * @param props.group - The group it belongs to.
 * @param props.payment - The payment.
 * @param props.onSaved - Told the group as it is after the change.
 * @param props.onClose - Told the sheet was dismissed.
 * @returns The sheet.
 */
export function PaymentDetails({
	group,
	payment,
	onSaved,
	onClose,
}: {
	readonly group: GroupDto;
	readonly payment: PaymentDto;
	readonly onSaved: (group: GroupDto) => void;
	readonly onClose: () => void;
}): ReactNode {
	const { t, locale } = useTranslation();
	const task = useTask();

	return (
		<Sheet title={t("payment.title")} onClose={onClose}>
			<div className={styles["form"]}>
				<p className={styles["summary"]}>
					{t("payment.line", { from: memberName(group, payment.from), to: memberName(group, payment.to) })}
					<strong className={styles["summary-amount"]}>
						<Money amount={payment.amount} currency={group.currency} />
					</strong>
					<span className={styles["hint"]}>{formatDay(payment.day, locale)}</span>
				</p>
				{task.trouble ? <Problem>{troubleMessage(t, task.trouble)}</Problem> : undefined}
				<Button
					kind="danger"
					icon="trash"
					busy={task.busy}
					onPress={function remove() {
						task.run(function ask() {
							return call("payments/delete", { groupId: group.id, paymentId: payment.id });
						}, onSaved);
					}}
				>
					{t("actions.delete")}
				</Button>
			</div>
		</Sheet>
	);
}
