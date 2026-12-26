import { type ReactNode, useState } from "react";

import { currencyDecimals, type GroupDto, type MemberDto, type Occasion, occasions } from "#contracts/groups";
import { limits } from "#contracts/limits";

import { AmountField } from "../components/amount-field";
import { Avatar } from "../components/avatar";
import { Button } from "../components/button";
import { TextField } from "../components/field";
import { Problem } from "../components/money";
import { Select } from "../components/select";
import { Sheet } from "../components/sheet";
import { call, troubleMessage } from "../lib/api";
import { useTranslation } from "../lib/i18n";
import { memberLabel } from "../lib/members";
import { amountToInput, parsePositiveAmount } from "../lib/money";
import { joinPath, navigate } from "../lib/router";
import { useTask } from "../lib/task";
import { ImportSection } from "./import-sheet";

import styles from "./forms.module.scss";

/**
 * What is open over the people of a group, if anything.
 */
type Open = { readonly kind: "nothing" } | { readonly kind: "member"; readonly member: MemberDto } | { readonly kind: "delete" };

/**
 * Change what a member is called, or take out a name nothing is recorded for.
 *
 * @param props - Component props.
 * @param props.group - The group.
 * @param props.member - The member.
 * @param props.onChanged - Told the group as it is after the change.
 * @param props.onClose - Told the sheet was dismissed.
 * @returns The sheet.
 */
function MemberSheet({
	group,
	member,
	onChanged,
	onClose,
}: {
	readonly group: GroupDto;
	readonly member: MemberDto;
	readonly onChanged: (group: GroupDto) => void;
	readonly onClose: () => void;
}): ReactNode {
	const { t } = useTranslation();
	const task = useTask();
	const [name, setName] = useState(member.name);

	/**
	 * Show the group after the change and close the sheet.
	 *
	 * @param changed - The group after the change.
	 */
	function done(changed: GroupDto): void {
		onChanged(changed);
		onClose();
	}

	return (
		<Sheet title={t("people.edit")} onClose={onClose}>
			<form
				className={styles["form"]}
				onSubmit={function submit(event) {
					event.preventDefault();

					task.run(function ask() {
						return call("members/rename", { groupId: group.id, memberId: member.id, name });
					}, done);
				}}
			>
				<TextField label={t("people.name")} value={name} onChange={setName} required maxLength={limits.nameMaxLength} />
				{task.trouble ? <Problem>{troubleMessage(t, task.trouble)}</Problem> : undefined}
				<div className={styles["actions"]}>
					{member.hasAccount ? undefined : (
						<Button
							kind="danger"
							icon="trash"
							disabled={task.busy}
							onPress={function remove() {
								task.run(function ask() {
									return call("members/remove", { groupId: group.id, memberId: member.id });
								}, done);
							}}
						>
							{t("people.remove")}
						</Button>
					)}
					<Button kind="primary" type="submit" busy={task.busy} wide>
						{t("actions.save")}
					</Button>
				</div>
			</form>
		</Sheet>
	);
}

/**
 * Go home after leaving or deleting the group.
 */
function goHome(): void {
	navigate("/", "replace");
}

/**
 * Ask once more before deleting a group, and delete it.
 *
 * @param props - Component props.
 * @param props.group - The group.
 * @param props.onClose - Told the sheet was dismissed.
 * @returns The sheet.
 */
function DeleteGroupSheet({ group, onClose }: { readonly group: GroupDto; readonly onClose: () => void }): ReactNode {
	const { t } = useTranslation();
	const task = useTask();

	return (
		<Sheet title={t("group.delete-title", { name: group.name })} onClose={onClose}>
			<div className={styles["form"]}>
				<p className={styles["note"]}>{t("group.delete-body")}</p>
				{task.trouble ? <Problem>{troubleMessage(t, task.trouble)}</Problem> : undefined}
				<div className={styles["actions"]}>
					<Button onPress={onClose}>{t("actions.cancel")}</Button>
					<Button
						kind="danger"
						icon="trash"
						busy={task.busy}
						onPress={function remove() {
							task.run(function ask() {
								return call("groups/delete", { groupId: group.id });
							}, goHome);
						}}
					>
						{t("group.delete")}
					</Button>
				</div>
			</div>
		</Sheet>
	);
}

/**
 * Who is in a group and how others get in: its members, the invitation link, and what can be done to the group itself.
 *
 * @param props - Component props.
 * @param props.group - The group.
 * @param props.onChanged - Told the group as it is after a change.
 * @returns The section.
 */
export function GroupPeople({ group, onChanged }: { readonly group: GroupDto; readonly onChanged: (group: GroupDto) => void }): ReactNode {
	const { t, locale } = useTranslation();
	const task = useTask();
	const [open, setOpen] = useState<Open>({ kind: "nothing" });
	const decimals = currencyDecimals[group.currency];

	const [operationId, setOperationId] = useState(function mint() {
		return crypto.randomUUID();
	});

	const [newName, setNewName] = useState("");
	const [groupName, setGroupName] = useState(group.name);
	const [occasion, setOccasion] = useState<Occasion>(group.occasion);

	const [budgetText, setBudgetText] = useState(function initial() {
		return group.budget === null ? "" : amountToInput(group.budget, decimals, locale);
	});

	// No budget typed is no limit; one that cannot be read is not sent.
	const budget = budgetText.trim() === "" ? null : parsePositiveAmount(budgetText, decimals, locale);
	const [copied, setCopied] = useState(false);
	const link = location.origin + joinPath(group.inviteToken);

	/**
	 * Close whatever is open.
	 */
	function close(): void {
		setOpen({ kind: "nothing" });
	}

	return (
		<div className={styles["form"]}>
			<ul className={styles["rows"]} data-card="true">
				{group.members.map(function toRow(member) {
					return (
						<li key={member.id} className={styles["row"]}>
							<Avatar name={member.name} avatar={member.avatar} />
							<span className={styles["row-name"]}>{memberLabel(t, group, member)}</span>
							{member.hasAccount ? undefined : <span className={styles["hint"]}>{t("people.no-account")}</span>}
							<Button
								kind="bare"
								onPress={function edit() {
									setOpen({ kind: "member", member });
								}}
							>
								{t("actions.edit")}
							</Button>
						</li>
					);
				})}
			</ul>
			<form
				className={styles["inline"]}
				onSubmit={function submit(event) {
					event.preventDefault();

					task.run(
						function ask() {
							return call("members/add", { operationId, groupId: group.id, name: newName });
						},
						function added(changed) {
							onChanged(changed);
							setNewName("");
							setOperationId(crypto.randomUUID());
						},
					);
				}}
			>
				<TextField label={t("people.add")} value={newName} onChange={setNewName} required maxLength={limits.nameMaxLength} />
				<Button type="submit" icon="plus" label={t("people.add")} busy={task.busy} />
			</form>
			<p className={styles["hint"]}>{t("people.add-hint")}</p>
			<section className={styles["subsection"]}>
				<h3 className={styles["subsection-title"]}>{t("invite.title")}</h3>
				<p className={styles["note"]}>{t("invite.body")}</p>
				<p className={styles["link"]}>{link}</p>
				<div className={styles["actions"]}>
					<Button
						icon={copied ? "check" : "copy"}
						onPress={function copy() {
							// Where the browser will not hand over the clipboard, the link above is still there to select.
							void navigator.clipboard.writeText(link).then(
								function mark() {
									setCopied(true);
								},
								function leaveUnmarked() {
									setCopied(false);
								},
							);
						}}
					>
						{t(copied ? "invite.copied" : "invite.copy")}
					</Button>
					<Button
						kind="bare"
						icon="refresh"
						disabled={task.busy}
						onPress={function rotate() {
							setCopied(false);
							task.run(function ask() {
								return call("groups/rotate-invite", { groupId: group.id });
							}, onChanged);
						}}
					>
						{t("invite.rotate")}
					</Button>
				</div>
			</section>
			<ImportSection group={group} onChanged={onChanged} />
			<section className={styles["subsection"]}>
				<h3 className={styles["subsection-title"]}>{t("group.settings")}</h3>
				<form
					className={styles["form"]}
					onSubmit={function submit(event) {
						event.preventDefault();

						if (budget === undefined) {
							return;
						}

						task.run(function ask() {
							return call("groups/update", { groupId: group.id, name: groupName, occasion, budget });
						}, onChanged);
					}}
				>
					<TextField label={t("groups.name")} value={groupName} onChange={setGroupName} required maxLength={limits.groupNameMaxLength} />
					<Select<Occasion>
						label={t("groups.occasion")}
						value={occasion}
						options={occasions.map(function toOption(value) {
							return { value, text: t(`occasions.${value}`) };
						})}
						onChange={setOccasion}
					/>
					<AmountField
						label={t("groups.budget", { currency: group.currency })}
						text={budgetText}
						onChange={setBudgetText}
						currency={group.currency}
						required={false}
					/>
					<div className={styles["actions"]}>
						<Button
							type="submit"
							disabled={
								task.busy ||
								budget === undefined ||
								(groupName.trim() === group.name && occasion === group.occasion && budget === group.budget)
							}
						>
							{t("actions.save")}
						</Button>
					</div>
				</form>
				<div className={styles["actions"]}>
					<Button
						disabled={task.busy}
						onPress={function leave() {
							task.run(function ask() {
								return call("groups/leave", { groupId: group.id });
							}, goHome);
						}}
					>
						{t("group.leave")}
					</Button>
					<Button
						kind="danger"
						icon="trash"
						onPress={function confirm() {
							setOpen({ kind: "delete" });
						}}
					>
						{t("group.delete")}
					</Button>
				</div>
			</section>
			{task.trouble ? <Problem>{troubleMessage(t, task.trouble)}</Problem> : undefined}
			{open.kind === "member" ? <MemberSheet group={group} member={open.member} onChanged={onChanged} onClose={close} /> : undefined}
			{open.kind === "delete" ? <DeleteGroupSheet group={group} onClose={close} /> : undefined}
		</div>
	);
}
