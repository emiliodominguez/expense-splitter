import { type ReactNode, useState } from "react";

import type { AccountDto } from "#contracts/accounts";
import { limits } from "#contracts/limits";
import { resetPath } from "#contracts/paths";

import { Button } from "../components/button";
import { Segmented } from "../components/choice";
import { TextField } from "../components/field";
import { Problem } from "../components/money";
import { call, type Outcome, troubleMessage } from "../lib/api";
import { useTranslation } from "../lib/i18n";
import { usePageTitle } from "../lib/page";
import { canUsePasskeys, signInWithPasskey } from "../lib/passkeys";
import { Link } from "../lib/router";
import { useSession } from "../lib/session";
import { useTask } from "../lib/task";

import styles from "./auth.module.scss";

type Mode = "sign-in" | "sign-up";

/**
 * The way in: sign in to an account or open one. Someone who arrived through an invitation is told it is waiting.
 *
 * @param props - Component props.
 * @param props.invited - Whether the person followed an invitation link.
 * @returns The screen.
 */
export function AuthScreen({ invited }: { readonly invited: boolean }): ReactNode {
	const { t, locale } = useTranslation();
	const session = useSession();
	const task = useTask();
	const [mode, setMode] = useState<Mode>(invited ? "sign-up" : "sign-in");
	const [email, setEmail] = useState("");
	const [name, setName] = useState("");
	const [password, setPassword] = useState("");
	const [dismissed, setDismissed] = useState(false);

	usePageTitle();

	return (
		<main className={styles["screen"]}>
			<header className={styles["intro"]}>
				<p className={styles["brand"]}>{t("app.name")}</p>
				<h1 className={styles["title"]}>{t(invited ? "auth.invited-title" : "home.title")}</h1>
				<p className={styles["body"]}>{t(invited ? "auth.invited-body" : "home.body")}</p>
			</header>
			<form
				className={styles["form"]}
				onSubmit={function submit(event) {
					event.preventDefault();
					setDismissed(false);

					task.run(function ask() {
						return mode === "sign-in"
							? call("accounts/sign-in", { email, password })
							: call("accounts/sign-up", { email, name, password, locale });
					}, session.signedIn);
				}}
			>
				<Segmented
					label={t("auth.mode")}
					value={mode}
					options={[
						{ value: "sign-in", text: t("auth.sign-in") },
						{ value: "sign-up", text: t("auth.sign-up") },
					]}
					onChange={setMode}
				/>
				{mode === "sign-up" ? (
					<TextField label={t("auth.name")} value={name} onChange={setName} autoComplete="name" required maxLength={limits.nameMaxLength} />
				) : undefined}
				<TextField label={t("auth.email")} value={email} onChange={setEmail} type="email" inputMode="email" autoComplete="email" required />
				<TextField
					label={t("auth.password")}
					value={password}
					onChange={setPassword}
					type="password"
					autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
					hint={mode === "sign-up" ? t("auth.password-hint", { minimum: limits.passwordMinLength }) : undefined}
					required
				/>
				{task.trouble ? <Problem>{troubleMessage(t, task.trouble)}</Problem> : undefined}
				<Button kind="primary" type="submit" busy={task.busy} wide>
					{t(mode === "sign-in" ? "auth.sign-in" : "auth.sign-up")}
				</Button>
				{mode === "sign-in" && canUsePasskeys() ? (
					<Button
						busy={task.busy}
						wide
						onPress={function withPasskey() {
							setDismissed(false);

							task.run(
								async function ask(): Promise<Outcome<AccountDto | undefined>> {
									const ended = await signInWithPasskey();

									if (ended.kind !== "cancelled") {
										return ended;
									}

									setDismissed(true);

									// Nothing was asked of the server that it refused: the person closed the device's own question.
									return { kind: "ok", value: undefined };
								},
								function enter(account) {
									if (account) {
										session.signedIn(account);
									}
								},
							);
						}}
					>
						{t("passkeys.sign-in")}
					</Button>
				) : undefined}
				{dismissed ? <output className={styles["body"]}>{t("passkeys.cancelled")}</output> : undefined}
				{mode === "sign-in" ? <Link to={resetPath}>{t("auth.forgot")}</Link> : undefined}
			</form>
		</main>
	);
}
