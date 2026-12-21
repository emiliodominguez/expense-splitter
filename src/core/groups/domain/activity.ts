import type { AccountId } from "#core/shared/domain/identifiers";

import type { ExpenseDetails } from "./expense";
import type { Group, Ledger, Member, PaymentDetails } from "./ledger";

/**
 * Something a member wrote down that others in the group would want to hear about, with the accounts to tell: never the
 * one who wrote it.
 */
export type GroupActivity =
	| {
			readonly kind: "expense-added";
			readonly group: Group;
			readonly by: Member;
			readonly expense: ExpenseDetails;
			readonly audience: readonly AccountId[];
	  }
	| {
			readonly kind: "payment-added";
			readonly group: Group;
			readonly by: Member;
			readonly payment: PaymentDetails;
			/**
			 * Whoever handed the money over, when they are to be told.
			 */
			readonly payer: Member;
			/**
			 * Whoever received it.
			 */
			readonly payee: Member;
			readonly audience: readonly AccountId[];
	  };

/**
 * Whether the others hear about something a member adds: they do when it is written down as it happens, and they do
 * not when it is brought in from somewhere else, many entries at a time.
 */
export type Telling = "tell-others" | "quietly";

/**
 * The accounts behind some members, other than the one who acted.
 *
 * @param members - The members concerned.
 * @param by - Who acted.
 * @returns Each account once.
 */
function accountsOf(members: readonly Member[], by: Member): readonly AccountId[] {
	const accounts = members.flatMap(function toAccount(member) {
		return member.account.found && member.id !== by.id ? [member.account.value] : [];
	});

	return [...new Set(accounts)];
}

/**
 * What to tell a group when one of its members adds an expense: everyone else who signs in to it hears.
 *
 * @param ledger - The group's records.
 * @param by - Who added it.
 * @param expense - The expense.
 * @returns The activity.
 */
export function expenseAdded(ledger: Ledger, by: Member, expense: ExpenseDetails): GroupActivity {
	return { kind: "expense-added", group: ledger.group, by, expense, audience: accountsOf(ledger.members, by) };
}

/**
 * What to tell a group when one of its members writes down a payment: the two it is between hear, and nobody else.
 *
 * @param ledger - The group's records.
 * @param by - Who wrote it down.
 * @param payment - The payment, between two members of the group.
 * @returns The activity.
 */
export function paymentAdded(ledger: Ledger, by: Member, payment: PaymentDetails): GroupActivity {
	const payer = ledger.members.find((member) => member.id === payment.from);
	const payee = ledger.members.find((member) => member.id === payment.to);

	if (!payer || !payee) {
		throw new Error("A payment is between people its group does not have.");
	}

	return { kind: "payment-added", group: ledger.group, by, payment, payer, payee, audience: accountsOf([payer, payee], by) };
}
