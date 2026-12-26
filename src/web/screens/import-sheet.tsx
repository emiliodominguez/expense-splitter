import { type ReactNode, useRef, useState } from "react";

import type { GroupDto } from "#contracts/groups";

import { Button } from "../components/button";
import { Problem } from "../components/money";
import { Select } from "../components/select";
import { Sheet } from "../components/sheet";
import { call, type Outcome, troubleMessage } from "../lib/api";
import { useTranslation } from "../lib/i18n";
import { type ImportCall, importCalls, type ImportPlan, readSplitwise, type SkipReason } from "../lib/import";
import { memberLabel } from "../lib/members";
import { useTask } from "../lib/task";

import styles from "./forms.module.scss";

// The choice that stands for a person the group does not have yet.
const newPerson = "";

// A group's export is a few kilobytes; anything far larger is not one.
const maxFileBytes = 2 * 1024 * 1024;

const skipReasons: readonly SkipReason[] = ["other-currency", "several-payers", "unreadable"];

/**
 * Send one call of an import.
 *
 * @param item - The call.
 * @returns How it ended, with the group as it is after it.
 */
async function send(item: ImportCall): Promise<Outcome<GroupDto>> {
	return item.name === "expenses/add" ? call("expenses/add", item.input) : call("payments/add", item.input);
}

/**
 * The member a person of the file most likely is: the one with the same name, whatever its letter case.
 *
 * @param group - The group.
 * @param name - The person's name in the file.
 * @returns The member, or the choice of a new person.
 */
function likelyMember(group: GroupDto, name: string): string {
	const lowered = name.toLocaleLowerCase();

	return (
		group.members.find(function hasName(member) {
			return member.name.toLocaleLowerCase() === lowered;
		})?.id ?? newPerson
	);
}

/**
 * Bring what a file holds into a group: say which member each person of the file is, then send every entry, one after
 * the other. A cut leaves what was sent in the group; starting again sends the rest and adds nothing twice.
 *
 * @param props - Component props.
 * @param props.group - The group.
 * @param props.plan - What the file holds.
 * @param props.onChanged - Told the group as it is after the entries arrive.
 * @param props.onClose - Called when the sheet is dismissed.
 * @returns The sheet.
 */
function ImportSheet({
	group,
	plan,
	onChanged,
	onClose,
}: {
	readonly group: GroupDto;
	readonly plan: ImportPlan;
	readonly onChanged: (group: GroupDto) => void;
	readonly onClose: () => void;
}): ReactNode {
	const { t } = useTranslation();
	const task = useTask();

	const [choices, setChoices] = useState<readonly string[]>(function guess() {
		return plan.people.map(function toChoice(name) {
			return likelyMember(group, name);
		});
	});

	// One operation per new person and per entry, made once: sending again names the same operations.
	const [operations] = useState(function name() {
		return { people: plan.people.map(() => crypto.randomUUID()), entries: plan.entries.map(() => crypto.randomUUID()) };
	});

	const [sent, setSent] = useState(0);
	// How many entries the server already has, so starting again after a cut sends only the rest.
	const arrived = useRef(0);
	const [finished, setFinished] = useState(false);
	const total = plan.entries.length;

	const chosen = choices.filter(function isMember(choice) {
		return choice !== newPerson;
	});

	const clash = new Set(chosen).size !== chosen.length;

	const payments = plan.entries.filter(function isPayment(entry) {
		return entry.kind === "payment";
	}).length;

	/**
	 * Add the people the group does not have, then send every entry.
	 *
	 * @returns How it ended, with the group as it is at the end.
	 */
	async function bring(): Promise<Outcome<GroupDto>> {
		const memberOf = [...choices];
		let latest = group;

		for (const [person, name] of plan.people.entries()) {
			if (memberOf[person] === newPerson) {
				const known = new Set(latest.members.map((member) => member.id));
				// One person at a time: the next one is told apart from those already added.
				// oxlint-disable-next-line no-await-in-loop
				const added = await call("members/add", { operationId: operations.people[person] ?? "", groupId: group.id, name });

				if (added.kind !== "ok") {
					return added;
				}

				const member =
					added.value.members.find((candidate) => !known.has(candidate.id)) ??
					added.value.members.find((candidate) => candidate.name === name && !memberOf.includes(candidate.id));

				if (!member) {
					return { kind: "unreachable" };
				}

				memberOf[person] = member.id;
				latest = added.value;
				setChoices([...memberOf]);
			}
		}

		const calls = importCalls(plan, group.id, memberOf, operations.entries);

		if (!calls) {
			return { kind: "unreachable" };
		}

		for (const [index, item] of calls.entries()) {
			if (index >= arrived.current) {
				// In the order they happened, and one at a time, so a cut leaves a ledger that makes sense.
				// oxlint-disable-next-line no-await-in-loop
				const outcome = await send(item);

				if (outcome.kind !== "ok") {
					return outcome;
				}

				latest = outcome.value;
				arrived.current = index + 1;
				setSent(index + 1);
			}
		}

		return { kind: "ok", value: latest };
	}

	return (
		<Sheet title={t("import.title")} onClose={onClose}>
			<div className={styles["form"]}>
				<p className={styles["note"]}>{t("import.found", { expenses: total - payments, payments })}</p>
				{plan.skipped.length > 0 ? (
					<div className={styles["section"]}>
						<p className={styles["hint"]}>{t("import.skipped", { count: plan.skipped.length })}</p>
						<ul className={styles["rows"]}>
							{skipReasons.map(function toLine(reason) {
								const count = plan.skipped.filter((row) => row.reason === reason).length;

								return count > 0 ? (
									<li key={reason} className={styles["hint"]}>
										{t(`import.reason.${reason}`, { count, currency: group.currency })}
									</li>
								) : undefined;
							})}
						</ul>
					</div>
				) : undefined}
				{total > 0 && !finished ? (
					<fieldset className={styles["group"]} disabled={task.busy}>
						<legend className={styles["legend"]}>{t("import.people")}</legend>
						{plan.people.map(function toChoice(name, person) {
							return (
								<Select
									key={name}
									label={t("import.person", { name })}
									value={choices[person] ?? newPerson}
									options={[
										{ value: newPerson, text: t("import.new-person") },
										...group.members.map(function toOption(member) {
											return { value: member.id, text: memberLabel(t, group, member) };
										}),
									]}
									onChange={function choose(value) {
										setChoices(choices.with(person, value));
									}}
								/>
							);
						})}
					</fieldset>
				) : undefined}
				{clash ? <p className={styles["hint"]}>{t("import.same-member")}</p> : undefined}
				{task.busy || (sent > 0 && !finished) ? (
					<output className={styles["hint"]}>{t("import.progress", { done: sent, total })}</output>
				) : undefined}
				{finished ? <output className={styles["note"]}>{t("import.done", { count: total })}</output> : undefined}
				{task.trouble ? <Problem>{troubleMessage(t, task.trouble)}</Problem> : undefined}
				{finished || total === 0 ? (
					<Button kind="primary" onPress={onClose} wide>
						{t("actions.close")}
					</Button>
				) : (
					<Button
						kind="primary"
						icon="download"
						busy={task.busy}
						disabled={clash}
						wide
						onPress={function start() {
							task.run(bring, function done(changed) {
								setFinished(true);
								onChanged(changed);
							});
						}}
					>
						{t("import.start")}
					</Button>
				)}
			</div>
		</Sheet>
	);
}

/**
 * Bring a group's history from another app: pick its export, check who is who, and send it.
 *
 * @param props - Component props.
 * @param props.group - The group.
 * @param props.onChanged - Told the group as it is after the entries arrive.
 * @returns The section.
 */
export function ImportSection({ group, onChanged }: { readonly group: GroupDto; readonly onChanged: (group: GroupDto) => void }): ReactNode {
	const { t } = useTranslation();
	const picker = useRef<HTMLInputElement>(null);
	const [plan, setPlan] = useState<ImportPlan | "not-an-export">();

	/**
	 * Read the file the person picked.
	 *
	 * @param file - The file.
	 */
	async function read(file: File): Promise<void> {
		setPlan((file.size <= maxFileBytes ? readSplitwise(await file.text(), group.currency) : undefined) ?? "not-an-export");
	}

	return (
		<section className={styles["subsection"]}>
			<h3 className={styles["subsection-title"]}>{t("import.title")}</h3>
			<p className={styles["note"]}>{t("import.body")}</p>
			<input
				ref={picker}
				type="file"
				accept=".csv,text/csv"
				hidden
				onChange={function picked(event) {
					const [file] = event.target.files ?? [];

					// The same file can be picked again after a look at it.
					event.target.value = "";

					if (file) {
						void read(file);
					}
				}}
			/>
			{plan === "not-an-export" ? <Problem>{t("import.not-an-export")}</Problem> : undefined}
			<div className={styles["actions"]}>
				<Button
					icon="download"
					onPress={function pick() {
						picker.current?.click();
					}}
				>
					{t("import.pick")}
				</Button>
			</div>
			{plan !== undefined && plan !== "not-an-export" ? (
				<ImportSheet
					group={group}
					plan={plan}
					onChanged={onChanged}
					onClose={function close() {
						setPlan(undefined);
					}}
				/>
			) : undefined}
		</section>
	);
}
