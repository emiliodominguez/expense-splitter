import type { ReactNode } from "react";

import type { AccountDto } from "#contracts/accounts";

import { Icon } from "../components/icon";
import { useTranslation } from "../lib/i18n";
import { Link } from "../lib/router";

import styles from "./shell.module.scss";

/**
 * The frame every signed-in screen sits in: the app's name leading home, and the way to one's account.
 *
 * @param props - Component props.
 * @param props.account - Who is signed in.
 * @param props.children - The screen.
 * @returns The frame.
 */
export function Shell({ account, children }: { readonly account: AccountDto; readonly children: ReactNode }): ReactNode {
	const { t } = useTranslation();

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
			<main className={styles["main"]}>{children}</main>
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
	return (
		<section className={styles["message"]}>
			<h1 className={styles["message-title"]}>{title}</h1>
			<p className={styles["message-body"]}>{body}</p>
			{children}
		</section>
	);
}
