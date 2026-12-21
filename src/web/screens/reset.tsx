import { type ReactNode, useEffect, useState } from "react";

import { limits } from "#contracts/limits";
import { resetPath } from "#contracts/paths";

import { Button } from "../components/button";
import { TextField } from "../components/field";
import { Problem } from "../components/money";
import { call, troubleMessage } from "../lib/api";
import { useTranslation } from "../lib/i18n";
import { usePageTitle } from "../lib/page";
import { Link, navigate } from "../lib/router";
import { useSession } from "../lib/session";
import { useTask } from "../lib/task";

import styles from "./auth.module.scss";

/**
 * Ask for a link to choose a new password. The answer is the same whether or not the address has an account.
 *
 * @returns The form, then the note that a link may be on its way.
 */
function AskForLink(): ReactNode {
	const { t } = useTranslation();
	const task = useTask();
	const [email, setEmail] = useState("");
	const [sent, setSent] = useState(false);

	usePageTitle(t("reset.ask-title"));

	return (
		<main className={styles["screen"]}>
			<header className={styles["intro"]}>
				<p className={styles["brand"]}>{t("app.name")}</p>
				<h1 className={styles["title"]}>{t("reset.ask-title")}</h1>
				<p className={styles["body"]}>{t("reset.ask-body")}</p>
			</header>
			<form
				className={styles["form"]}
				onSubmit={function submit(event) {
					event.preventDefault();
					setSent(false);

					task.run(
						function ask() {
							return call("accounts/request-reset", { email });
						},
						function show() {
							setSent(true);
						},
					);
				}}
			>
				<TextField label={t("auth.email")} value={email} onChange={setEmail} type="email" inputMode="email" autoComplete="email" required />
				{task.trouble ? <Problem>{troubleMessage(t, task.trouble)}</Problem> : undefined}
				{sent ? <output className={styles["body"]}>{t("reset.sent")}</output> : undefined}
				<Button kind="primary" type="submit" busy={task.busy} wide>
					{t("reset.send")}
				</Button>
				<Link to="/">{t("reset.back")}</Link>
			</form>
		</main>
	);
}

/**
 * Choose a new password with the secret of a mailed link.
 *
 * @param props - Component props.
 * @param props.token - The link's secret.
 * @param props.onAskAgain - Called when the person wants another link, because this one stopped working.
 * @returns The form.
 */
function ChoosePassword({ token, onAskAgain }: { readonly token: string; readonly onAskAgain: () => void }): ReactNode {
	const { t } = useTranslation();
	const session = useSession();
	const task = useTask();
	const [newPassword, setNewPassword] = useState("");

	usePageTitle(t("reset.title"));

	return (
		<main className={styles["screen"]}>
			<header className={styles["intro"]}>
				<p className={styles["brand"]}>{t("app.name")}</p>
				<h1 className={styles["title"]}>{t("reset.title")}</h1>
			</header>
			<form
				className={styles["form"]}
				onSubmit={function submit(event) {
					event.preventDefault();

					task.run(
						function ask() {
							return call("accounts/reset-password", { token, newPassword });
						},
						function enter(account) {
							navigate("/", "replace");
							session.signedIn(account);
						},
					);
				}}
			>
				<TextField
					label={t("account.new-password")}
					value={newPassword}
					onChange={setNewPassword}
					type="password"
					autoComplete="new-password"
					hint={t("auth.password-hint", { minimum: limits.passwordMinLength })}
					required
				/>
				{task.trouble ? <Problem>{troubleMessage(t, task.trouble)}</Problem> : undefined}
				<Button kind="primary" type="submit" busy={task.busy} wide>
					{t("reset.save")}
				</Button>
				<Button kind="bare" onPress={onAskAgain}>
					{t("reset.send")}
				</Button>
			</form>
		</main>
	);
}

/**
 * The secret a mailed link carries after its `#`.
 *
 * @returns The secret, or an empty text when the page was not opened from a link.
 */
function tokenInAddress(): string {
	return location.hash.slice(1);
}

/**
 * Where a forgotten password is replaced: opened plainly it asks for a link; opened from a mailed link it takes the new
 * password. The link's secret is taken out of the address at once, so it does not stay in the browser's history.
 *
 * @returns The screen.
 */
export function ResetScreen(): ReactNode {
	const [token, setToken] = useState(tokenInAddress);

	useEffect(function hideSecret() {
		if (tokenInAddress() !== "") {
			history.replaceState(undefined, "", resetPath);
		}
	}, []);

	return token === "" ? (
		<AskForLink />
	) : (
		<ChoosePassword
			token={token}
			onAskAgain={function askAgain() {
				setToken("");
			}}
		/>
	);
}
