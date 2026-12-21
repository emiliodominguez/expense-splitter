import { z } from "zod";

/**
 * Currencies a group can keep its accounts in, with how many decimals each one writes. The interface reads and shows
 * amounts with these; a policy test keeps them equal to the ones the server divides with.
 */
export const currencyDecimals = {
	ARS: 2,
	AUD: 2,
	BOB: 2,
	BRL: 2,
	CAD: 2,
	CHF: 2,
	CLP: 0,
	COP: 2,
	EUR: 2,
	GBP: 2,
	JPY: 0,
	MXN: 2,
	PEN: 2,
	PYG: 0,
	USD: 2,
	UYU: 2,
} as const;

export const currencySchema = z.enum([
	"ARS",
	"AUD",
	"BOB",
	"BRL",
	"CAD",
	"CHF",
	"CLP",
	"COP",
	"EUR",
	"GBP",
	"JPY",
	"MXN",
	"PEN",
	"PYG",
	"USD",
	"UYU",
]);

export type Currency = z.infer<typeof currencySchema>;

/**
 * What a group can be for, in the order the interface offers them.
 */
export const occasions = ["trip", "home", "couple", "event", "project", "other"] as const;

export const occasionSchema = z.enum(occasions);

export type Occasion = z.infer<typeof occasionSchema>;

/**
 * What an expense can be, broadly.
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

export const categorySchema = z.enum(categories);

export type Category = z.infer<typeof categorySchema>;

/**
 * The categories each occasion offers, the likeliest first. A policy test keeps these equal to the server's.
 */
export const occasionCategories: Readonly<Record<Occasion, readonly Category[]>> = {
	trip: ["food", "lodging", "transport", "drinks", "fun", "groceries", "shopping", "health", "other"],
	home: ["rent", "utilities", "groceries", "household", "services", "food", "health", "other"],
	couple: ["groceries", "food", "rent", "utilities", "fun", "transport", "gifts", "health", "other"],
	event: ["food", "drinks", "supplies", "gifts", "services", "transport", "other"],
	project: ["supplies", "services", "transport", "food", "other"],
	other: categories,
};

/**
 * How often an expense can come back.
 */
export const cadences = ["weekly", "monthly"] as const;

/**
 * How an expense comes back: every week on its weekday, or every month on a day of the month, which a month too short
 * for it has on its last day.
 */
export const repeatSchema = z.discriminatedUnion("cadence", [
	z.strictObject({ cadence: z.literal("weekly") }),
	z.strictObject({ cadence: z.literal("monthly"), dayOfMonth: z.number().int().min(1).max(31) }),
]);

export type RepeatDto = z.infer<typeof repeatSchema>;

// Bounds on what a request may carry, well above what the domain accepts: the domain decides what is valid and says why.
const identifier = z.string().min(1).max(100);
const line = z.string().max(600);
const day = z.string().max(20);
const paragraph = z.string().max(4000);

/**
 * Names one attempt to create something. The interface makes one up per form; sending the form again with the same one
 * creates nothing more.
 */
const operationId = z.string().min(8).max(100);

/**
 * Money, as a whole number of the currency's smallest unit, written in digits: "1250" is 12.50 where a currency has two
 * decimals. Text, never a number, so no amount is ever rounded on its way.
 */
export const amountSchema = z.string().regex(/^\d{1,15}$/u);

/**
 * Where someone stands: an amount that may be negative.
 */
const signedAmountSchema = z.string().regex(/^-?\d{1,18}$/u);

const wholeNumber = z.number().int().min(0).max(1_000_000);

/**
 * The ways an expense can be divided, in the order the interface offers them.
 */
export const splitKinds = ["equal", "exact", "percent", "shares", "items"] as const;

/**
 * How an expense is divided: equally among some members; an exact amount each; a percentage each, in hundredths of a
 * percent; or a number of parts each.
 */
export const splitSchema = z.discriminatedUnion("kind", [
	z.strictObject({ kind: z.literal("equal"), members: z.array(identifier).max(200) }),
	z.strictObject({ kind: z.literal("exact"), entries: z.array(z.strictObject({ member: identifier, amount: amountSchema })).max(200) }),
	z.strictObject({ kind: z.literal("percent"), entries: z.array(z.strictObject({ member: identifier, basisPoints: wholeNumber })).max(200) }),
	z.strictObject({ kind: z.literal("shares"), entries: z.array(z.strictObject({ member: identifier, parts: wholeNumber })).max(200) }),
	z.strictObject({
		kind: z.literal("items"),
		/**
		 * The lines of a bill: what each was, what it cost, and who had it. What the expense cost beyond them is spread in
		 * proportion to what each person had.
		 */
		items: z.array(z.strictObject({ name: line, amount: amountSchema, members: z.array(identifier).max(200) })).max(200),
	}),
]);

export type SplitDto = z.infer<typeof splitSchema>;

/**
 * An expense as someone writes it down.
 */
/**
 * What an expense was paid in, when that was not the group's currency.
 */
export const originalSchema = z.strictObject({ currency: currencySchema, amount: amountSchema });

export type OriginalDto = z.infer<typeof originalSchema>;

export const expenseInputSchema = z.strictObject({
	description: line,
	/**
	 * What it cost in the group's currency.
	 */
	amount: amountSchema,
	original: originalSchema.nullable(),
	paidBy: identifier,
	day,
	split: splitSchema,
	category: categorySchema,
	note: paragraph.nullable(),
	/**
	 * How it comes back, when it does. Once the next one of its series is written down, that one carries this instead.
	 */
	repeats: repeatSchema.nullable(),
});

export type ExpenseInput = z.infer<typeof expenseInputSchema>;

/**
 * Money one member handed another, as someone writes it down.
 */
export const paymentInputSchema = z.strictObject({ from: identifier, to: identifier, amount: amountSchema, day });

export type PaymentInput = z.infer<typeof paymentInputSchema>;

export const memberSchema = z.strictObject({
	id: identifier,
	name: z.string().min(1),
	/**
	 * Whether someone signs in as this member. Without an account, the member is a name the others keep accounts for.
	 */
	hasAccount: z.boolean(),
	/**
	 * The key of the picture the person behind this member wears, when they chose one.
	 */
	avatar: z.string().min(1).nullable(),
	/**
	 * Where the person behind this member wants to be paid, when they said so and it concerns whoever is looking: it is
	 * sent for the members that person is suggested to pay, and for themselves.
	 */
	paymentAlias: z.string().min(1).nullable(),
	/**
	 * More than zero: the group owes them. Less: they owe the group.
	 */
	balance: signedAmountSchema,
});

export type MemberDto = z.infer<typeof memberSchema>;

export const expenseSchema = z.strictObject({
	id: identifier,
	description: z.string().min(1),
	amount: amountSchema,
	original: originalSchema.nullable(),
	paidBy: identifier,
	day: z.string().min(1),
	split: splitSchema,
	category: categorySchema,
	note: z.string().min(1).nullable(),
	repeats: repeatSchema.nullable(),
	/**
	 * What each member owes of it, as the server divided it. They always add up to the amount.
	 */
	shares: z.array(z.strictObject({ member: identifier, amount: amountSchema })),
});

export type ExpenseDto = z.infer<typeof expenseSchema>;

export const paymentSchema = z.strictObject({ id: identifier, from: identifier, to: identifier, amount: amountSchema, day: z.string().min(1) });

export type PaymentDto = z.infer<typeof paymentSchema>;

/**
 * One payment that would help settle the group.
 */
export const transferSchema = z.strictObject({ from: identifier, to: identifier, amount: amountSchema });

export type TransferDto = z.infer<typeof transferSchema>;

/**
 * A group as one of its members sees it.
 */
export const groupSchema = z.strictObject({
	id: identifier,
	name: z.string().min(1),
	currency: currencySchema,
	occasion: occasionSchema,
	/**
	 * What the group means to spend at most, when it set itself a limit.
	 */
	budget: amountSchema.nullable(),
	/**
	 * The secret of the invitation link.
	 */
	inviteToken: z.string().min(1),
	/**
	 * Which member the person looking is.
	 */
	me: identifier,
	members: z.array(memberSchema),
	/**
	 * Newest first.
	 */
	expenses: z.array(expenseSchema),
	/**
	 * Newest first.
	 */
	payments: z.array(paymentSchema),
	/**
	 * The fewest payments that leave everyone even.
	 */
	transfers: z.array(transferSchema),
});

export type GroupDto = z.infer<typeof groupSchema>;

/**
 * A group in the list of someone's groups.
 */
export const groupSummarySchema = z.strictObject({
	id: identifier,
	name: z.string().min(1),
	currency: currencySchema,
	occasion: occasionSchema,
	memberCount: z.number().int().positive(),
	/**
	 * Where the person looking stands in it.
	 */
	balance: signedAmountSchema,
});

export type GroupSummaryDto = z.infer<typeof groupSummarySchema>;

/**
 * What an invitation shows whoever opens it: they are in the group already, or which group it is and which of its names
 * nobody with an account has taken.
 */
export const invitationSchema = z.discriminatedUnion("kind", [
	z.strictObject({ kind: z.literal("member"), groupId: identifier }),
	z.strictObject({
		kind: z.literal("invited"),
		groupName: z.string().min(1),
		unclaimed: z.array(z.strictObject({ id: identifier, name: z.string().min(1) })),
	}),
]);

export type InvitationDto = z.infer<typeof invitationSchema>;

const nothing = z.strictObject({});

/**
 * The procedures of groups and what their members record. All of them need a signed-in device, and answer only about
 * groups its account is a member of.
 */
/**
 * Said when an entry is brought in from somewhere else, many at a time: the others in the group are not notified of it.
 */
const quiet = z.literal(true).optional();

export const groupsProcedures = {
	"groups/list": { access: "account", input: nothing, output: z.strictObject({ groups: z.array(groupSummarySchema) }) },
	"groups/create": {
		access: "account",
		input: z.strictObject({ operationId, name: line, currency: currencySchema, occasion: occasionSchema, memberName: line }),
		output: groupSchema,
	},
	"groups/get": { access: "account", input: z.strictObject({ groupId: identifier }), output: groupSchema },
	"groups/update": {
		access: "account",
		input: z.strictObject({ groupId: identifier, name: line, occasion: occasionSchema, budget: amountSchema.nullable() }),
		output: groupSchema,
	},
	"groups/delete": { access: "account", input: z.strictObject({ groupId: identifier }), output: nothing },
	"groups/leave": { access: "account", input: z.strictObject({ groupId: identifier }), output: nothing },
	"groups/rotate-invite": { access: "account", input: z.strictObject({ groupId: identifier }), output: groupSchema },
	"groups/open-invite": { access: "account", input: z.strictObject({ token: identifier }), output: invitationSchema },
	"groups/join": {
		access: "account",
		input: z.strictObject({
			token: identifier,
			as: z.discriminatedUnion("kind", [
				z.strictObject({ kind: z.literal("new"), name: line }),
				z.strictObject({ kind: z.literal("claim"), memberId: identifier }),
			]),
		}),
		output: groupSchema,
	},
	"members/add": { access: "account", input: z.strictObject({ operationId, groupId: identifier, name: line }), output: groupSchema },
	"members/rename": { access: "account", input: z.strictObject({ groupId: identifier, memberId: identifier, name: line }), output: groupSchema },
	"members/remove": { access: "account", input: z.strictObject({ groupId: identifier, memberId: identifier }), output: groupSchema },
	"expenses/add": {
		access: "account",
		input: z.strictObject({ operationId, groupId: identifier, expense: expenseInputSchema, quiet }),
		output: groupSchema,
	},
	"expenses/update": {
		access: "account",
		input: z.strictObject({ groupId: identifier, expenseId: identifier, expense: expenseInputSchema }),
		output: groupSchema,
	},
	"expenses/delete": { access: "account", input: z.strictObject({ groupId: identifier, expenseId: identifier }), output: groupSchema },
	"payments/add": {
		access: "account",
		input: z.strictObject({ operationId, groupId: identifier, payment: paymentInputSchema, quiet }),
		output: groupSchema,
	},
	"payments/delete": { access: "account", input: z.strictObject({ groupId: identifier, paymentId: identifier }), output: groupSchema },
} as const;
