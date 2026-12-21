import { type ReactNode, useCallback, useEffect, useId, useState } from "react";

import type { AccountDto } from "#contracts/accounts";
import { limits } from "#contracts/limits";

import { Button } from "../components/button";
import { Radio } from "../components/choice";
import { TextField } from "../components/field";
import { Problem } from "../components/money";
import { call, troubleMessage } from "../lib/api";
import { useTranslation } from "../lib/i18n";
import { usePageTitle } from "../lib/page";
import { groupPath, Link, navigate } from "../lib/router";
import { useLoaded, useTask } from "../lib/task";

import styles from "./forms.module.scss";

/**
 * How the person means to join: as someone new, or by taking over a name the group already keeps.
 */
type Choice = { readonly kind: "new" } | { readonly kind: "claim"; readonly memberId: string };

/**
 * Where an invitation link leads: the group it is for, and how to come in — as one of the names the group already keeps
 * accounts for, or as someone new.
 *
 * @param props - Component props.
 * @param props.token - The invitation's secret.
 * @param props.account - Who is signed in.
 * @returns The screen.
 */
export function JoinScreen({ token, account }: { readonly token: string; readonly account: AccountDto }): ReactNode {
	const { t } = useTranslation();
	const task = useTask();
	const choiceName = useId();
	const [choice, setChoice] = useState<Choice>({ kind: "new" });
	const [name, setName] = useState(account.name);

	const { loaded } = useLoaded(
		useCallback(
			function ask() {
				return call("groups/open-invite", { token });
			},
			[token],
		),
	);

	const memberOf = loaded.kind === "ready" && loaded.value.kind === "member" ? loaded.value.groupId : undefined;

	usePageTitle(loaded.kind === "ready" && loaded.value.kind === "invited" ? loaded.value.groupName : undefined);

	useEffect(
		function enterOwnGroup() {
			if (memberOf !== undefined) {
				navigate(groupPath(memberOf), "replace");
			}
		},
		[memberOf],
	);

	if (loaded.kind === "trouble") {
		return (
			<div className={styles["narrow"]}>
				<Problem>{troubleMessage(t, loaded.trouble)}</Problem>
				<Link to="/">{t("not-found.home")}</Link>
			</div>
		);
	}

	if (loaded.kind === "loading" || loaded.value.kind === "member") {
		return <p className={styles["note"]}>{t("status.loading")}</p>;
	}

	const invitation = loaded.value;

	return (
		<form
			className={styles["narrow"]}
			onSubmit={function submit(event) {
				event.preventDefault();

				task.run(
					function ask() {
						return call("groups/join", { token, as: choice.kind === "new" ? { kind: "new", name } : choice });
					},
					function enter(group) {
						navigate(groupPath(group.id), "replace");
					},
				);
			}}
		>
			<header className={styles["section"]}>
				<p className={styles["legend"]}>{t("join.eyebrow")}</p>
				<h1 className={styles["page-title"]}>{invitation.groupName}</h1>
				<p className={styles["note"]}>{t(invitation.unclaimed.length > 0 ? "join.body-claim" : "join.body")}</p>
			</header>
			{invitation.unclaimed.length > 0 ? (
				<fieldset className={styles["group"]}>
					<legend className={styles["legend"]}>{t("join.who")}</legend>
					{invitation.unclaimed.map(function toChoice(member) {
						return (
							<Radio
								key={member.id}
								name={choiceName}
								checked={choice.kind === "claim" && choice.memberId === member.id}
								onChoose={function choose() {
									setChoice({ kind: "claim", memberId: member.id });
								}}
							>
								{t("join.claim", { name: member.name })}
							</Radio>
						);
					})}
					<Radio
						name={choiceName}
						checked={choice.kind === "new"}
						onChoose={function choose() {
							setChoice({ kind: "new" });
						}}
					>
						{t("join.new")}
					</Radio>
				</fieldset>
			) : undefined}
			{choice.kind === "new" ? (
				<TextField label={t("groups.member-name")} value={name} onChange={setName} required maxLength={limits.nameMaxLength} />
			) : undefined}
			{task.trouble ? <Problem>{troubleMessage(t, task.trouble)}</Problem> : undefined}
			<Button kind="primary" type="submit" busy={task.busy} wide>
				{t("join.enter")}
			</Button>
		</form>
	);
}
