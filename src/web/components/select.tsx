// A drawn select is a button that opens a list: the roles are the point, and the native select sits underneath.
/* oxlint-disable jsx-a11y/prefer-tag-over-role */

import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";

import { nextStartingWith } from "../lib/type-ahead";
import { Icon } from "./icon";

import styles from "./select.module.scss";

/**
 * One thing a select offers.
 */
export interface Option<Value extends string> {
	readonly value: Value;
	readonly text: string;
}

/**
 * Pick one of several. A drawn button opens a list of the options; underneath sits a native select holding the same
 * choice, so forms and assistive technology that expect one still find it.
 *
 * @param props - Component props.
 * @param props.label - What is being picked.
 * @param props.value - The option picked.
 * @param props.options - What it offers.
 * @param props.onChange - Told the option picked.
 * @param props.compact - Whether its label is kept for screen readers only.
 * @returns The select.
 */
export function Select<Value extends string>({
	label,
	value,
	options,
	onChange,
	compact = false,
}: {
	readonly label: string;
	readonly value: Value;
	readonly options: readonly Option<Value>[];
	readonly onChange: (value: Value) => void;
	readonly compact?: boolean;
}): ReactNode {
	const id = useId();
	const root = useRef<HTMLDivElement>(null);
	const list = useRef<HTMLDivElement>(null);
	const [open, setOpen] = useState(false);

	const selected = Math.max(
		0,
		options.findIndex(function isPicked(option) {
			return option.value === value;
		}),
	);

	const [active, setActive] = useState(selected);

	useEffect(
		function closeOnOutsidePress() {
			if (!open) {
				return undefined;
			}

			/**
			 * Close the list when a press lands outside the select.
			 *
			 * @param event - The press.
			 */
			function onPress(event: PointerEvent): void {
				if (event.target instanceof Node && !root.current?.contains(event.target)) {
					setOpen(false);
				}
			}

			document.addEventListener("pointerdown", onPress);

			return function stop() {
				document.removeEventListener("pointerdown", onPress);
			};
		},
		[open],
	);

	useEffect(
		function revealList() {
			if (open) {
				// The list can open past the foot of what is on screen, in a sheet above all: bring all of it into view.
				list.current?.scrollIntoView({ block: "nearest" });
			}
		},
		[open],
	);

	useEffect(
		function revealActive() {
			if (open) {
				list.current?.children[active]?.scrollIntoView({ block: "nearest" });
			}
		},
		[open, active],
	);

	/**
	 * Pick the option at a position and close the list.
	 *
	 * @param index - Its position.
	 */
	function pick(index: number): void {
		const option = options[index];

		if (option) {
			onChange(option.value);
		}

		setOpen(false);
	}

	/**
	 * Move through the options and pick one with the keyboard.
	 *
	 * @param event - The key press on the button.
	 */
	function onKey(event: KeyboardEvent): void {
		const moves: Readonly<Record<string, number>> = {
			ArrowDown: Math.min(options.length - 1, active + 1),
			ArrowUp: Math.max(0, active - 1),
			Home: 0,
			End: options.length - 1,
		};

		const move = moves[event.key];

		const typed = nextStartingWith(options, open ? active : selected, event);

		if (move !== undefined) {
			event.preventDefault();
			setActive(open ? move : selected);
			setOpen(true);
		} else if (typed !== undefined) {
			event.preventDefault();
			setActive(typed);
			setOpen(true);
		} else if (open && (event.key === "Enter" || event.key === " ")) {
			event.preventDefault();
			pick(active);
		} else if (open && event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			setOpen(false);
		} else if (open && event.key === "Tab") {
			setOpen(false);
		}
	}

	return (
		<div ref={root} className={styles["select"]} data-compact={compact}>
			<span id={`${id}-label`} className={styles["label"]}>
				{label}
			</span>
			<select
				className={styles["native"]}
				tabIndex={-1}
				aria-hidden="true"
				value={value}
				onChange={function report(event) {
					pick(event.target.selectedIndex);
				}}
			>
				{options.map(function toOption(option) {
					return (
						<option key={option.value} value={option.value}>
							{option.text}
						</option>
					);
				})}
			</select>
			<div className={styles["control"]}>
				<button
					type="button"
					className={styles["button"]}
					role="combobox"
					aria-haspopup="listbox"
					aria-expanded={open}
					aria-controls={`${id}-list`}
					aria-labelledby={`${id}-label ${id}-value`}
					aria-activedescendant={open ? `${id}-option-${active}` : undefined}
					onClick={function toggle() {
						setActive(selected);
						setOpen(!open);
					}}
					onKeyDown={onKey}
				>
					<span id={`${id}-value`} className={styles["value"]}>
						{options[selected]?.text}
					</span>
					<Icon name="chevron-down" />
				</button>
				<div ref={list} id={`${id}-list`} className={styles["list"]} role="listbox" aria-labelledby={`${id}-label`} hidden={!open}>
					{options.map(function toItem(option, index) {
						return (
							// The button holds focus and handles the keys; an option only needs to answer a pointer.
							// oxlint-disable-next-line jsx-a11y/click-events-have-key-events
							<div
								key={option.value}
								id={`${id}-option-${index}`}
								className={styles["option"]}
								role="option"
								tabIndex={-1}
								aria-selected={index === selected}
								data-active={index === active}
								onPointerEnter={function highlight() {
									setActive(index);
								}}
								onClick={function choose() {
									pick(index);
								}}
							>
								<span className={styles["option-text"]}>{option.text}</span>
								{index === selected ? <Icon name="check" /> : undefined}
							</div>
						);
					})}
				</div>
			</div>
		</div>
	);
}
