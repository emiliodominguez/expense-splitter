import type { ReactNode } from "react";

import styles from "./icon.module.scss";

// One path per icon, drawn on a 24-unit grid with round strokes.
const paths = {
	plus: "M12 5v14M5 12h14",
	home: "M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z",
	check: "M5 12.5l4.5 4.5L19 7.5",
	close: "M6 6l12 12M18 6L6 18",
	"chevron-down": "M6 9l6 6 6-6",
	"chevron-left": "M15 6l-6 6 6 6",
	"chevron-right": "M9 6l6 6-6 6",
	"arrow-right": "M5 12h14M13 6l6 6-6 6",
	copy: "M9 9h10v10H9zM5 15V5h10",
	share: "M12 15V4M8 8l4-4 4 4M6 12v7h12v-7",
	download: "M12 4v11M8 11l4 4 4-4M5 19h14",
	repeat: "M17 3l3 3-3 3M4 11V9a3 3 0 0 1 3-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 0 1-3 3H4",
	refresh: "M19 12a7 7 0 1 1-2.05-4.95M19 5v4h-4",
	trash: "M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10 11v5M14 11v5",
	user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0",
	people: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 19.5a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18.5 14a6.5 6.5 0 0 1 3 5.5",
	receipt: "M6 3.5h12v17l-3-2-3 2-3-2-3 2zM9 8.5h6M9 12.5h6",
	handshake: "M3 12h4l3-3h4l3 3h4M7 12l4 4 2-2 2 2 2-2M10 9l2 2",
} as const;

export type IconName = keyof typeof paths;

/**
 * A small line drawing that goes with a label. It says nothing to a screen reader: the label beside it does.
 *
 * @param props - Component props.
 * @param props.name - Which drawing.
 * @returns The icon.
 */
export function Icon({ name }: { readonly name: IconName }): ReactNode {
	return (
		<svg className={styles["icon"]} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
			<path d={paths[name]} />
		</svg>
	);
}
