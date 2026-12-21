import { type ReactNode, useState } from "react";

import type { GroupDto } from "#contracts/groups";

import { Button } from "../components/button";
import { Money } from "../components/money";
import { hand } from "../lib/ask";
import { download, ledgerRows, toCsv } from "../lib/csv";
import { today } from "../lib/dates";
import { useTranslation } from "../lib/i18n";
import { memberLabel } from "../lib/members";
import { formatMoney, magnitude } from "../lib/money";
import { budgetStanding, wrapUpOf, wrapUpText } from "../lib/wrap-up";

import styles from "./wrap-up.module.scss";

const wholePercent = 100;

/**
 * How far along something is, drawn. It says nothing to a screen reader: the number beside it does.
 *
 * @param props - Component props.
 * @param props.percent - How much of the track is filled; anything past a hundred fills it.
 * @returns The bar.
 */
function Bar({ percent }: { readonly percent: number }): ReactNode {
	return (
		<svg className={styles["track"]} aria-hidden="true">
			<rect className={styles["fill"]} width={`${String(Math.max(0, Math.min(percent, wholePercent)))}%`} height="100%" />
		</svg>
	);
}

/**
 * A group's spending seen whole: against its budget when it has one, by category, and per person; with the ways to send
 * it to the others and to take everything away as a spreadsheet.
 *
 * @param props - Component props.
 * @param props.group - The group.
 * @returns The section's content.
 */
export function WrapUp({ group }: { readonly group: GroupDto }): ReactNode {
	const { t, locale } = useTranslation();
	const [copied, setCopied] = useState(false);
	const wrapUp = wrapUpOf(group);
	const budget = budgetStanding(group.budget, wrapUp.total);

	if (wrapUp.count === 0 && budget === undefined) {
		return <p className={styles["note"]}>{t("wrap-up.empty")}</p>;
	}

	return (
		<div className={styles["wrap-up"]}>
			<p className={styles["total"]}>
				<span className={styles["total-amount"]}>
					<Money amount={wrapUp.total} currency={group.currency} />
				</span>
				<span className={styles["caption"]}>{t("wrap-up.count", { count: wrapUp.count })}</span>
			</p>
			{budget ? (
				<div className={styles["budget"]} data-use={budget.use}>
					<Bar percent={budget.percent} />
					<p className={styles["budget-line"]}>
						<span className={styles["budget-figure"]}>{t("wrap-up.budget-used", { percent: budget.percent })}</span>
						<span className={styles["caption"]}>
							{t(budget.use === "bad" ? "wrap-up.budget-over" : "wrap-up.budget-left", {
								amount: formatMoney(magnitude(budget.left), group.currency, locale),
								budget: formatMoney(budget.budget, group.currency, locale),
							})}
						</span>
					</p>
				</div>
			) : undefined}
			{wrapUp.byCategory.length > 0 ? (
				<ul className={styles["list"]} aria-label={t("wrap-up.by-category")}>
					{wrapUp.byCategory.map(function toRow(line) {
						return (
							<li key={line.category} className={styles["category"]}>
								<span className={styles["category-line"]}>
									<span className={styles["name"]}>{t(`categories.${line.category}`)}</span>
									<Money amount={line.amount} currency={group.currency} />
								</span>
								<Bar percent={line.percent} />
							</li>
						);
					})}
				</ul>
			) : undefined}
			{wrapUp.count > 0 ? (
				<table className={styles["table"]}>
					<caption className={styles["table-caption"]}>{t("wrap-up.by-member")}</caption>
					<thead>
						<tr>
							<th scope="col">{t("wrap-up.who")}</th>
							<th scope="col" className={styles["number"]}>
								{t("wrap-up.paid")}
							</th>
							<th scope="col" className={styles["number"]}>
								{t("wrap-up.share")}
							</th>
						</tr>
					</thead>
					<tbody>
						{wrapUp.byMember.map(function toRow(line) {
							const member = group.members.find(function isMember(candidate) {
								return candidate.id === line.member;
							});

							return (
								<tr key={line.member}>
									<th scope="row" className={styles["name"]}>
										{member ? memberLabel(t, group, member) : line.member}
									</th>
									<td className={styles["number"]}>
										<Money amount={line.paid} currency={group.currency} />
									</td>
									<td className={styles["number"]}>
										<Money amount={line.share} currency={group.currency} />
									</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			) : undefined}
			{wrapUp.biggest ? (
				<p className={styles["caption"]}>
					{t("wrap-up.biggest", {
						description: wrapUp.biggest.description,
						amount: formatMoney(wrapUp.biggest.amount, group.currency, locale),
					})}
				</p>
			) : undefined}
			{wrapUp.count > 0 ? (
				<div className={styles["actions"]}>
					<Button
						icon={copied ? "check" : "share"}
						onPress={function send() {
							void hand(wrapUpText(t, locale, group, wrapUp)).then(function mark(handed) {
								setCopied(handed === "copied");
							});
						}}
					>
						{t(copied ? "invite.copied" : "wrap-up.send")}
					</Button>
					<Button
						icon="download"
						onPress={function save() {
							download(t("export.file", { group: group.name, day: today() }), toCsv(ledgerRows(t, group)));
						}}
					>
						{t("export.action")}
					</Button>
				</div>
			) : undefined}
		</div>
	);
}
