import { type ReactNode, useEffect, useRef, useState } from "react";

import type { AccountDto } from "#contracts/accounts";
import { limits } from "#contracts/limits";
import { type Locale, locales } from "#locales/types";

import { Avatar } from "../components/avatar";
import { Button } from "../components/button";
import { TextField } from "../components/field";
import { Problem } from "../components/money";
import { Select } from "../components/select";
import { Sheet } from "../components/sheet";
import { call, troubleMessage } from "../lib/api";
import { shrinkPicture } from "../lib/avatar";
import { forgetAccount } from "../lib/device";
import { install, useInstallWay } from "../lib/device-app";
import { useTranslation } from "../lib/i18n";
import { type NotifyState, readNotifyState, turnOffNotifications, turnOnNotifications } from "../lib/notifications";
import { usePageTitle } from "../lib/page";
import { navigate } from "../lib/router";
import { useSession } from "../lib/session";
import { useTask } from "../lib/task";
import { Passkeys } from "./passkeys";

import styles from "./forms.module.scss";

/**
 * Change one's name and the language the app speaks.
 *
 * @param props - Component props.
 * @param props.account - Who is signed in.
 * @returns The form.
 */
function Profile({ account }: { readonly account: AccountDto }): ReactNode {
	const { t } = useTranslation();
	const session = useSession();
	const task = useTask();
	const [name, setName] = useState(account.name);
	const [language, setLanguage] = useState<Locale>(account.locale);
	const [paymentAlias, setPaymentAlias] = useState(account.paymentAlias ?? "");
	const [saved, setSaved] = useState(false);

	return (
		<form
			className={styles["section"]}
			onSubmit={function submit(event) {
				event.preventDefault();
				setSaved(false);

				task.run(
					function ask() {
						// Nothing typed means the person does not say where.
						return call("accounts/update-profile", {
							name,
							locale: language,
							paymentAlias: paymentAlias.trim() === "" ? null : paymentAlias,
						});
					},
					function show(updated) {
						session.signedIn(updated);
						setSaved(true);
					},
				);
			}}
		>
			<h2 className={styles["section-title"]}>{t("account.profile")}</h2>
			<p className={styles["note"]}>{account.email}</p>
			<TextField label={t("auth.name")} value={name} onChange={setName} autoComplete="name" required maxLength={limits.nameMaxLength} />
			<Select
				label={t("account.language")}
				value={language}
				options={locales.map(function toOption(locale) {
					return { value: locale, text: t(`languages.${locale}`) };
				})}
				onChange={setLanguage}
			/>
			<TextField
				label={t("account.payment-alias")}
				value={paymentAlias}
				onChange={setPaymentAlias}
				hint={t("account.payment-alias-hint")}
				maxLength={limits.paymentAliasMaxLength}
			/>
			{task.trouble ? <Problem>{troubleMessage(t, task.trouble)}</Problem> : undefined}
			<div className={styles["actions"]}>
				<Button kind="primary" type="submit" busy={task.busy}>
					{t("actions.save")}
				</Button>
				{saved ? <output className={styles["hint"]}>{t("account.saved")}</output> : undefined}
			</div>
		</form>
	);
}

/**
 * Choose, change or take off the picture one wears.
 *
 * @param props - Component props.
 * @param props.account - Who is signed in.
 * @returns The section.
 */
function Picture({ account }: { readonly account: AccountDto }): ReactNode {
	const { t } = useTranslation();
	const session = useSession();
	const task = useTask();
	const picker = useRef<HTMLInputElement>(null);
	const [unreadable, setUnreadable] = useState(false);

	/**
	 * Wear the picture in a file, once it is small enough to send.
	 *
	 * @param file - What was picked.
	 */
	async function wear(file: File): Promise<void> {
		const image = await shrinkPicture(file);

		if (image === undefined) {
			setUnreadable(true);

			return;
		}

		task.run(function ask() {
			return call("accounts/set-avatar", { image });
		}, session.signedIn);
	}

	return (
		<section className={styles["section"]}>
			<h2 className={styles["section-title"]}>{t("account.picture")}</h2>
			<p className={styles["note"]}>{t("account.picture-hint")}</p>
			<input
				ref={picker}
				type="file"
				accept="image/*"
				hidden
				onChange={function picked(event) {
					const [file] = event.target.files ?? [];

					// The same file can be picked again after a failed try.
					event.target.value = "";
					setUnreadable(false);

					if (file) {
						void wear(file);
					}
				}}
			/>
			<div className={styles["picture-row"]}>
				<Avatar name={account.name} avatar={account.avatar} size="large" />
				<div className={styles["actions"]}>
					<Button
						busy={task.busy}
						onPress={function choose() {
							picker.current?.click();
						}}
					>
						{t(account.avatar === null ? "account.picture-choose" : "account.picture-change")}
					</Button>
					{account.avatar === null ? undefined : (
						<Button
							kind="bare"
							icon="trash"
							onPress={function remove() {
								setUnreadable(false);

								task.run(function ask() {
									return call("accounts/remove-avatar", {});
								}, session.signedIn);
							}}
						>
							{t("account.picture-remove")}
						</Button>
					)}
				</div>
			</div>
			{unreadable ? <Problem>{t("account.picture-unreadable")}</Problem> : undefined}
			{task.trouble ? <Problem>{troubleMessage(t, task.trouble)}</Problem> : undefined}
		</section>
	);
}

/**
 * Replace one's password, proving the current one.
 *
 * @returns The form.
 */
function PasswordChange(): ReactNode {
	const { t } = useTranslation();
	const task = useTask();
	const [currentPassword, setCurrentPassword] = useState("");
	const [newPassword, setNewPassword] = useState("");
	const [saved, setSaved] = useState(false);

	return (
		<form
			className={styles["section"]}
			onSubmit={function submit(event) {
				event.preventDefault();
				setSaved(false);

				task.run(
					function ask() {
						return call("accounts/change-password", { currentPassword, newPassword });
					},
					function clear() {
						setCurrentPassword("");
						setNewPassword("");
						setSaved(true);
					},
				);
			}}
		>
			<h2 className={styles["section-title"]}>{t("account.password")}</h2>
			<TextField
				label={t("account.current-password")}
				value={currentPassword}
				onChange={setCurrentPassword}
				type="password"
				autoComplete="current-password"
				required
			/>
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
			<div className={styles["actions"]}>
				<Button type="submit" busy={task.busy}>
					{t("account.change-password")}
				</Button>
				{saved ? <output className={styles["hint"]}>{t("account.password-saved")}</output> : undefined}
			</div>
		</form>
	);
}

/**
 * Ask the person whether to install the app.
 */
function askToInstall(): void {
	void install();
}

/**
 * Put the app on this device's home screen: with the browser's own question where it offers one, and with the steps to
 * follow where it does not.
 *
 * @returns The section.
 */
function Install(): ReactNode {
	const { t } = useTranslation();
	const way = useInstallWay();

	return (
		<section className={styles["section"]}>
			<h2 className={styles["section-title"]}>{t("install.title")}</h2>
			<p className={styles["note"]}>{t(way === "installed" ? "install.done" : "install.body")}</p>
			{way === "ios" ? <p className={styles["hint"]}>{t("install.ios")}</p> : undefined}
			{way === "menu" ? <p className={styles["hint"]}>{t("install.other")}</p> : undefined}
			{way === "prompt" ? (
				<div className={styles["actions"]}>
					<Button icon="download" onPress={askToInstall}>
						{t("install.action")}
					</Button>
				</div>
			) : undefined}
		</section>
	);
}

/**
 * Be told on this device about what happens in one's groups, or stop being told.
 *
 * @returns The section.
 */
function Notifications(): ReactNode {
	const { t } = useTranslation();
	const [state, setState] = useState<NotifyState | "failed">();
	const [busy, setBusy] = useState(false);

	useEffect(function read() {
		let current = true;

		void readNotifyState().then(function show(now) {
			if (current) {
				setState(now);
			}
		});

		return function stop() {
			current = false;
		};
	}, []);

	/**
	 * Turn notifications on or off and show where the device stands afterwards.
	 *
	 * @param change - Does the turning.
	 */
	function turn(change: () => Promise<NotifyState | "failed">): void {
		setBusy(true);

		void change().then(function show(after) {
			setState(after);
			setBusy(false);
		});
	}

	return (
		<section className={styles["section"]}>
			<h2 className={styles["section-title"]}>{t("notifications.title")}</h2>
			<p className={styles["note"]}>{t(state === "on" ? "notifications.enabled" : "notifications.body")}</p>
			{state === "ios" ? <p className={styles["hint"]}>{t("notifications.ios")}</p> : undefined}
			{state === "unsupported" ? <p className={styles["hint"]}>{t("notifications.unsupported")}</p> : undefined}
			{state === "denied" ? <p className={styles["hint"]}>{t("notifications.denied")}</p> : undefined}
			{state === "failed" ? <Problem>{t("notifications.failed")}</Problem> : undefined}
			{state === "off" || state === "failed" ? (
				<div className={styles["actions"]}>
					<Button
						busy={busy}
						onPress={function turnOn() {
							turn(turnOnNotifications);
						}}
					>
						{t("notifications.on")}
					</Button>
				</div>
			) : undefined}
			{state === "on" ? (
				<div className={styles["actions"]}>
					<Button
						busy={busy}
						onPress={function turnOff() {
							turn(turnOffNotifications);
						}}
					>
						{t("notifications.off")}
					</Button>
				</div>
			) : undefined}
		</section>
	);
}

/**
 * One's account: profile, password, signing out and deleting it.
 *
 * @param props - Component props.
 * @param props.account - Who is signed in.
 * @returns The screen.
 */
export function AccountScreen({ account }: { readonly account: AccountDto }): ReactNode {
	const { t } = useTranslation();

	usePageTitle(t("account.title"));

	const session = useSession();
	const task = useTask();
	const [deleting, setDeleting] = useState(false);
	const [password, setPassword] = useState("");

	/**
	 * Leave the signed-in part of the app.
	 */
	function leave(): void {
		navigate("/", "replace");
		session.signedOut();
	}

	/**
	 * Leave for good: the account is gone, and so is everything of it on this device.
	 */
	function leaveForGood(): void {
		leave();
		void forgetAccount(account.id);
	}

	return (
		<div className={styles["page"]}>
			<header className={styles["page-hero"]}>
				<h1 className={styles["page-title"]}>{t("account.title")}</h1>
			</header>
			<div className={styles["page-body"]}>
				<div className={styles["narrow"]}>
					<Picture account={account} />
					<Profile account={account} />
					<PasswordChange />
					<Passkeys />
					<Install />
					<Notifications />
					<section className={styles["section"]}>
						<h2 className={styles["section-title"]}>{t("account.session")}</h2>
						{task.trouble && !deleting ? <Problem>{troubleMessage(t, task.trouble)}</Problem> : undefined}
						<div className={styles["actions"]}>
							<Button
								busy={task.busy && !deleting}
								onPress={function signOut() {
									task.run(async function ask() {
										// Whoever uses this device next is not told what this account's groups are up to.
										await turnOffNotifications();

										return call("accounts/sign-out", {});
									}, leave);
								}}
							>
								{t("account.sign-out")}
							</Button>
							<Button
								kind="danger"
								icon="trash"
								onPress={function confirm() {
									setDeleting(true);
								}}
							>
								{t("account.delete")}
							</Button>
						</div>
					</section>
					{deleting ? (
						<Sheet
							title={t("account.delete-title")}
							onClose={function close() {
								setDeleting(false);
							}}
						>
							<form
								className={styles["form"]}
								onSubmit={function submit(event) {
									event.preventDefault();

									task.run(function ask() {
										return call("accounts/delete", { password });
									}, leaveForGood);
								}}
							>
								<p className={styles["note"]}>{t("account.delete-body")}</p>
								<TextField
									label={t("auth.password")}
									value={password}
									onChange={setPassword}
									type="password"
									autoComplete="current-password"
									required
								/>
								{task.trouble ? <Problem>{troubleMessage(t, task.trouble)}</Problem> : undefined}
								<Button kind="danger" type="submit" icon="trash" busy={task.busy} wide>
									{t("account.delete")}
								</Button>
							</form>
						</Sheet>
					) : undefined}
				</div>
			</div>
		</div>
	);
}
