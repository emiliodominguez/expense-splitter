/**
 * Money primitives.
 *
 * Every amount in the system is an integer number of **minor units** (cents for USD/EUR,
 * whole units for zero-decimal currencies such as JPY or CLP). Floats never touch storage
 * or arithmetic; they only exist at the parse/format boundary.
 */

/**
 * Integer amount expressed in the currency's minor unit.
 */
export type MinorUnits = number;

/**
 * Currencies offered in the trip form. Any ISO 4217 code supported by `Intl` works;
 * this list only drives the picker.
 */
export const SUPPORTED_CURRENCIES = ["USD", "EUR", "GBP", "ARS", "BRL", "CLP", "MXN", "UYU", "COP", "JPY", "INR", "AUD", "CAD", "CHF"] as const;

/**
 * Cache of resolved currency exponents (number of minor-unit digits).
 */
const exponentCache = new Map<string, number>();

/**
 * Returns how many fraction digits a currency uses (2 for USD, 0 for JPY).
 * @param currency - ISO 4217 currency code.
 * @returns The currency exponent.
 */
export function currencyExponent(currency: string): number {
    const cached = exponentCache.get(currency);

    if (cached !== undefined) return cached;

    const exponent = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;

    exponentCache.set(currency, exponent);

    return exponent;
}

/**
 * Checks whether a string is a currency code `Intl` can format.
 * @param currency - Candidate ISO 4217 code.
 * @returns `true` when the code is usable.
 */
export function isValidCurrency(currency: string): boolean {
    if (!/^[A-Z]{3}$/.test(currency)) return false;

    try {
        new Intl.NumberFormat("en", { style: "currency", currency });
        return true;
    } catch {
        return false;
    }
}

/**
 * Parses free-form user input into minor units.
 *
 * Accepts both `1,250.50` and `1.250,50`. The rule: the **last** separator is the decimal
 * separator only when it is followed by 1..exponent digits; every other separator is treated
 * as digit grouping. So `12,5` → 12.50, `1.250` → 1250, `1,250` → 1250.
 *
 * @param input - Raw text typed by the user.
 * @param currency - Currency the amount is expressed in.
 * @returns The amount in minor units, or `null` when the input is not a positive, finite amount.
 */
export function parseAmount(input: string, currency: string): MinorUnits | null {
    const exponent = currencyExponent(currency);
    if (input.includes("-")) return null;

    const cleaned = input.trim().replace(/[\s\u00A0'’]/g, "").replace(/^[^\d.,]+/, "");

    if (!/^[\d.,]+$/.test(cleaned) || !/\d/.test(cleaned)) return null;

    const lastSeparatorIndex = Math.max(cleaned.lastIndexOf("."), cleaned.lastIndexOf(","));
    let integerPart = cleaned;
    let fractionPart = "";

    if (lastSeparatorIndex !== -1) {
        const tail = cleaned.slice(lastSeparatorIndex + 1);
        const isDecimal = exponent > 0 && tail.length >= 1 && tail.length <= exponent;

        if (isDecimal) {
            integerPart = cleaned.slice(0, lastSeparatorIndex);
            fractionPart = tail;
        }
    }

    const groups = integerPart.split(/[.,]/);
    const hasValidGrouping = groups.slice(1).every(isThousandsGroup);

    if (!hasValidGrouping || (groups.length > 1 && !/^[1-9]\d{0,2}$/.test(groups[0]))) return null;

    const integerDigits = groups.join("");

    if (!/^\d*$/.test(integerDigits) || !/^\d*$/.test(fractionPart)) return null;

    const minor = Number(integerDigits || "0") * 10 ** exponent + Number(fractionPart.padEnd(exponent, "0") || "0");

    if (!Number.isSafeInteger(minor) || minor <= 0) return null;

    return minor;
}

/**
 * Checks that a digit group following a grouping separator has exactly three digits.
 * @param group - Digits between two grouping separators.
 * @returns `true` for a well-formed thousands group.
 */
function isThousandsGroup(group: string): boolean {
    return /^\d{3}$/.test(group);
}

/**
 * Converts minor units into a plain decimal string suitable for an `<input>` value.
 * @param amount - Amount in minor units.
 * @param currency - ISO 4217 code.
 * @returns A string such as `"1250.5"`, without grouping separators.
 */
export function toInputValue(amount: MinorUnits, currency: string): string {
    const exponent = currencyExponent(currency);
    const value = amount / 10 ** exponent;

    const fixed = value.toFixed(exponent);

    return exponent > 0 ? fixed.replace(/\.?0+$/, "") : fixed;
}

/**
 * Splits `total` into `count` integer parts whose sum is exactly `total`.
 * The remainder is handed out one minor unit at a time to the first parts, so the
 * result is deterministic for a given input order.
 *
 * @param total - Amount to split, in minor units (non-negative integer).
 * @param count - Number of parts (positive integer).
 * @returns An array of `count` integers summing to `total`.
 */
export function allocateEvenly(total: MinorUnits, count: number): MinorUnits[] {
    if (!Number.isSafeInteger(total) || total < 0) throw new RangeError(`allocateEvenly: invalid total ${total}`);
    if (!Number.isSafeInteger(count) || count <= 0) throw new RangeError(`allocateEvenly: invalid count ${count}`);

    const base = Math.floor(total / count);
    const remainder = total - base * count;
    const parts: MinorUnits[] = [];

    for (let index = 0; index < count; index++) {
        parts.push(base + (index < remainder ? 1 : 0));
    }

    return parts;
}

/**
 * Formats minor units as a localized currency string.
 * @param amount - Amount in minor units.
 * @param currency - ISO 4217 code.
 * @param locale - BCP 47 locale used for formatting.
 * @param options - Extra formatting switches.
 * @param options.compact - Use compact notation (`$6.2K`) for dense UI such as chart labels.
 * @param options.signDisplay - Forwarded to `Intl.NumberFormat`.
 * @returns The formatted string.
 */
export function formatMoney(
    amount: MinorUnits,
    currency: string,
    locale: string,
    options: { compact?: boolean; signDisplay?: Intl.NumberFormatOptions["signDisplay"] } = {},
): string {
    const exponent = currencyExponent(currency);
    const value = amount / 10 ** exponent;
    const isWhole = amount % 10 ** exponent === 0;

    return new Intl.NumberFormat(locale, {
        style: "currency",
        currency,
        notation: options.compact ? "compact" : "standard",
        minimumFractionDigits: options.compact || isWhole ? 0 : exponent,
        maximumFractionDigits: options.compact ? (Math.abs(value) < 1000 ? 0 : 1) : exponent,
        signDisplay: options.signDisplay ?? "auto",
    }).format(value);
}
