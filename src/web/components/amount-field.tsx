import type { ReactNode } from "react";

import { type Currency, currencyDecimals } from "#contracts/groups";

import { useTranslation } from "../lib/i18n";
import { formatMoney, parsePositiveAmount } from "../lib/money";
import { TextField } from "./field";

/**
 * A field to type an amount of money into. Under it the amount is shown as it was understood, or that it was not.
 *
 * @param props - Component props.
 * @param props.text - What was typed.
 * @param props.onChange - Told what was typed after each keystroke.
 * @param props.currency - The currency the amount is in.
 * @param props.label - What the amount is; an expense's amount when not said.
 * @param props.required - Whether the form needs it; it does when not said.
 * @returns The field.
 */
export function AmountField({
	text,
	onChange,
	currency,
	label,
	required = true,
}: {
	readonly text: string;
	readonly onChange: (text: string) => void;
	readonly currency: Currency;
	readonly label?: string;
	readonly required?: boolean;
}): ReactNode {
	const { t, locale } = useTranslation();
	const amount = parsePositiveAmount(text, currencyDecimals[currency], locale);
	const blank = text.trim() === "";
	const understood = amount === undefined ? t("errors.invalid-amount") : formatMoney(amount, currency, locale);

	return (
		<TextField
			label={label ?? t("expense.amount", { currency })}
			value={text}
			onChange={onChange}
			inputMode="decimal"
			align="end"
			required={required}
			hint={blank ? undefined : understood}
			tone={!blank && amount === undefined ? "bad" : "plain"}
		/>
	);
}
