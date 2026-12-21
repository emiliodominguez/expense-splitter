import { useEffect } from "react";

import { useTranslation } from "./i18n";

/**
 * Name the page after the screen it shows, so a tab, the history and a screen reader say where the person is.
 *
 * @param title - What the screen is about, or nothing while it is not known: the page then carries the app's name alone.
 */
export function usePageTitle(title?: string): void {
	const { t } = useTranslation();

	useEffect(
		function namePage() {
			document.title = title === undefined ? t("app.name") : t("app.page-title", { title });
		},
		[t, title],
	);
}
