import "server-only";

import { cache } from "react";
import { getLocale } from "@/lib/preferences";
import { createTranslator, type Translator } from "./translator";

/**
 * Returns the translator for the current request's locale (memoised per request).
 * @returns The translator.
 */
export const getI18n = cache(async function getI18n(): Promise<Translator> {
    return createTranslator(await getLocale());
});
