import { type ReactNode, useEffect, useState } from "react";

import { limits } from "#contracts/limits";
import type { PasskeyDto } from "#contracts/passkeys";

import { Button } from "../components/button";
import { TextField } from "../components/field";
import { Problem } from "../components/money";
import { call, type Trouble, troubleMessage } from "../lib/api";
import { dayOf, formatDay } from "../lib/dates";
import { useTranslation } from "../lib/i18n";
import { addPasskey, canUsePasskeys } from "../lib/passkeys";

import styles from "./forms.module.scss";

/**
 * How the last thing tried in the section ended, when there is something to say about it.
 */
type Said = { readonly kind: "added" } | { readonly kind: "cancelled" } | { readonly kind: "trouble"; readonly trouble: Trouble };

/**
 * One's passkeys: the ones the account holds, removing one, and adding one on this device with the account's password.
 *
 * @returns The section.
 */
export function Passkeys(): ReactNode {
	const { t, locale } = useTranslation();
	const [passkeys, setPasskeys] = useState<readonly PasskeyDto[]>();
	const [name, setName] = useState(t("passkeys.default-name"));
	const [password, setPassword] = useState("");
	const [busy, setBusy] = useState(false);
	const [said, setSaid] = useState<Said>();
	const usable = canUsePasskeys();

	useEffect(function load() {
		let current = true;

		void call("passkeys/list", {}).then(function show(listed) {
			if (current && listed.kind === "ok") {
				setPasskeys(listed.value.passkeys);
			}
		});

		return function stop() {
			current = false;
		};
	}, []);

	/**
	 * Remove a passkey and show the ones left.
	 *
	 * @param id - The passkey.
	 */
	function remove(id: string): void {
		setBusy(true);
		setSaid(undefined);

		void call("passkeys/remove", { id }).then(function show(removed) {
			setBusy(false);

			if (removed.kind === "ok") {
				setPasskeys(removed.value.passkeys);
			} else {
				setSaid({ kind: "trouble", trouble: removed });
			}
		});
	}

	return (
		<form
			className={styles["section"]}
			onSubmit={function submit(event) {
				event.preventDefault();
				setBusy(true);
				setSaid(undefined);

				void addPasskey(password, name, t("app.name")).then(function show(added) {
					setBusy(false);

					if (added.kind === "ok") {
						setPasskeys(added.value);
						setPassword("");
						setSaid({ kind: "added" });
					} else if (added.kind === "cancelled") {
						setSaid(added);
					} else {
						setSaid({ kind: "trouble", trouble: added });
					}
				});
			}}
		>
			<h2 className={styles["section-title"]}>{t("passkeys.title")}</h2>
			<p className={styles["note"]}>{t("passkeys.body")}</p>
			{passkeys?.length === 0 ? <p className={styles["hint"]}>{t("passkeys.none")}</p> : undefined}
			{passkeys && passkeys.length > 0 ? (
				<ul className={styles["rows"]} data-card="true">
					{passkeys.map(function row(passkey) {
						return (
							<li key={passkey.id} className={styles["row"]}>
								<span className={styles["row-text"]}>
									<span className={styles["row-name"]}>{passkey.name}</span>
									<span className={styles["hint"]}>
										{[
											t("passkeys.created", { date: formatDay(dayOf(passkey.createdAt), locale) }),
											passkey.lastUsedAt === null
												? t("passkeys.never-used")
												: t("passkeys.last-used", { date: formatDay(dayOf(passkey.lastUsedAt), locale) }),
										].join(" · ")}
									</span>
								</span>
								<Button
									kind="danger"
									icon="trash"
									label={t("passkeys.remove", { name: passkey.name })}
									disabled={busy}
									onPress={function press() {
										remove(passkey.id);
									}}
								/>
							</li>
						);
					})}
				</ul>
			) : undefined}
			{usable ? (
				<>
					<TextField label={t("passkeys.name")} value={name} onChange={setName} required maxLength={limits.passkeyNameMaxLength} />
					<TextField
						label={t("account.current-password")}
						value={password}
						onChange={setPassword}
						type="password"
						autoComplete="current-password"
						required
					/>
				</>
			) : (
				<p className={styles["hint"]}>{t("passkeys.unsupported")}</p>
			)}
			{said?.kind === "trouble" ? <Problem>{troubleMessage(t, said.trouble)}</Problem> : undefined}
			{said?.kind === "cancelled" ? <Problem>{t("passkeys.cancelled")}</Problem> : undefined}
			{usable ? (
				<div className={styles["actions"]}>
					<Button type="submit" busy={busy}>
						{t("passkeys.add")}
					</Button>
					{said?.kind === "added" ? <output className={styles["hint"]}>{t("passkeys.added")}</output> : undefined}
				</div>
			) : undefined}
		</form>
	);
}
