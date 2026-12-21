/**
 * What a group is for. It decides which categories its expenses are offered, and in which order; nothing else about
 * the group depends on it, so it can change at any time.
 */
export const occasions = ["trip", "home", "couple", "event", "project", "other"] as const;

export type Occasion = (typeof occasions)[number];

/**
 * What an expense was, broadly. An expense has exactly one; "other" is the one for whatever fits none.
 */
export const categories = [
	"food",
	"groceries",
	"drinks",
	"transport",
	"lodging",
	"rent",
	"utilities",
	"household",
	"fun",
	"shopping",
	"health",
	"gifts",
	"supplies",
	"services",
	"other",
] as const;

export type Category = (typeof categories)[number];

/**
 * The categories each occasion offers, the likeliest first. An expense may still hold any category: a group that
 * changes what it is for keeps what it wrote down.
 */
export const occasionCategories: Readonly<Record<Occasion, readonly Category[]>> = {
	trip: ["food", "lodging", "transport", "drinks", "fun", "groceries", "shopping", "health", "other"],
	home: ["rent", "utilities", "groceries", "household", "services", "food", "health", "other"],
	couple: ["groceries", "food", "rent", "utilities", "fun", "transport", "gifts", "health", "other"],
	event: ["food", "drinks", "supplies", "gifts", "services", "transport", "other"],
	project: ["supplies", "services", "transport", "food", "other"],
	other: categories,
};
