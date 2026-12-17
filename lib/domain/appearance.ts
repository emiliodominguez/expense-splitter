/**
 * Cover themes a trip can use. Persisted by id; gradients live in SCSS (`[data-cover="…"]`).
 */
export const COVER_THEMES = ["sunset", "ocean", "jungle", "dusk", "citrus", "alpine"] as const;

/**
 * A persisted cover theme id.
 */
export type CoverTheme = (typeof COVER_THEMES)[number];

/**
 * Emoji offered in the trip form.
 */
export const TRIP_EMOJI = ["🏝️", "🏔️", "🌆", "🏕️", "🚐", "🏄", "🎿", "🍷", "🎉", "✈️", "🚂", "🌋"] as const;

/**
 * Number of avatar colour slots (see `.avatar[data-tone]` in SCSS).
 */
export const AVATAR_TONES = 6;

/**
 * Narrows an arbitrary string to a cover theme id.
 * @param value - Candidate value.
 * @returns `true` when `value` is a known cover theme.
 */
export function isCoverTheme(value: unknown): value is CoverTheme {
    return typeof value === "string" && (COVER_THEMES as readonly string[]).includes(value);
}

/**
 * Derives up to two initials from a display name.
 * @param name - Member display name.
 * @returns Uppercase initials, e.g. `"Ana Paula"` → `"AP"`.
 */
export function initialsOf(name: string): string {
    const words = name.trim().split(/\s+/).filter(Boolean);

    if (!words.length) return "?";
    if (words.length === 1) return Array.from(words[0])[0].toUpperCase();

    return (Array.from(words[0])[0] + Array.from(words[words.length - 1])[0]).toUpperCase();
}
