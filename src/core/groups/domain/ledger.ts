import type { AccountId, ExpenseId, GroupId, MemberId, PaymentId } from "#core/shared/domain/identifiers";
import type { Lookup } from "#core/shared/domain/lookup";
import { type Opaque, opaqueRecord } from "#core/shared/domain/opaque";
import { fail, type Result, succeed } from "#core/shared/domain/result";

import type { ExpenseDetails } from "./expense";
import type { Amount, CalendarDay, CurrencyCode } from "./money";
import type { GroupName, MemberName } from "./names";
import type { Occasion } from "./occasion";

/**
 * The secret in a group's invitation link. Whoever holds it may join the group.
 */
export type InviteToken = Opaque<string, "InviteToken">;

/**
 * People sharing expenses for one occasion, in one currency.
 */
export interface Group {
	readonly id: GroupId;
	readonly name: GroupName;
	readonly currency: CurrencyCode;
	readonly occasion: Occasion;
	/**
	 * What the group means to spend at most, when it set itself a limit. Nothing stops an expense that goes over it.
	 */
	readonly budget: Lookup<Amount>;
	readonly inviteToken: InviteToken;
	readonly createdAt: Date;
}

/**
 * One person of a group. Someone with an account sees the group as theirs; someone without one is a name the others
 * keep accounts for, which an account can take over later through an invitation.
 */
export interface Member {
	readonly id: MemberId;
	readonly name: MemberName;
	readonly account: Lookup<AccountId>;
}

/**
 * Most members a group holds.
 */
export const maxMembers = 100;

/**
 * What a group's members may change about it at any time.
 */
export type GroupSettings = Pick<Group, "name" | "occasion" | "budget">;

/**
 * Something one member paid for others.
 */
export interface Expense {
	readonly id: ExpenseId;
	readonly details: ExpenseDetails;
	readonly createdAt: Date;
}

/**
 * Money one member says they handed another, before it is checked against the group.
 */
export interface PaymentDraft {
	readonly from: MemberId;
	readonly to: MemberId;
	readonly amount: Amount;
	readonly day: CalendarDay;
}

/**
 * Money one member handed another: both are members of the group, and they are two different people. Only
 * `toPaymentDetails` makes one.
 */
export type PaymentDetails = Opaque<PaymentDraft, "PaymentDetails">;

/**
 * Check a payment against the group it is for.
 *
 * @param draft - The payment as written down.
 * @param members - Everyone in the group.
 * @returns The payment, or why it is not one.
 */
export function toPaymentDetails(
	draft: PaymentDraft,
	members: ReadonlySet<MemberId>,
): Result<PaymentDetails, { readonly kind: "unknown-member" } | { readonly kind: "same-member" }> {
	if (!members.has(draft.from) || !members.has(draft.to)) {
		return fail({ kind: "unknown-member" });
	}

	return draft.from === draft.to ? fail({ kind: "same-member" }) : succeed(opaqueRecord<PaymentDetails>(draft));
}

/**
 * Money one member handed another to settle up.
 */
export interface Payment {
	readonly id: PaymentId;
	readonly details: PaymentDetails;
	readonly createdAt: Date;
}

/**
 * Everything a group has on record: the facts its balances are worked out from.
 */
export interface Ledger {
	readonly group: Group;
	readonly members: readonly Member[];
	/**
	 * Newest first.
	 */
	readonly expenses: readonly Expense[];
	/**
	 * Newest first.
	 */
	readonly payments: readonly Payment[];
}
