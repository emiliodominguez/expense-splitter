import { formatMoney } from "@/lib/domain/money";
import { DICTIONARIES, INTL_LOCALE, type Locale, type MessageKey, type PluralKey } from "./dictionaries";

/**
 * Interpolation values.
 */
export type MessageValues = Record<string, string | number>;

/**
 * Locale-bound formatting helpers, identical on server and client.
 */
export interface Translator {
    /** Active locale. */
    locale: Locale;
    /** BCP 47 tag for `Intl`. */
    intlLocale: string;
    /** Translates a key, interpolating `{placeholders}`. */
    t(key: MessageKey, values?: MessageValues): string;
    /** Translates a plural key (`<key>.one` / `<key>.other`) for `count`. */
    tp(key: PluralKey, count: number, values?: MessageValues): string;
    /** Formats minor units in the given currency. */
    money(amount: number, currency: string, options?: { compact?: boolean; signDisplay?: Intl.NumberFormatOptions["signDisplay"] }): string;
    /** Formats an ISO date (`YYYY-MM-DD`). */
    date(isoDate: string, style?: "short" | "medium" | "weekday"): string;
    /** Formats an optional ISO date range. Returns `null` when both ends are missing. */
    dateRange(start: string | null, end: string | null): string | null;
    /** Formats a timestamp relative to now ("2 h ago"). */
    relative(at: Date): string;
    /** Formats a ratio as a percentage. */
    percent(ratio: number): string;
}

/**
 * Parses an ISO date as a UTC midnight so formatting never shifts the day across time zones.
 * @param isoDate - `YYYY-MM-DD`.
 * @returns The date at 00:00 UTC.
 */
function parseIsoDate(isoDate: string): Date {
    return new Date(`${isoDate}T00:00:00Z`);
}

/**
 * Replaces `{name}` placeholders.
 * @param template - Message template.
 * @param values - Interpolation values.
 * @returns The interpolated message.
 */
function interpolate(template: string, values?: MessageValues): string {
    if (!values) return template;

    return template.replace(/\{(\w+)\}/g, function replace(match, name: string) {
        return name in values ? String(values[name]) : match;
    });
}

/**
 * Relative-time thresholds, in seconds, with the unit to use below each.
 */
const RELATIVE_STEPS: Array<[number, Intl.RelativeTimeFormatUnit, number]> = [
    [60, "second", 1],
    [3600, "minute", 60],
    [86400, "hour", 3600],
    [604800, "day", 86400],
    [2629800, "week", 604800],
    [31557600, "month", 2629800],
    [Infinity, "year", 31557600],
];

/**
 * Creates a translator for a locale.
 * @param locale - Locale to bind.
 * @returns The translator.
 */
export function createTranslator(locale: Locale): Translator {
    const dictionary = DICTIONARIES[locale];
    const intlLocale = INTL_LOCALE[locale];
    const pluralRules = new Intl.PluralRules(intlLocale);
    const relativeFormat = new Intl.RelativeTimeFormat(intlLocale, { numeric: "auto", style: "short" });
    const percentFormat = new Intl.NumberFormat(intlLocale, { style: "percent", maximumFractionDigits: 0 });
    const dateFormats = {
        short: new Intl.DateTimeFormat(intlLocale, { month: "short", day: "numeric", timeZone: "UTC" }),
        medium: new Intl.DateTimeFormat(intlLocale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }),
        weekday: new Intl.DateTimeFormat(intlLocale, { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }),
    };

    /**
     * See {@link Translator.t}.
     * @param key - Message key.
     * @param values - Interpolation values.
     * @returns Translated message.
     */
    function t(key: MessageKey, values?: MessageValues): string {
        return interpolate(dictionary[key], values);
    }

    /**
     * See {@link Translator.tp}.
     * @param key - Plural base key.
     * @param count - Quantity selecting the form.
     * @param values - Extra interpolation values.
     * @returns Translated message.
     */
    function tp(key: PluralKey, count: number, values?: MessageValues): string {
        const form = pluralRules.select(count) === "one" ? "one" : "other";

        return interpolate(dictionary[`${key}.${form}` as MessageKey], { count, ...values });
    }

    /**
     * See {@link Translator.money}.
     * @param amount - Minor units.
     * @param currency - ISO 4217 code.
     * @param options - Formatting options.
     * @returns Formatted amount.
     */
    function money(amount: number, currency: string, options?: { compact?: boolean; signDisplay?: Intl.NumberFormatOptions["signDisplay"] }): string {
        return formatMoney(amount, currency, intlLocale, options);
    }

    /**
     * See {@link Translator.date}.
     * @param isoDate - `YYYY-MM-DD`.
     * @param style - Format style.
     * @returns Formatted date.
     */
    function date(isoDate: string, style: "short" | "medium" | "weekday" = "short"): string {
        return dateFormats[style].format(parseIsoDate(isoDate));
    }

    /**
     * See {@link Translator.dateRange}.
     * @param start - Start date or `null`.
     * @param end - End date or `null`.
     * @returns Formatted range or `null`.
     */
    function dateRange(start: string | null, end: string | null): string | null {
        if (start && end) return dateFormats.short.formatRange(parseIsoDate(start), parseIsoDate(end));

        const single = start ?? end;

        return single ? dateFormats.short.format(parseIsoDate(single)) : null;
    }

    /**
     * See {@link Translator.relative}.
     * @param at - Timestamp.
     * @returns Relative description.
     */
    function relative(at: Date): string {
        const seconds = (at.getTime() - Date.now()) / 1000;
        const absolute = Math.abs(seconds);
        const [, unit, divisor] = RELATIVE_STEPS.find(function fits([limit]) {
            return absolute < limit;
        }) ?? RELATIVE_STEPS[RELATIVE_STEPS.length - 1];

        return relativeFormat.format(Math.round(seconds / divisor), unit);
    }

    /**
     * See {@link Translator.percent}.
     * @param ratio - 0..1 (may exceed 1).
     * @returns Formatted percentage.
     */
    function percent(ratio: number): string {
        return percentFormat.format(ratio);
    }

    return { locale, intlLocale, t, tp, money, date, dateRange, relative, percent };
}
