import { type ReactNode, useCallback, useMemo, useState } from "react";

import type { AccountDto } from "#contracts/accounts";
import { procedures } from "#contracts/api";
import { type Currency, currencySchema, type Occasion, occasions } from "#contracts/groups";
import { limits } from "#contracts/limits";

import { Button } from "../components/button";
import { TextField } from "../components/field";
import { Icon } from "../components/icon";
import { Problem, Standing } from "../components/money";
import { Select } from "../components/select";
import { Sheet } from "../components/sheet";
import { call, troubleMessage } from "../lib/api";
import { useTranslation } from "../lib/i18n";
import { usePageTitle } from "../lib/page";
import { groupPath, Link, navigate } from "../lib/router";
import { keptNames } from "../lib/store";
import { useLoaded, useTask } from "../lib/task";

import styles from "./groups.module.scss";

/**
 * The currency a new group most likely wants, from the language its maker reads.
 */
const likelyCurrency = { "es-AR": "ARS", en: "USD", "pt-BR": "BRL" } as const;

/**
 * The form that starts a group.
 *
 * @param props - Component props.
 * @param props.account - Who is starting it.
 * @param props.onClose - Told the form was dismissed.
 * @returns The sheet.
 */
function NewGroup({ account, onClose }: { readonly account: AccountDto; readonly onClose: () => void }): ReactNode {
	const { t, locale } = useTranslation();
	const task = useTask();

	const [operationId] = useState(function mint() {
		return crypto.randomUUID();
	});

	const [name, setName] = useState("");
	const [memberName, setMemberName] = useState(account.name);
	const [currency, setCurrency] = useState<Currency>(likelyCurrency[locale]);
	const [occasion, setOccasion] = useState<Occasion>("trip");
	const currencyNames = new Intl.DisplayNames(locale, { type: "currency" });

	return (
		<Sheet title={t("groups.new")} onClose={onClose}>
			<form
				className={styles["form"]}
				onSubmit={function submit(event) {
					event.preventDefault();

					task.run(
						function ask() {
							return call("groups/create", { operationId, name, currency, occasion, memberName });
						},
						function open(group) {
							navigate(groupPath(group.id));
						},
					);
				}}
			>
				<TextField
					label={t("groups.name")}
					value={name}
					onChange={setName}
					hint={t("groups.name-hint")}
					required
					maxLength={limits.groupNameMaxLength}
				/>
				<Select<Occasion>
					label={t("groups.occasion")}
					value={occasion}
					options={occasions.map(function toOption(value) {
						return { value, text: t(`occasions.${value}`) };
					})}
					onChange={setOccasion}
				/>
				<Select
					label={t("groups.currency")}
					value={currency}
					options={currencySchema.options.map(function toOption(code) {
						return { value: code, text: `${code} · ${currencyNames.of(code) ?? code}` };
					})}
					onChange={setCurrency}
				/>
				<TextField label={t("groups.member-name")} value={memberName} onChange={setMemberName} required maxLength={limits.nameMaxLength} />
				{task.trouble ? <Problem>{troubleMessage(t, task.trouble)}</Problem> : undefined}
				<Button kind="primary" type="submit" busy={task.busy} wide>
					{t("groups.create")}
				</Button>
			</form>
		</Sheet>
	);
}

/**
 * Home: the groups the person is in, with where they stand in each, and the way to start another.
 *
 * @param props - Component props.
 * @param props.account - Who is signed in.
 * @returns The screen.
 */
export function GroupsScreen({ account }: { readonly account: AccountDto }): ReactNode {
	const { t } = useTranslation();

	usePageTitle(t("groups.title"));

	const [creating, setCreating] = useState(false);

	const { loaded, reload } = useLoaded(
		useCallback(function ask() {
			return call("groups/list", {});
		}, []),
		useMemo(
			function keptAs() {
				// Kept on the device, to open the app without signal.
				return { name: keptNames.groups(account.id), schema: procedures["groups/list"].output };
			},
			[account.id],
		),
	);

	return (
		<section className={styles["screen"]}>
			<header className={styles["header"]}>
				<h1 className={styles["title"]}>{t("groups.title")}</h1>
				<span className={styles["main-action"]}>
					<Button
						kind="primary"
						icon="plus"
						onPress={function open() {
							setCreating(true);
						}}
					>
						{t("groups.new")}
					</Button>
				</span>
			</header>
			<div className={styles["body"]}>
				{loaded.kind === "loading" ? <p className={styles["note"]}>{t("status.loading")}</p> : undefined}
				{loaded.kind === "trouble" ? (
					<div className={styles["stack"]}>
						<Problem>{troubleMessage(t, loaded.trouble)}</Problem>
						<Button icon="refresh" onPress={reload}>
							{t("actions.retry")}
						</Button>
					</div>
				) : undefined}
				{loaded.kind === "ready" && loaded.age === "saved" ? (
					<output className={styles["notice"]}>{t("status.saved-copy")}</output>
				) : undefined}
				{loaded.kind === "ready" && loaded.value.groups.length === 0 ? (
					<div className={styles["empty"]}>
						<p className={styles["empty-title"]}>{t("groups.empty-title")}</p>
						<p className={styles["note"]}>{t("groups.empty-body")}</p>
					</div>
				) : undefined}
				{loaded.kind === "ready" && loaded.value.groups.length > 0 ? (
					<ul className={styles["list"]}>
						{loaded.value.groups.map(function toRow(group) {
							return (
								<li key={group.id}>
									<Link to={groupPath(group.id)} className={styles["row"] ?? ""}>
										<span className={styles["row-main"]}>
											<span className={styles["row-name"]}>{group.name}</span>
											<span className={styles["row-meta"]}>
												{t("groups.meta", {
													occasion: t(`occasions.${group.occasion}`),
													people: t("groups.people", { count: group.memberCount }),
												})}
											</span>
										</span>
										<span className={styles["row-standing"]}>
											<Standing amount={group.balance} currency={group.currency} who="you" />
										</span>
										<Icon name="chevron-right" />
									</Link>
								</li>
							);
						})}
					</ul>
				) : undefined}
			</div>
			{creating ? (
				<NewGroup
					account={account}
					onClose={function close() {
						setCreating(false);
					}}
				/>
			) : undefined}
		</section>
	);
}
