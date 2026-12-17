/**
 * Expense categories. The id is persisted; label and icon are resolved at render time.
 */
export const CATEGORY_IDS = ["food", "transport", "stay", "activities", "groceries", "shopping", "other"] as const;

/**
 * A persisted category identifier.
 */
export type CategoryId = (typeof CATEGORY_IDS)[number];

/**
 * Visual metadata for a category.
 */
export interface CategoryMeta {
    /** Persisted id. */
    id: CategoryId;
    /** Emoji used in compact contexts (CSV export, share text). */
    emoji: string;
    /** Accent colour for charts and icon tiles. */
    color: string;
    /** Soft tint used as the icon tile background. */
    tint: string;
}

/**
 * Category metadata, in picker order. Colours are tuned against the cream surface and
 * pass 3:1 non-text contrast for chart marks.
 */
export const CATEGORIES: Record<CategoryId, CategoryMeta> = {
    food: { id: "food", emoji: "🍽️", color: "#F2600C", tint: "#FFE4D3" },
    transport: { id: "transport", emoji: "🚕", color: "#2F7FD8", tint: "#DCEBFB" },
    stay: { id: "stay", emoji: "🛏️", color: "#7A55D6", tint: "#ECE4FB" },
    activities: { id: "activities", emoji: "🏄", color: "#0E9384", tint: "#D5F3EE" },
    groceries: { id: "groceries", emoji: "🛒", color: "#6E9A0B", tint: "#EAF6C9" },
    shopping: { id: "shopping", emoji: "🛍️", color: "#D63A7A", tint: "#FBE0EB" },
    other: { id: "other", emoji: "✨", color: "#8A7F76", tint: "#EFE9E3" },
};

/**
 * Narrows an arbitrary string to a category id.
 * @param value - Candidate value.
 * @returns `true` when `value` is a known category.
 */
export function isCategoryId(value: unknown): value is CategoryId {
    return typeof value === "string" && (CATEGORY_IDS as readonly string[]).includes(value);
}
