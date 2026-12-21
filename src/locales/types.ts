/**
 * Nested catalog of messages; leaves are message templates with {param} placeholders.
 */
export interface MessageTree {
	readonly [key: string]: string | MessageTree;
}

/**
 * Same shape as a catalog with every leaf widened to string, so other languages must provide exactly the same keys.
 */
export type Shape<Tree> = { readonly [Key in keyof Tree]: Tree[Key] extends string ? string : Shape<Tree[Key]> };

/**
 * Dotted path of every leaf of a catalog, such as "home.title".
 */
export type LeafKey<Tree, Prefix extends string = ""> = {
	[Key in keyof Tree & string]: Tree[Key] extends string ? `${Prefix}${Key}` : LeafKey<Tree[Key], `${Prefix}${Key}.`>;
}[keyof Tree & string];

export const locales = ["es-AR", "en", "pt-BR"] as const;

export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "es-AR";

/**
 * Pick the interface language for a reader from the languages they prefer, most wanted first. A regional variant falls back
 * to the catalog of its language (es-MX reads es-AR, pt-PT reads pt-BR).
 *
 * @param preferred - Language tags, such as the browser's `navigator.languages`.
 * @returns The first supported language, or the default when none is.
 */
export function resolveLocale(preferred: readonly string[]): Locale {
	for (const tag of preferred) {
		const language = tag.toLowerCase().split("-")[0];

		const match = locales.find(function sameLanguage(locale) {
			return locale.toLowerCase().split("-")[0] === language;
		});

		if (match) {
			return match;
		}
	}

	return defaultLocale;
}
