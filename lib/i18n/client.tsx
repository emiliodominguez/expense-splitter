"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Locale } from "./dictionaries";
import { createTranslator, type Translator } from "./translator";

/**
 * Translator context. Only the locale crosses the server/client boundary; dictionaries are
 * bundled, so there is no per-request payload.
 */
const I18nContext = createContext<Translator | null>(null);

/**
 * Props for {@link I18nProvider}.
 */
interface I18nProviderProps {
    /** Active locale, resolved on the server. */
    locale: Locale;
    /** Subtree. */
    children: ReactNode;
}

/**
 * Provides the translator to client components.
 * @param props - Provider props.
 * @returns The provider element.
 */
export function I18nProvider(props: I18nProviderProps): ReactNode {
    const translator = useMemo(
        function build() {
            return createTranslator(props.locale);
        },
        [props.locale],
    );

    return <I18nContext.Provider value={translator}>{props.children}</I18nContext.Provider>;
}

/**
 * Reads the translator in a client component.
 * @returns The translator.
 */
export function useI18n(): Translator {
    const translator = useContext(I18nContext);

    if (!translator) throw new Error("useI18n must be used inside <I18nProvider>");

    return translator;
}
