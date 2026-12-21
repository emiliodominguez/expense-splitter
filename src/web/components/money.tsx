import type { ReactNode } from "react";

import type { Currency } from "#contracts/groups";

import { useTranslation } from "../lib/i18n";
import { formatMoney, magnitude, standing } from "../lib/money";

import styles from "./money.module.scss";

/**
 * An amount of money, in figures that line up in columns.
 *
 * @param props - Component props.
 * @param props.amount - Minor units, in digits.
 * @param props.currency - Its currency.
 * @returns The amount.
 */
export function Money({ amount, currency }: { readonly amount: string; readonly currency: Currency }): ReactNode {
	const { locale } = useTranslation();

	return <span className={styles["money"]}>{formatMoney(amount, currency, locale)}</span>;
}

/**
 * Where someone stands, said in words and in color: the words carry the meaning, the color only repeats it.
 *
 * @param props - Component props.
 * @param props.amount - Minor units, in digits; more than zero when they are owed, less when they owe.
 * @param props.currency - Its currency.
 * @param props.who - Whether the words speak to the reader or about someone else.
 * @returns The standing.
 */
export function Standing({
	amount,
	currency,
	who,
}: {
	readonly amount: string;
	readonly currency: Currency;
	readonly who: "you" | "them";
}): ReactNode {
	const { t, locale } = useTranslation();
	const direction = standing(amount);

	return (
		<span className={styles["standing"]} data-direction={direction}>
			<span className={styles["standing-word"]}>{t(`standing.${who}.${direction}`)}</span>
			{direction === "even" ? undefined : <span className={styles["money"]}>{formatMoney(magnitude(amount), currency, locale)}</span>}
		</span>
	);
}

/**
 * Something that went wrong, said where the person is looking and announced to screen readers.
 *
 * @param props - Component props.
 * @param props.children - What went wrong.
 * @returns The notice.
 */
export function Problem({ children }: { readonly children: ReactNode }): ReactNode {
	return (
		<p className={styles["problem"]} role="alert">
			{children}
		</p>
	);
}
