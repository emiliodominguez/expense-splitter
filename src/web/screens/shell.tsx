import { type ReactNode, useEffect, useRef } from "react";

import type { AccountDto } from "#contracts/accounts";

import { Button } from "../components/button";
import { Icon } from "../components/icon";
import { useUpdateReady } from "../lib/device-app";
import { useTranslation } from "../lib/i18n";
import { claimNotifications } from "../lib/notifications";
import { usePageTitle } from "../lib/page";
import { Link, usePath } from "../lib/router";

import styles from "./shell.module.scss";

/**
 * Load the page again, which shows the newest version of the app.
 */
function reload(): void {
	location.reload();
}

/**
 * The frame every signed-in screen sits in: the app's name leading home, the way to one's account, and on a phone
 * the tabs along the bottom.
 *
 * @param props - Component props.
 * @param props.account - Who is signed in.
 * @param props.children - The screen.
 * @returns The frame.
 */
export function Shell({ account, children }: { readonly account: AccountDto; readonly children: ReactNode }): ReactNode {
	const { t } = useTranslation();
	const updateReady = useUpdateReady();
	const path = usePath();
	const main = useRef<HTMLElement>(null);
	const shownPath = useRef(path);

	// The shell is put up anew for whoever signs in, so this runs once per person using the device.
	useEffect(function claim() {
		void claimNotifications();
	}, []);

	useEffect(
		function focusNewScreen() {
			if (shownPath.current !== path) {
				shownPath.current = path;
				main.current?.focus();
			}
		},
		[path],
	);

	return (
		<div className={styles["shell"]}>
			<header className={styles["bar"]}>
				<Link to="/" className={styles["brand"] ?? ""}>
					{t("app.name")}
				</Link>
				<Link to="/account" className={styles["account"] ?? ""} label={t("account.open", { name: account.name })}>
					<Icon name="user" />
					<span className={styles["account-name"]}>{account.name}</span>
				</Link>
			</header>
			{updateReady ? (
				<output className={styles["update"]}>
					<span>{t("update.ready")}</span>
					<Button icon="refresh" onPress={reload}>
						{t("update.reload")}
					</Button>
				</output>
			) : undefined}
			<main ref={main} className={styles["main"]} tabIndex={-1}>
				{children}
			</main>
			<nav className={styles["nav"]} aria-label={t("nav.label")}>
				<Link to="/" className={styles["tab"] ?? ""} current={path !== "/account"}>
					<Icon name="home" />
					{t("nav.groups")}
				</Link>
				<Link to="/account" className={styles["tab"] ?? ""} current={path === "/account"}>
					<Icon name="user" />
					{t("nav.account")}
				</Link>
			</nav>
		</div>
	);
}

/**
 * A screen that only says something: while loading, when the server cannot be reached, when a page does not exist.
 *
 * @param props - Component props.
 * @param props.title - What it is about.
 * @param props.body - What it says.
 * @param props.children - What the person can do about it.
 * @returns The screen.
 */
export function Message({ title, body, children }: { readonly title: string; readonly body: string; readonly children?: ReactNode }): ReactNode {
	usePageTitle();

	return (
		<section className={styles["message"]}>
			<h1 className={styles["message-title"]}>{title}</h1>
			<p className={styles["message-body"]}>{body}</p>
			{children}
		</section>
	);
}
