import { type ReactNode, useState } from "react";

import {
	type Category,
	type Currency,
	currencyDecimals,
	currencySchema,
	type ExpenseDto,
	type GroupDto,
	occasionCategories,
} from "#contracts/groups";
import { limits } from "#contracts/limits";

import { AmountField } from "../components/amount-field";
import { Button } from "../components/button";
import { Checkbox, Segmented } from "../components/choice";
import { TextArea, TextField } from "../components/field";
import { Problem } from "../components/money";
import { Select } from "../components/select";
import { Sheet } from "../components/sheet";
import { call, troubleMessage } from "../lib/api";
import { today } from "../lib/dates";
import { costOf, lastRate, rateDecimals, rateOf, rateToInput } from "../lib/exchange";
import { useTranslation } from "../lib/i18n";
import { memberOptions } from "../lib/members";
import { amountToInput, formatMoney, magnitude, parsePositiveAmount } from "../lib/money";
import { useOutbox } from "../lib/outbox-provider";
import { type RepeatChoice, repeatChoiceOf, repeatChoices, repeatFor } from "../lib/repeat";
import { newSplitForm, readSplit, type SplitForm, splitFormOf, type SplitMode, splitModes, type SplitReading } from "../lib/split";
import { useTask } from "../lib/task";
import { BillLines } from "./bill-lines";

import styles from "./forms.module.scss";

/**
 * The currencies an expense can be paid in, the group's own first.
 *
 * @param own - The group's currency.
 * @returns One option per currency.
 */
function currencyOptions(own: Currency): readonly { readonly value: Currency; readonly text: string }[] {
	return [
		own,
		...currencySchema.options.filter(function isOther(code) {
			return code !== own;
		}),
	].map(function toOption(code) {
		return { value: code, text: code };
	});
}

/**
 * The categories an expense of a group is offered: the ones its occasion suggests, and the one the expense already has
 * when the group has changed what it is for since.
 *
 * @param group - The group.
 * @param current - The category the expense has now.
 * @returns The categories, the likeliest first.
 */
function categoriesFor(group: GroupDto, current: Category): readonly Category[] {
	const offered = occasionCategories[group.occasion];

	return offered.includes(current) ? offered : [current, ...offered];
}

/**
 * Write down an expense, or change or remove one: what it was for, how much, who paid, and how it is divided.
 *
 * @param props - Component props.
 * @param props.group - The group it belongs to.
 * @param props.expense - The expense being changed; none when writing a new one.
 * @param props.onSaved - Told the group as it is after the change.
 * @param props.onClose - Told the form was dismissed.
 * @returns The sheet.
 */
export function ExpenseSheet({
	group,
	expense,
	onSaved,
	onClose,
}: {
	readonly group: GroupDto;
	readonly expense?: ExpenseDto | undefined;
	readonly onSaved: (group: GroupDto) => void;
	readonly onClose: () => void;
}): ReactNode {
	const { t, locale } = useTranslation();
	const task = useTask();
	const outbox = useOutbox();
	const decimals = currencyDecimals[group.currency];

	const memberIds = group.members.map(function idOf(member) {
		return member.id;
	});

	const [operationId] = useState(function mint() {
		return crypto.randomUUID();
	});

	const [description, setDescription] = useState(expense?.description ?? "");

	// What was paid, in the currency it was paid in: the group's unless the person says otherwise.
	const [currency, setCurrency] = useState<Currency>(expense?.original?.currency ?? group.currency);

	const [amountText, setAmountText] = useState(function initial() {
		if (!expense) {
			return "";
		}

		return expense.original
			? amountToInput(expense.original.amount, currencyDecimals[expense.original.currency], locale)
			: amountToInput(expense.amount, decimals, locale);
	});

	const [writtenRate] = useState(function initial() {
		return expense?.original
			? rateToInput(rateOf(expense.amount, expense.original.amount, expense.original.currency, group.currency), locale)
			: "";
	});

	const [rateText, setRateText] = useState(writtenRate);
	const [day, setDay] = useState(expense?.day ?? today());
	const [paidBy, setPaidBy] = useState(expense?.paidBy ?? group.me);
	const [category, setCategory] = useState<Category>(expense?.category ?? "other");
	const [note, setNote] = useState(expense?.note ?? "");
	const [repeats, setRepeats] = useState<RepeatChoice>(repeatChoiceOf(expense));

	const [split, setSplit] = useState<SplitForm>(function initial() {
		return expense ? splitFormOf(expense.split, memberIds, decimals, locale) : newSplitForm(memberIds);
	});

	const paid = parsePositiveAmount(amountText, currencyDecimals[currency], locale);
	const rate = parsePositiveAmount(rateText, rateDecimals, locale);
	const foreign = currency !== group.currency;
	const written = expense?.original ?? undefined;

	// An expense opened and saved with what was paid and its rate untouched costs exactly what it did: the rate shown
	// was worked out from the cost, and working the cost out of it again could move it by a rounding.
	const untouched = written !== undefined && written.currency === currency && written.amount === paid && rateText === writtenRate;

	/**
	 * What the expense cost the group when it was paid in another currency.
	 *
	 * @returns The cost in the group's currency, or undefined while it cannot be worked out.
	 */
	function convertedCost(): string | undefined {
		if (expense && untouched) {
			return expense.amount;
		}

		return paid !== undefined && rate !== undefined ? costOf(paid, currency, group.currency, rate) : undefined;
	}

	const converted = foreign ? convertedCost() : undefined;

	// What it cost the group, in the group's currency: what balances and the split are in.
	const validAmount = foreign ? converted : paid;
	const reading = readSplit(split, memberIds, validAmount, decimals, locale);

	/**
	 * What to say under the split about how far it is from adding up.
	 *
	 * @param state - What the split form amounts to.
	 * @returns The line and whether it is a problem, or nothing to say.
	 */
	function splitHint(state: SplitReading): { readonly text: string; readonly tone: "plain" | "bad" } | undefined {
		switch (state.kind) {
			case "ready": {
				return state.beyond > 0n
					? { text: t("expense.items-beyond", { amount: formatMoney(String(state.beyond), group.currency, locale) }), tone: "plain" }
					: undefined;
			}

			case "nobody": {
				return { text: t(split.mode === "items" ? "expense.items-none" : "expense.split-nobody"), tone: "plain" };
			}

			case "incomplete": {
				return { text: t("expense.items-incomplete"), tone: "plain" };
			}

			case "unreadable": {
				return { text: t("expense.split-unreadable"), tone: "bad" };
			}

			case "off": {
				const over = state.remaining < 0n;
				const size = magnitude(String(state.remaining));

				// A bill written before its total: say what the lines add up to instead of how far over nothing they are.
				if (split.mode === "items" && validAmount === undefined) {
					return { text: t("expense.items-sum", { amount: formatMoney(size, group.currency, locale) }), tone: "plain" };
				}

				if (split.mode === "percent") {
					return {
						text: t(over ? "expense.percent-over" : "expense.percent-left", { percent: amountToInput(size, 2, locale) }),
						tone: over ? "bad" : "plain",
					};
				}

				return {
					text: t(over ? "expense.amount-over" : "expense.amount-left", { amount: formatMoney(size, group.currency, locale) }),
					tone: over ? "bad" : "plain",
				};
			}

			default: {
				return state satisfies never;
			}
		}
	}

	const hint = splitHint(reading);

	// A bill is entered line by line; every other way of dividing is one entry per member.
	const perMember = split.mode === "items" ? undefined : split.mode;

	/**
	 * What to say under the rate: what the expense cost the group at it, or that it cannot be read.
	 *
	 * @returns The line, or nothing while no rate is typed.
	 */
	function rateHintOf(): string | undefined {
		if (rateText.trim() === "") {
			return undefined;
		}

		if (rate === undefined) {
			return t("expense.rate-unreadable");
		}

		return converted === undefined
			? undefined
			: t("expense.cost", { amount: formatMoney(converted, group.currency, locale), currency: group.currency });
	}

	const rateHint = rateHintOf();

	return (
		<Sheet title={t(expense ? "expense.edit" : "expense.new")} onClose={onClose}>
			<form
				className={styles["form"]}
				onSubmit={function submit(event) {
					event.preventDefault();

					if (validAmount === undefined || reading.kind !== "ready") {
						return;
					}

					const input = {
						description,
						amount: validAmount,
						original: foreign && paid !== undefined ? { currency, amount: paid } : null,
						paidBy,
						day,
						split: reading.split,
						category,
						note: note.trim() === "" ? null : note,
						repeats: repeatFor(repeats, day, expense),
					};

					if (expense) {
						task.run(function ask() {
							return call("expenses/update", { groupId: group.id, expenseId: expense.id, expense: input });
						}, onSaved);
					} else {
						task.run(
							function ask() {
								return outbox.send({ name: "expenses/add", input: { operationId, groupId: group.id, expense: input } });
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
				<TextField
					label={t("expense.description")}
					value={description}
					onChange={setDescription}
					required
					maxLength={limits.descriptionMaxLength}
				/>
				<div className={styles["pair"]}>
					<AmountField text={amountText} onChange={setAmountText} currency={currency} />
					<Select<Currency>
						label={t("expense.currency")}
						value={currency}
						options={currencyOptions(group.currency)}
						onChange={function choose(next) {
							setCurrency(next);

							// Start from the rate the group last used for it, when it has one.
							const known = next === group.currency ? undefined : lastRate(group, next);

							setRateText(known === undefined ? "" : rateToInput(known, locale));
						}}
					/>
				</div>
				{foreign ? (
					<TextField
						label={t("expense.rate", { from: currency, to: group.currency })}
						value={rateText}
						onChange={setRateText}
						inputMode="decimal"
						align="end"
						required
						hint={rateHint}
						tone={rateText.trim() !== "" && rate === undefined ? "bad" : "plain"}
					/>
				) : undefined}
				<div className={styles["pair"]}>
					<TextField label={t("expense.day")} value={day} onChange={setDay} type="date" required />
					<Select label={t("expense.paid-by")} value={paidBy} options={memberOptions(t, group)} onChange={setPaidBy} />
				</div>
				<fieldset className={styles["group"]}>
					<legend className={styles["legend"]}>{t("expense.split")}</legend>
					<Segmented<SplitMode>
						label={t("expense.split")}
						value={split.mode}
						options={splitModes.map(function toOption(mode) {
							return { value: mode, text: t(`expense.mode.${mode}`) };
						})}
						onChange={function choose(mode) {
							setSplit({ ...split, mode });
						}}
					/>
					{perMember === undefined ? (
						<BillLines
							group={group}
							lines={split.items}
							onChange={function change(items) {
								setSplit({ ...split, items });
							}}
						/>
					) : (
						<ul className={styles["rows"]}>
							{group.members.map(function toRow(member) {
								const mode = perMember;

								return (
									<li key={member.id} className={styles["row"]}>
										{mode === "equal" ? (
											<Checkbox
												checked={split.included.includes(member.id)}
												onChange={function toggle(checked) {
													setSplit({
														...split,
														included: checked
															? [...split.included, member.id]
															: split.included.filter(function isOther(id) {
																	return id !== member.id;
																}),
													});
												}}
											>
												{member.name}
											</Checkbox>
										) : (
											<>
												<span className={styles["row-name"]}>{member.name}</span>
												<span className={styles["row-field"]}>
													<TextField
														label={t(`expense.entry.${mode}`, { name: member.name })}
														value={split[mode][member.id] ?? ""}
														onChange={function type(text) {
															setSplit({ ...split, [mode]: { ...split[mode], [member.id]: text } });
														}}
														inputMode={mode === "shares" ? "numeric" : "decimal"}
														align="end"
														compact
													/>
												</span>
											</>
										)}
									</li>
								);
							})}
						</ul>
					)}
					{hint ? (
						<p className={styles["hint"]} data-tone={hint.tone} aria-live="polite">
							{hint.text}
						</p>
					) : undefined}
				</fieldset>
				<div className={styles["pair"]}>
					<Select<Category>
						label={t("expense.category")}
						value={category}
						options={categoriesFor(group, category).map(function toOption(value) {
							return { value, text: t(`categories.${value}`) };
						})}
						onChange={setCategory}
					/>
					<Select<RepeatChoice>
						label={t("expense.repeats")}
						value={repeats}
						options={repeatChoices.map(function toOption(value) {
							return { value, text: t(`expense.repeat.${value}`) };
						})}
						onChange={setRepeats}
					/>
				</div>
				{repeats === "never" ? undefined : <p className={styles["hint"]}>{t("expense.repeats-hint")}</p>}
				<TextArea label={t("expense.note")} value={note} onChange={setNote} maxLength={limits.noteMaxLength} />
				{task.trouble ? <Problem>{troubleMessage(t, task.trouble)}</Problem> : undefined}
				<div className={styles["actions"]}>
					{expense ? (
						<Button
							kind="danger"
							icon="trash"
							disabled={task.busy}
							onPress={function remove() {
								task.run(function ask() {
									return call("expenses/delete", { groupId: group.id, expenseId: expense.id });
								}, onSaved);
							}}
						>
							{t("actions.delete")}
						</Button>
					) : undefined}
					<Button kind="primary" type="submit" busy={task.busy} disabled={validAmount === undefined || reading.kind !== "ready"} wide>
						{t("actions.save")}
					</Button>
				</div>
			</form>
		</Sheet>
	);
}
