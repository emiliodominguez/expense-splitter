import { type ReactNode, useId } from "react";

import styles from "./field.module.scss";

/**
 * A labelled line of text to type into, with room under it for a hint.
 *
 * @param props - Component props.
 * @param props.label - What it asks for.
 * @param props.value - What it holds.
 * @param props.onChange - Told what it holds after each keystroke.
 * @param props.type - What kind of text it takes.
 * @param props.inputMode - Which keyboard a phone shows for it.
 * @param props.autoComplete - What a browser may fill it with.
 * @param props.hint - A line under it: what was understood, or what is expected.
 * @param props.tone - Whether the hint is plain, good news or a problem.
 * @param props.required - Whether its form can be sent without it.
 * @param props.maxLength - Most characters it takes.
 * @param props.align - Which side its text sits on; amounts sit at the end.
 * @param props.compact - Whether it is a small field inside a list, with its label kept for screen readers only.
 * @returns The field.
 */
export function TextField({
	label,
	value,
	onChange,
	type = "text",
	inputMode,
	autoComplete = "off",
	hint,
	tone = "plain",
	required = false,
	maxLength,
	align = "start",
	compact = false,
}: {
	readonly label: string;
	readonly value: string;
	readonly onChange: (value: string) => void;
	readonly type?: "text" | "email" | "password" | "date";
	readonly inputMode?: "text" | "decimal" | "numeric" | "email";
	readonly autoComplete?: string;
	readonly hint?: string | undefined;
	readonly tone?: "plain" | "good" | "bad";
	readonly required?: boolean;
	readonly maxLength?: number;
	readonly align?: "start" | "end";
	readonly compact?: boolean;
}): ReactNode {
	const id = useId();
	const hintId = `${id}-hint`;

	return (
		<div className={styles["field"]} data-compact={compact}>
			<label className={styles["label"]} htmlFor={id}>
				{label}
			</label>
			<input
				id={id}
				className={styles["input"]}
				data-align={align}
				type={type}
				inputMode={inputMode}
				autoComplete={autoComplete}
				autoCapitalize={type === "text" ? "sentences" : "none"}
				spellCheck={false}
				required={required}
				maxLength={maxLength}
				value={value}
				aria-describedby={hint === undefined ? undefined : hintId}
				aria-invalid={tone === "bad"}
				onChange={function report(event) {
					onChange(event.target.value);
				}}
			/>
			{hint === undefined ? undefined : (
				<p id={hintId} className={styles["hint"]} data-tone={tone}>
					{hint}
				</p>
			)}
		</div>
	);
}

/**
 * A labelled field for text that may run over several lines.
 *
 * @param props - Component props.
 * @param props.label - What the field is for.
 * @param props.value - Current text.
 * @param props.onChange - Told the new text as the person types.
 * @param props.maxLength - Most characters accepted.
 * @returns The field.
 */
export function TextArea({
	label,
	value,
	onChange,
	maxLength,
}: {
	readonly label: string;
	readonly value: string;
	readonly onChange: (value: string) => void;
	readonly maxLength?: number;
}): ReactNode {
	const id = useId();

	return (
		<div className={styles["field"]}>
			<label className={styles["label"]} htmlFor={id}>
				{label}
			</label>
			<textarea
				id={id}
				className={styles["area"]}
				autoCapitalize="sentences"
				maxLength={maxLength}
				value={value}
				onChange={function report(event) {
					onChange(event.target.value);
				}}
			/>
		</div>
	);
}
