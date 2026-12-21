import type { ReactNode } from "react";

import { Icon, type IconName } from "./icon";

import styles from "./button.module.scss";

/**
 * What a button is called: by the words it shows, with or without an icon before them, or, when it shows only an icon,
 * by a label for screen readers. A button with neither cannot be written.
 */
type ButtonName =
	| { readonly children: ReactNode; readonly icon?: IconName; readonly label?: never }
	| { readonly icon: IconName; readonly label: string; readonly children?: never };

/**
 * A button. The filled one is the screen's main action; the quiet one sits beside it or in lists; the danger one removes
 * something.
 *
 * @param props - Component props.
 * @param props.kind - How much it stands out, and whether it removes something.
 * @param props.type - Whether it sends its form.
 * @param props.icon - A drawing before its label.
 * @param props.label - What a screen reader calls it, when it shows only an icon.
 * @param props.busy - Whether what it started is still under way; it cannot be pressed again meanwhile.
 * @param props.disabled - Whether it can be pressed at all.
 * @param props.wide - Whether it takes the full width of its container.
 * @param props.onPress - What pressing it does.
 * @param props.children - Its label.
 * @returns The button.
 */
export function Button({
	kind = "quiet",
	type = "button",
	icon,
	label,
	busy = false,
	disabled = false,
	wide = false,
	onPress,
	children,
}: {
	readonly kind?: "primary" | "quiet" | "danger" | "bare";
	readonly type?: "button" | "submit";
	readonly busy?: boolean;
	readonly disabled?: boolean;
	readonly wide?: boolean;
	readonly onPress?: () => void;
} & ButtonName): ReactNode {
	return (
		<button
			// The type is one of the two literals above; the rule cannot see through the prop.
			// oxlint-disable-next-line react/button-has-type
			type={type}
			className={styles["button"]}
			data-kind={kind}
			data-wide={wide}
			data-icon-only={children === undefined}
			aria-label={label}
			aria-busy={busy}
			disabled={disabled || busy}
			onClick={onPress}
		>
			{icon ? <Icon name={icon} /> : undefined}
			{children === undefined ? undefined : <span className={styles["label"]}>{children}</span>}
		</button>
	);
}
