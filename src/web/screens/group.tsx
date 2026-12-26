import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { type ExpenseDto, type GroupDto, groupSchema, type PaymentDto } from "#contracts/groups";

import { Avatar } from "../components/avatar";
import { Button } from "../components/button";
import { Segmented } from "../components/choice";
import { Icon } from "../components/icon";
import { Money, Problem, Standing } from "../components/money";
import { call, troubleMessage } from "../lib/api";
import { formatDay } from "../lib/dates";
import { useTranslation } from "../lib/i18n";
import { useGroupFeed } from "../lib/live";
import { memberLabel, memberName } from "../lib/members";
import { formatMoney, magnitude, standing } from "../lib/money";
import { useOutbox } from "../lib/outbox-provider";
import { usePageTitle } from "../lib/page";
import { Link } from "../lib/router";
import { keptNames } from "../lib/store";
import { useLoaded } from "../lib/task";
import { ExpenseSheet } from "./expense-sheet";
import { GroupPeople } from "./group-people";
import { PaymentDetails, PaymentSheet, type PaymentStart } from "./payment-sheet";
import { PendingList } from "./pending-list";
import { SettleUp } from "./settle-up";
import { WrapUp } from "./wrap-up";

import styles from "./group.module.scss";

// Past this many characters the big balance no longer fits a 320 px screen at its full size.
const longAmountLength = 10;

type View = "activity" | "balances" | "people";

/**
 * What is open over the group's screen, if anything.
 */
type Open =
	| { readonly kind: "nothing" }
	| { readonly kind: "expense"; readonly expense: ExpenseDto | undefined }
	| { readonly kind: "payment"; readonly start: PaymentStart | undefined }
	| { readonly kind: "payment-details"; readonly payment: PaymentDto };

/**
 * One line of a group's activity: an expense or a payment.
 */
type Entry =
	| { readonly kind: "expense"; readonly day: string; readonly expense: ExpenseDto }
	| { readonly kind: "payment"; readonly day: string; readonly payment: PaymentDto };

/**
 * A group's expenses and payments as one list, newest day first.
 *
 * @param group - The group.
 * @returns The lines.
 */
function activityOf(group: GroupDto): readonly Entry[] {
	const expenses: Entry[] = group.expenses.map(function toEntry(expense) {
		return { kind: "expense", day: expense.day, expense };
	});

	const payments: Entry[] = group.payments.map(function toEntry(payment) {
		return { kind: "payment", day: payment.day, payment };
	});

	// Each list arrives newest first; a stable sort by day keeps that order within a day.
	return [...expenses, ...payments].toSorted(function newestFirst(left, right) {
		return right.day.localeCompare(left.day);
	});
}

/**
 * What an expense means for the person looking: how much they put in for others, or how much of it is theirs to pay back.
 *
 * @param expense - The expense.
 * @param me - The member looking.
 * @returns Minor units in digits: more than zero when they lent, less when they owe, zero when it is not theirs.
 */
function effectOn(expense: ExpenseDto, me: string): string {
	const mine = BigInt(
		expense.shares.find(function isMine(share) {
			return share.member === me;
		})?.amount ?? "0",
	);

	return String((expense.paidBy === me ? BigInt(expense.amount) : 0n) - mine);
}

/**
 * A group: where the person stands, what was spent and paid, who owes whom, and who is in it.
 *
 * @param props - Component props.
 * @param props.groupId - The group.
 * @returns The screen.
 */
export function GroupScreen({ accountId, groupId }: { readonly accountId: string; readonly groupId: string }): ReactNode {
	const { t, locale } = useTranslation();
	const [view, setView] = useState<View>("activity");
	const [open, setOpen] = useState<Open>({ kind: "nothing" });

	const outbox = useOutbox();

	const { loaded, replace, reload } = useLoaded(
		useCallback(
			function ask() {
				return call("groups/get", { groupId });
			},
			[groupId],
		),
		useMemo(
			function keptAs() {
				return { name: keptNames.group(accountId, groupId), schema: groupSchema };
			},
			[accountId, groupId],
		),
	);

	const { sentCount } = outbox;
	const shownCount = useRef(sentCount);

	useEffect(
		function showWhatWasSent() {
			// Something that waited on this device just reached the server: the group has it now.
			if (sentCount !== shownCount.current) {
				shownCount.current = sentCount;
				reload();
			}
		},
		[sentCount, reload],
	);

	useGroupFeed(groupId, reload);
	usePageTitle(loaded.kind === "ready" ? loaded.value.name : undefined);

	if (loaded.kind === "loading") {
		return <p className={styles["note"]}>{t("status.loading")}</p>;
	}

	if (loaded.kind === "trouble") {
		return (
			<div className={styles["stack"]}>
				<Problem>{troubleMessage(t, loaded.trouble)}</Problem>
				<Button icon="refresh" onPress={reload}>
					{t("actions.retry")}
				</Button>
				<Link to="/">{t("not-found.home")}</Link>
			</div>
		);
	}

	const group = loaded.value;

	/**
	 * Show the group as it is after a change, and close whatever was open.
	 *
	 * @param changed - The group after the change.
	 */
	function saved(changed: GroupDto): void {
		replace(changed);
		setOpen({ kind: "nothing" });
	}

	/**
	 * Close whatever is open over the screen.
	 */
	function close(): void {
		setOpen({ kind: "nothing" });
	}

	const mine =
		group.members.find(function isMe(member) {
			return member.id === group.me;
		})?.balance ?? "0";

	const direction = standing(mine);
	const heroAmount = formatMoney(magnitude(mine), group.currency, locale);
	const activity = activityOf(group);

	return (
		<article className={styles["screen"]}>
			<header className={styles["header"]}>
				<Link to="/" className={styles["back"] ?? ""}>
					<Icon name="chevron-left" />
					{t("groups.title")}
				</Link>
				<h1 className={styles["title"]}>{group.name}</h1>
				<div className={styles["hero"]} data-direction={direction}>
					<p className={styles["hero-word"]}>{t(`standing.hero.${direction}`)}</p>
					{direction === "even" ? undefined : (
						<p className={styles["hero-amount"]} data-long={heroAmount.length > longAmountLength}>
							{heroAmount}
						</p>
					)}
				</div>
				<div className={styles["actions"]}>
					<span className={styles["main-action"]}>
						<Button
							kind="primary"
							icon="plus"
							onPress={function add() {
								setOpen({ kind: "expense", expense: undefined });
							}}
						>
							{t("expense.new")}
						</Button>
					</span>
					<Button
						icon="handshake"
						disabled={group.members.length < 2}
						onPress={function settle() {
							setOpen({ kind: "payment", start: undefined });
						}}
					>
						{t("payment.new")}
					</Button>
				</div>
			</header>
			<div className={styles["body"]}>
				{loaded.age === "saved" ? <output className={styles["notice"]}>{t("status.saved-copy")}</output> : undefined}
				<div className={styles["tabs"]}>
					<Segmented<View>
						label={t("group.views")}
						value={view}
						options={[
							{ value: "activity", text: t("group.activity") },
							{ value: "balances", text: t("group.balances") },
							{ value: "people", text: t("group.people") },
						]}
						onChange={setView}
					/>
				</div>
				<div className={styles["columns"]} data-view={view}>
					<section className={styles["activity"]} aria-labelledby="group-activity">
						<h2 id="group-activity" className={styles["section-title"]}>
							{t("group.activity")}
						</h2>
						<PendingList group={group} />
						{activity.length === 0 ? <p className={styles["note"]}>{t("group.activity-empty")}</p> : undefined}
						<ul className={styles["list"]}>
							{activity.map(function toRow(entry) {
								if (entry.kind === "payment") {
									const { payment } = entry;

									return (
										<li key={payment.id}>
											<button
												type="button"
												className={styles["row"]}
												onClick={function show() {
													setOpen({ kind: "payment-details", payment });
												}}
											>
												<span className={styles["row-main"]}>
													<span className={styles["row-title"]}>
														{t("payment.line", {
															from: memberName(group, payment.from),
															to: memberName(group, payment.to),
														})}
													</span>
													<span className={styles["row-meta"]}>
														{t("payment.meta", { day: formatDay(payment.day, locale) })}
													</span>
												</span>
												<span className={styles["row-side"]}>
													<Money amount={payment.amount} currency={group.currency} />
												</span>
											</button>
										</li>
									);
								}

								const { expense } = entry;

								return (
									<li key={expense.id}>
										<button
											type="button"
											className={styles["row"]}
											onClick={function edit() {
												setOpen({ kind: "expense", expense });
											}}
										>
											<span className={styles["row-main"]}>
												<span className={styles["row-title"]}>{expense.description}</span>
												<span className={styles["row-meta"]}>
													{expense.repeats
														? t("expense.meta-repeats", {
																category: t(`categories.${expense.category}`),
																cadence: t(`expense.repeat.${expense.repeats.cadence}`),
															})
														: t(`categories.${expense.category}`)}
												</span>
												<span className={styles["row-meta"]}>
													{expense.original
														? t("expense.meta-original", {
																name: memberName(group, expense.paidBy),
																amount: formatMoney(expense.original.amount, expense.original.currency, locale),
																day: formatDay(expense.day, locale),
															})
														: t("expense.meta", {
																name: memberName(group, expense.paidBy),
																day: formatDay(expense.day, locale),
															})}
												</span>
												{expense.note === null ? undefined : <span className={styles["row-meta"]}>{expense.note}</span>}
											</span>
											<span className={styles["row-side"]}>
												<Money amount={expense.amount} currency={group.currency} />
												<Standing amount={effectOn(expense, group.me)} currency={group.currency} who="you" />
											</span>
										</button>
									</li>
								);
							})}
						</ul>
					</section>
					<div className={styles["side-tabs"]}>
						<Segmented<Exclude<View, "activity">>
							label={t("group.views")}
							value={view === "people" ? "people" : "balances"}
							options={[
								{ value: "balances", text: t("group.balances") },
								{ value: "people", text: t("group.people") },
							]}
							onChange={setView}
						/>
					</div>
					<section className={styles["balances"]} aria-labelledby="group-balances">
						<h2 id="group-balances" className={styles["section-title"]}>
							{t("group.balances")}
						</h2>
						<ul className={styles["list"]}>
							{group.members.map(function toRow(member) {
								return (
									<li key={member.id} className={styles["line"]}>
										<span className={styles["who"]}>
											<Avatar name={member.name} avatar={member.avatar} />
											<span className={styles["row-name"]}>{memberLabel(t, group, member)}</span>
										</span>
										<Standing amount={member.balance} currency={group.currency} who={member.id === group.me ? "you" : "them"} />
									</li>
								);
							})}
						</ul>
						<h3 className={styles["subsection-title"]}>{t("group.settle")}</h3>
						<SettleUp
							group={group}
							onRecord={function record(transfer) {
								setOpen({ kind: "payment", start: transfer });
							}}
						/>
						<h3 className={styles["subsection-title"]}>{t("wrap-up.title")}</h3>
						<WrapUp group={group} />
					</section>
					<section className={styles["people"]} aria-labelledby="group-people">
						<h2 id="group-people" className={styles["section-title"]}>
							{t("group.people")}
						</h2>
						<GroupPeople group={group} onChanged={replace} />
					</section>
				</div>
			</div>
			{open.kind === "expense" ? <ExpenseSheet group={group} expense={open.expense} onSaved={saved} onClose={close} /> : undefined}
			{open.kind === "payment" ? <PaymentSheet group={group} start={open.start} onSaved={saved} onClose={close} /> : undefined}
			{open.kind === "payment-details" ? <PaymentDetails group={group} payment={open.payment} onSaved={saved} onClose={close} /> : undefined}
		</article>
	);
}
