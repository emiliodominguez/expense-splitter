import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";

import { createTranslator, type Translator } from "#locales/translator";
import { type Locale, resolveLocale } from "#locales/types";

/**
 * The reader's language, its translator, and the way to change it.
 */
export interface Translation {
	readonly locale: Locale;
	readonly t: Translator;
	/**
	 * Read the interface in another language from now on.
	 */
	readonly setLocale: (locale: Locale) => void;
}

const TranslationContext = createContext<Translation | undefined>(undefined);

/**
 * Provide the translator of the reader's language and tell the page which language it is in. The language starts as the
 * one the browser asks for; a signed-in account replaces it with its own.
 *
 * @param props - Component props.
 * @param props.children - The app.
 * @returns The provider.
 */
export function TranslationProvider({ children }: { readonly children: ReactNode }): ReactNode {
	const [locale, setLocale] = useState<Locale>(function fromBrowser() {
		return resolveLocale(navigator.languages);
	});

	const translation = useMemo(
		function build(): Translation {
			return { locale, t: createTranslator(locale), setLocale };
		},
		[locale],
	);

	useEffect(
		function describePage() {
			document.documentElement.lang = translation.locale;
			document.title = translation.t("app.name");
		},
		[translation],
	);

	return <TranslationContext value={translation}>{children}</TranslationContext>;
}

/**
 * The reader's language and its translator.
 *
 * @returns The translation in use.
 */
export function useTranslation(): Translation {
	const translation = useContext(TranslationContext);

	if (!translation) {
		throw new Error("useTranslation needs a TranslationProvider above it.");
	}

	return translation;
}
