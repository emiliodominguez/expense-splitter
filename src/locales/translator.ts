import { en } from "./en/index";
import { esAR } from "./es-ar/index";
import { ptBR } from "./pt-br/index";
import { type Catalog, flatten, type Translator, translatorFor } from "./translation";
import type { Locale } from "./types";

export type { Catalog, MessageKey, Params, Translator } from "./translation";

const catalogs: Readonly<Record<Locale, Catalog>> = { "es-AR": esAR, en, "pt-BR": ptBR };

/**
 * Build a translator for one language.
 *
 * @param locale - Interface language.
 * @returns The translator.
 */
export function createTranslator(locale: Locale): Translator {
	return translatorFor(locale, catalogs[locale]);
}

/**
 * Every message of a catalog under its dotted key, for completeness checks.
 *
 * @param locale - Language.
 * @returns Messages by key.
 */
export function catalogMessages(locale: Locale): Map<string, string> {
	return flatten(catalogs[locale]);
}
