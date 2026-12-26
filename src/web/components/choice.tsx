import { type ReactNode, useId } from "react";

import type { Option } from "./select";

import styles from "./choice.module.scss";

/**
 * Pick one of a few, all visible side by side: a row of drawn radio buttons.
 *
 * @param props - Component props.
 * @param props.label - What is being picked, for screen readers.
 * @param props.value - The option picked.
 * @param props.options - What it offers.
 * @param props.onChange - Told the option picked.
 * @returns The control.
 */
export function Segmented<Value extends string>({
	label,
	value,
	options,
	onChange,
}: {
	readonly label: string;
	readonly value: Value;
	readonly options: readonly Option<Value>[];
	readonly onChange: (value: Value) => void;
}): ReactNode {
	const name = useId();

	return (
		<div className={styles["segmented"]} role="radiogroup" aria-label={label} data-count={options.length}>
			{options.map(function toSegment(option) {
				return (
					<label key={option.value} className={styles["segment"]}>
						<input
							className={styles["segment-input"]}
							type="radio"
							name={name}
							value={option.value}
							checked={option.value === value}
							onChange={function choose() {
								onChange(option.value);
							}}
						/>
						<span className={styles["segment-text"]}>{option.text}</span>
					</label>
				);
			})}
		</div>
	);
}

/**
 * Something that is on or off: a drawn checkbox with its label beside it.
 *
 * @param props - Component props.
 * @param props.checked - Whether it is on.
 * @param props.onChange - Told whether it is on.
 * @param props.children - Its label.
 * @returns The checkbox.
 */
export function Checkbox({
	checked,
	onChange,
	children,
}: {
	readonly checked: boolean;
	readonly onChange: (checked: boolean) => void;
	readonly children: ReactNode;
}): ReactNode {
	return (
		<label className={styles["check"]}>
			<input
				className={styles["check-input"]}
				type="checkbox"
				checked={checked}
				onChange={function report(event) {
					onChange(event.target.checked);
				}}
			/>
			<span className={styles["check-text"]}>{children}</span>
		</label>
	);
}

/**
 * One of several things only one of which is picked: a drawn radio button with its label beside it.
 *
 * @param props - Component props.
 * @param props.name - The group it belongs to.
 * @param props.checked - Whether it is the one picked.
 * @param props.onChoose - Told it was picked.
 * @param props.children - Its label.
 * @returns The radio button.
 */
export function Radio({
	name,
	checked,
	onChoose,
	children,
}: {
	readonly name: string;
	readonly checked: boolean;
	readonly onChoose: () => void;
	readonly children: ReactNode;
}): ReactNode {
	return (
		<label className={styles["check"]}>
			<input className={styles["radio-input"]} type="radio" name={name} checked={checked} onChange={onChoose} />
			<span className={styles["check-text"]}>{children}</span>
		</label>
	);
}
