/**
 * Limits the interface states and holds people to before the server is asked. The server enforces its own, in its
 * domain; a policy test keeps the two equal, so a form never promises what the server refuses.
 */
export const limits = {
	nameMaxLength: 60,
	groupNameMaxLength: 60,
	descriptionMaxLength: 120,
	noteMaxLength: 500,
	passwordMinLength: 10,
	paymentAliasMaxLength: 60,
	/**
	 * The most a picture an account wears may weigh.
	 */
	avatarMaxBytes: 40 * 1024,
	passkeyNameMaxLength: 40,
	maxItems: 100,
	/**
	 * A whole, in the hundredths of a percent a percentage split is sent in.
	 */
	wholeBasisPoints: 10_000,
} as const;
