import type { en } from "./en/index";
import type { LeafKey, Locale, MessageTree, Shape } from "./types";

/**
 * The shape every language's catalog has: English declares the keys.
 */
export type Catalog = Shape<typeof en>;

/**
 * Dotted key of a message.
 */
export type MessageKey = LeafKey<typeof en>;

/**
 * Values for a message's {param} placeholders. `count` also picks the plural form.
 */
export type Params = Readonly<Record<string, string | number>>;

/**
 * Turns a message key into text in one language.
 */
export type Translator = (key: MessageKey, params?: Params) => string;

/**
 * List every message of a catalog under its dotted key.
 *
 * @param tree - Catalog, or one of its branches.
 * @param prefix - Dotted path of the branch.
 * @returns Messages by key.
 */
export function flatten(tree: MessageTree, prefix = ""): Map<string, string> {
	const messages = new Map<string, string>();

	for (const [key, value] of Object.entries(tree)) {
		if (typeof value === "string") {
			messages.set(prefix + key, value);
		} else {
			for (const [path, message] of flatten(value, `${prefix}${key}.`)) {
				messages.set(path, message);
			}
		}
	}

	return messages;
}

/**
 * Build the translator of one language. A message with plural forms separates them with `|`, singular first, and `count`
 * picks one by the language's own plural rules.
 *
 * @param locale - Language of the catalog.
 * @param catalog - Its messages.
 * @returns The translator.
 * @example
 * t("group.members", { count: 3 }); // "3 people", from "{count} person | {count} people"
 */
export function translatorFor(locale: Locale, catalog: Catalog): Translator {
	const messages = flatten(catalog);
	const plurals = new Intl.PluralRules(locale);

	return function translate(key, params = {}) {
		const message = messages.get(key) ?? key;
		const forms = message.split("|");
		const count = params["count"];
		const plural = typeof count === "number" && plurals.select(count) !== "one";
		const form = (plural ? forms.at(-1) : forms[0]) ?? message;

		return form.trim().replaceAll(/\{(\w+)\}/gu, function fill(placeholder, name: string) {
			const value = params[name];

			return value === undefined ? placeholder : String(value);
		});
	};
}
