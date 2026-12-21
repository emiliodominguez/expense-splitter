import type { ReactNode } from "react";

import type { GroupDto } from "#contracts/groups";
import { limits } from "#contracts/limits";

import { Button } from "../components/button";
import { Checkbox } from "../components/choice";
import { TextField } from "../components/field";
import { useTranslation } from "../lib/i18n";
import type { LineForm } from "../lib/split";

import styles from "./forms.module.scss";

/**
 * The lines of a bill: what each was, what it cost, and who had it.
 *
 * @param props - Component props.
 * @param props.group - The group the expense belongs to.
 * @param props.lines - The lines typed so far.
 * @param props.onChange - Told the lines after each change.
 * @returns The editor.
 */
export function BillLines({
	group,
	lines,
	onChange,
}: {
	readonly group: GroupDto;
	readonly lines: readonly LineForm[];
	readonly onChange: (lines: readonly LineForm[]) => void;
}): ReactNode {
	const { t } = useTranslation();

	/**
	 * Change one line and leave the others.
	 *
	 * @param key - The line.
	 * @param change - What changes in it.
	 */
	function update(key: string, change: Partial<LineForm>): void {
		onChange(
			lines.map(function apply(line) {
				return line.key === key ? { ...line, ...change } : line;
			}),
		);
	}

	return (
		<>
			<ul className={styles["bill"]}>
				{lines.map(function toLine(line) {
					return (
						<li key={line.key} className={styles["bill-line"]}>
							<div className={styles["bill-what"]}>
								<TextField
									label={t("expense.item-name")}
									value={line.name}
									onChange={function rename(name) {
										update(line.key, { name });
									}}
									maxLength={limits.descriptionMaxLength}
								/>
								<TextField
									label={t("expense.item-amount", { currency: group.currency })}
									value={line.amount}
									onChange={function price(amount) {
										update(line.key, { amount });
									}}
									inputMode="decimal"
									align="end"
								/>
							</div>
							<fieldset className={styles["group"]}>
								<legend className={styles["legend"]}>{t("expense.item-who")}</legend>
								<div className={styles["bill-who"]}>
									{group.members.map(function toChoice(member) {
										return (
											<Checkbox
												key={member.id}
												checked={line.members.includes(member.id)}
												onChange={function toggle(checked) {
													update(line.key, {
														members: checked
															? [...line.members, member.id]
															: line.members.filter(function isOther(id) {
																	return id !== member.id;
																}),
													});
												}}
											>
												{member.name}
											</Checkbox>
										);
									})}
								</div>
							</fieldset>
							<div className={styles["bill-remove"]}>
								<Button
									kind="bare"
									icon="trash"
									label={t("expense.item-remove")}
									onPress={function remove() {
										onChange(
											lines.filter(function isOther(other) {
												return other.key !== line.key;
											}),
										);
									}}
								/>
							</div>
						</li>
					);
				})}
			</ul>
			{lines.length < limits.maxItems ? (
				<Button
					icon="plus"
					onPress={function add() {
						onChange([...lines, { key: crypto.randomUUID(), name: "", amount: "", members: [] }]);
					}}
				>
					{t("expense.item-add")}
				</Button>
			) : undefined}
		</>
	);
}
