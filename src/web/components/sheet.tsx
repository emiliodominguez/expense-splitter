import { type ReactNode, useEffect, useId, useRef } from "react";

import { useTranslation } from "../lib/i18n";
import { Button } from "./button";

import styles from "./sheet.module.scss";

/**
 * A panel that comes up over the screen for one task: from the bottom on a phone, in the middle on wider screens.
 * While it is open the rest of the page cannot be reached; Escape, its close button or a press outside dismisses it.
 *
 * @param props - Component props.
 * @param props.title - What the task is.
 * @param props.onClose - Told it was dismissed.
 * @param props.children - The task.
 * @returns The sheet.
 */
export function Sheet({
	title,
	onClose,
	children,
}: {
	readonly title: string;
	readonly onClose: () => void;
	readonly children: ReactNode;
}): ReactNode {
	const { t } = useTranslation();
	const dialog = useRef<HTMLDialogElement>(null);
	const titleId = useId();

	useEffect(function openAsModal() {
		const element = dialog.current;

		element?.showModal();

		return function close() {
			element?.close();
		};
	}, []);

	return (
		// A press on the backdrop lands on the dialog itself; the keyboard closes it with Escape, which the dialog handles.
		// oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
		<dialog
			ref={dialog}
			className={styles["sheet"]}
			aria-labelledby={titleId}
			onCancel={function dismiss(event) {
				event.preventDefault();
				onClose();
			}}
			onClick={function dismissOutside(event) {
				if (event.target === dialog.current) {
					onClose();
				}
			}}
		>
			<div className={styles["panel"]}>
				<header className={styles["header"]}>
					<h2 id={titleId} className={styles["title"]}>
						{title}
					</h2>
					<Button kind="bare" icon="close" label={t("actions.close")} onPress={onClose} />
				</header>
				<div className={styles["body"]}>{children}</div>
			</div>
		</dialog>
	);
}
