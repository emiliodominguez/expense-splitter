import type { AccountId, ExpenseId, GroupId, MemberId, OperationId, PaymentId } from "#core/shared/domain/identifiers";
import type { Lookup } from "#core/shared/domain/lookup";

import type { Expense, Group, GroupSettings, InviteToken, Ledger, Member, Payment } from "../domain/ledger";
import type { MemberName } from "../domain/names";

/**
 * Where groups and their records are kept.
 */
export interface LedgerStore {
	/**
	 * Everything a group has on record.
	 */
	load(groupId: GroupId): Lookup<Ledger>;
	/**
	 * The groups an account is a member of, newest first.
	 */
	groupsOf(accountId: AccountId): readonly GroupId[];
	findGroupByInvite(token: InviteToken): Lookup<GroupId>;
	insertGroup(group: Group): void;
	/**
	 * The groups holding an expense that comes back.
	 */
	groupsRepeating(): readonly GroupId[];
	updateGroup(groupId: GroupId, settings: GroupSettings): void;
	setInviteToken(groupId: GroupId, token: InviteToken): void;
	/**
	 * Remove a group with its members and records.
	 */
	deleteGroup(groupId: GroupId): void;
	insertMember(groupId: GroupId, member: Member): void;
	renameMember(memberId: MemberId, name: MemberName): void;
	/**
	 * Make a member the one an account sees the group through.
	 */
	linkMember(memberId: MemberId, accountId: AccountId): void;
	/**
	 * Leave a member as a name with no account behind it.
	 */
	unlinkMember(memberId: MemberId): void;
	deleteMember(memberId: MemberId): void;
	insertExpense(groupId: GroupId, expense: Expense): void;
	/**
	 * Replace what an expense says, keeping its identity and when it was first written down.
	 */
	replaceExpense(groupId: GroupId, expense: Expense): void;
	deleteExpense(expenseId: ExpenseId): void;
	insertPayment(groupId: GroupId, payment: Payment): void;
	deletePayment(paymentId: PaymentId): void;
}

/**
 * Remembers which attempts to create something already went through, so asking again creates nothing more.
 */
export interface OperationStore {
	/**
	 * The group an account's earlier attempt wrote to, when there was one.
	 */
	find(accountId: AccountId, operationId: OperationId): Lookup<GroupId>;
	record(accountId: AccountId, operationId: OperationId, groupId: GroupId): void;
	/**
	 * Forget every attempt of an account that is being deleted.
	 */
	forget(accountId: AccountId): void;
}

/**
 * Mints the secrets of invitation links.
 */
export interface InviteTokens {
	mint(): InviteToken;
}
