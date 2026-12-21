import type { Clock, UnitOfWork } from "#core/shared/application/ports";
import type { AccountId, ExpenseId, GroupId, IdentifierSource, MemberId, OperationId, PaymentId } from "#core/shared/domain/identifiers";
import { absent, found, type Lookup } from "#core/shared/domain/lookup";
import { fail, type Result, succeed } from "#core/shared/domain/result";

import { expenseAdded, type GroupActivity, paymentAdded, type Telling } from "../domain/activity";
import { type Balance, balancesOf, settle, type Transfer } from "../domain/balances";
import { type ExpenseDraft, type ExpenseFailure, partsOf, toExpenseDetails } from "../domain/expense";
import {
	type Expense,
	type GroupSettings,
	type InviteToken,
	type Ledger,
	maxMembers,
	type Member,
	type PaymentDraft,
	toPaymentDetails,
} from "../domain/ledger";
import type { CalendarDay, CurrencyCode } from "../domain/money";
import type { GroupName, MemberName } from "../domain/names";
import type { Occasion } from "../domain/occasion";
import { dayOf, dueDays, maxCatchUp } from "../domain/repeat";
import type { InviteTokens, LedgerStore, OperationStore } from "./ports";

/**
 * What the group service is assembled from.
 */
export interface GroupServiceParts {
	readonly ledgers: LedgerStore;
	readonly operations: OperationStore;
	readonly invites: InviteTokens;
	readonly ids: IdentifierSource;
	readonly clock: Clock;
	readonly unitOfWork: UnitOfWork;
	/**
	 * Told a group changed, was deleted, or gained or lost someone who can open it, once the change is written.
	 */
	readonly onGroupChanged: (groupId: GroupId) => void;
	/**
	 * Told what a member wrote down that others would want to hear about, once it is written. Writing it down again with
	 * the same operation tells nobody twice.
	 */
	readonly onActivity: (activity: GroupActivity) => void;
}

/**
 * A group as one of its members sees it: its records, which member they are, where everyone stands and the payments that
 * would settle it.
 */
export interface GroupView {
	readonly ledger: Ledger;
	readonly me: MemberId;
	readonly balances: readonly Balance[];
	readonly transfers: readonly Transfer[];
}

/**
 * What a person gives to start a group.
 */
export interface NewGroup {
	readonly name: GroupName;
	readonly currency: CurrencyCode;
	readonly occasion: Occasion;
	/**
	 * What the person starting it is called in it.
	 */
	readonly memberName: MemberName;
}

/**
 * What an invitation shows the person who opened it: they are in the group already, or which group it is and which of
 * its names nobody with an account has taken yet.
 */
export type Invitation =
	| { readonly kind: "member"; readonly groupId: GroupId }
	| { readonly kind: "invited"; readonly groupName: GroupName; readonly unclaimed: readonly Member[] };

/**
 * How someone joins: as a new member with a name, or by taking over a name the group already keeps accounts for.
 */
export type JoinAs = { readonly kind: "new"; readonly name: MemberName } | { readonly kind: "claim"; readonly memberId: MemberId };

/**
 * A group the caller is not a member of looks exactly like one that does not exist.
 */
export interface GroupNotFound {
	readonly kind: "group-not-found";
}

export interface GroupFull {
	readonly kind: "group-full";
	readonly maximum: number;
}

/**
 * An expense that comes back is dated so far back that it would be due the most times one go writes, or more.
 */
export interface RepeatTooFarBack {
	readonly kind: "repeat-too-far-back";
	readonly maximum: number;
}

export interface InvalidInvite {
	readonly kind: "invalid-invite";
}

/**
 * Groups and what their members record in them. Every operation is asked by an account and answers only about groups
 * that account is a member of. Removing something that is already gone succeeds, and creating something twice with the
 * same operation creates it once. Whoever is told a group changed is told while the change is being written; nothing
 * else runs until it is, so by the time they ask, they see it.
 */
export interface GroupService {
	list(actor: AccountId): readonly GroupView[];
	/**
	 * Start a group. Asking again with the same operation answers with the group it started, and starts no other: once
	 * that group is deleted or left, the operation finds no group.
	 */
	create(actor: AccountId, operationId: OperationId, group: NewGroup): Result<GroupView, GroupNotFound>;
	get(actor: AccountId, groupId: GroupId): Result<GroupView, GroupNotFound>;
	/**
	 * Change what a group is called, what it is for and what it means to spend at most.
	 */
	update(actor: AccountId, groupId: GroupId, settings: GroupSettings): Result<GroupView, GroupNotFound>;
	delete(actor: AccountId, groupId: GroupId): void;
	/**
	 * Stop being the account behind a member. The member stays as a name, with its records.
	 */
	leave(actor: AccountId, groupId: GroupId): Result<void, { readonly kind: "last-member" }>;
	/**
	 * Replace the invitation link, so the old one lets nobody else in.
	 */
	rotateInvite(actor: AccountId, groupId: GroupId): Result<GroupView, GroupNotFound>;
	openInvite(actor: AccountId, token: InviteToken): Result<Invitation, InvalidInvite>;
	join(actor: AccountId, token: InviteToken, as: JoinAs): Result<GroupView, InvalidInvite | GroupFull | { readonly kind: "member-unavailable" }>;
	addMember(actor: AccountId, operationId: OperationId, groupId: GroupId, name: MemberName): Result<GroupView, GroupNotFound | GroupFull>;
	renameMember(
		actor: AccountId,
		groupId: GroupId,
		memberId: MemberId,
		name: MemberName,
	): Result<GroupView, GroupNotFound | { readonly kind: "unknown-member" }>;
	/**
	 * Remove a name nobody has an account behind and nothing is recorded for.
	 */
	removeMember(
		actor: AccountId,
		groupId: GroupId,
		memberId: MemberId,
	): Result<GroupView, GroupNotFound | { readonly kind: "member-has-account" } | { readonly kind: "member-in-use" }>;
	addExpense(
		actor: AccountId,
		operationId: OperationId,
		groupId: GroupId,
		draft: ExpenseDraft,
		telling: Telling,
	): Result<GroupView, GroupNotFound | ExpenseFailure | RepeatTooFarBack>;
	updateExpense(
		actor: AccountId,
		groupId: GroupId,
		expenseId: ExpenseId,
		draft: ExpenseDraft,
	): Result<GroupView, GroupNotFound | ExpenseFailure | RepeatTooFarBack | { readonly kind: "expense-not-found" }>;
	deleteExpense(actor: AccountId, groupId: GroupId, expenseId: ExpenseId): Result<GroupView, GroupNotFound>;
	addPayment(
		actor: AccountId,
		operationId: OperationId,
		groupId: GroupId,
		draft: PaymentDraft,
		telling: Telling,
	): Result<GroupView, GroupNotFound | { readonly kind: "unknown-member" } | { readonly kind: "same-member" }>;
	deletePayment(actor: AccountId, groupId: GroupId, paymentId: PaymentId): Result<GroupView, GroupNotFound>;
	/**
	 * Forget an account that is being deleted: its members stay as names, and groups nobody else can open go with it.
	 */
	forgetAccount(accountId: AccountId): void;
	/**
	 * Write down every expense that comes back and is due by today, in every group. Each one due is written once: asking
	 * again the same day writes nothing more. Today is the day in universal time, so an expense may show up some hours
	 * before or after midnight where its group lives. A fault in one group is thrown once every other group was looked at.
	 */
	postDue(): void;
}

/**
 * The member an account sees a group through.
 *
 * @param ledger - The group's records.
 * @param accountId - The account.
 * @returns The member, or undefined when the account is not in the group.
 */
function memberOf(ledger: Ledger, accountId: AccountId): Member | undefined {
	return ledger.members.find(function isActor(member) {
		return member.account.found && member.account.value === accountId;
	});
}

/**
 * How many members of a group have an account behind them.
 *
 * @param ledger - The group's records.
 * @returns The count.
 */
function linkedCount(ledger: Ledger): number {
	return ledger.members.filter(function isLinked(member) {
		return member.account.found;
	}).length;
}

/**
 * The identifiers of everyone in a group.
 *
 * @param ledger - The group's records.
 * @returns The set.
 */
function memberIds(ledger: Ledger): ReadonlySet<MemberId> {
	return new Set(
		ledger.members.map(function idOf(member) {
			return member.id;
		}),
	);
}

/**
 * Whether anything is recorded for a member: an expense they paid or share, or a payment they made or received.
 *
 * @param ledger - The group's records.
 * @param memberId - The member.
 * @returns True when a record names them.
 */
function isOnRecord(ledger: Ledger, memberId: MemberId): boolean {
	const named = new Set<MemberId>();

	for (const expense of ledger.expenses) {
		named.add(expense.details.paidBy);

		for (const part of partsOf(expense.details.split)) {
			named.add(part.member);
		}
	}

	for (const payment of ledger.payments) {
		named.add(payment.details.from);
		named.add(payment.details.to);
	}

	return named.has(memberId);
}

/**
 * Check again an expense made from one already on record, changed only in when it is and whether it comes back.
 *
 * @param draft - The expense.
 * @param members - Everyone in the group.
 * @param currency - The group's currency.
 * @returns The expense; one that no longer holds together is a fault.
 */
function recheck(draft: ExpenseDraft, members: ReadonlySet<MemberId>, currency: CurrencyCode): Expense["details"] {
	const details = toExpenseDetails(draft, members, currency);

	if (!details.ok) {
		throw new Error(`An expense on record does not hold together when it comes back: ${details.error.kind}.`);
	}

	return details.value;
}

/**
 * A group as one of its members sees it.
 *
 * @param ledger - The group's records.
 * @param me - The member looking.
 * @returns The view.
 */
function viewOf(ledger: Ledger, me: MemberId): GroupView {
	const balances = balancesOf(ledger);

	return { ledger, me, balances, transfers: settle(balances) };
}

/**
 * Build the group service.
 *
 * @param parts - Its stores, token mint, identifier source, clock and unit of work.
 * @returns The service.
 */
export function createGroupService(parts: GroupServiceParts): GroupService {
	const { ledgers, operations, invites, ids, clock, unitOfWork, onGroupChanged, onActivity } = parts;

	/**
	 * Open a group for an account that is a member of it.
	 *
	 * @param actor - The account.
	 * @param groupId - The group.
	 * @returns Its records and the actor's member, or that there is no such group for them.
	 */
	function open(actor: AccountId, groupId: GroupId): Result<{ readonly ledger: Ledger; readonly me: Member }, GroupNotFound> {
		const ledger = ledgers.load(groupId);
		const me = ledger.found ? memberOf(ledger.value, actor) : undefined;

		return ledger.found && me ? succeed({ ledger: ledger.value, me }) : fail({ kind: "group-not-found" });
	}

	/**
	 * The group as the actor sees it now, after a change.
	 *
	 * @param actor - The account.
	 * @param groupId - The group.
	 * @returns The view; a group that vanished under a change that just succeeded is a fault.
	 */
	function reopen(actor: AccountId, groupId: GroupId): GroupView {
		const opened = open(actor, groupId);

		if (!opened.ok) {
			throw new Error("A group is gone right after it was changed.");
		}

		return viewOf(opened.value.ledger, opened.value.me.id);
	}

	/**
	 * Run a change to a group the actor is a member of, as one step.
	 *
	 * @param actor - The account.
	 * @param groupId - The group.
	 * @param decide - Decides from the group's records and writes; its failure leaves nothing written.
	 * @returns The group after the change, or the failure.
	 */
	function change<Failure>(
		actor: AccountId,
		groupId: GroupId,
		decide: (ledger: Ledger, me: Member) => Result<void, Failure>,
	): Result<GroupView, Failure | GroupNotFound> {
		const result = unitOfWork.run(function apply(): Result<GroupView, Failure | GroupNotFound> {
			const opened = open(actor, groupId);

			if (!opened.ok) {
				return opened;
			}

			const changed = decide(opened.value.ledger, opened.value.me);

			return changed.ok ? succeed(reopen(actor, groupId)) : changed;
		});

		if (result.ok) {
			onGroupChanged(groupId);
		}

		return result;
	}

	/**
	 * Run a change that creates something, once per operation: asking again with the same operation answers with the
	 * group as it is, and creates nothing.
	 *
	 * @param actor - The account.
	 * @param operationId - Names this attempt.
	 * @param groupId - The group.
	 * @param create - Decides from the group's records and writes; it answers with what to tell the others, if anything.
	 * @returns The group after the change, or the failure.
	 */
	function createOnce<Failure>(
		actor: AccountId,
		operationId: OperationId,
		groupId: GroupId,
		create: (ledger: Ledger, me: Member) => Result<Lookup<GroupActivity>, Failure>,
	): Result<GroupView, Failure | GroupNotFound> {
		const written: GroupActivity[] = [];

		const created = unitOfWork.run(function apply() {
			if (operations.find(actor, operationId).found) {
				return service.get(actor, groupId);
			}

			const changed = change(actor, groupId, function decide(ledger, me): Result<void, Failure> {
				const outcome = create(ledger, me);

				if (!outcome.ok) {
					return outcome;
				}

				if (outcome.value.found) {
					written.push(outcome.value.value);
				}

				return succeed(undefined);
			});

			if (changed.ok) {
				operations.record(actor, operationId, groupId);
			}

			return changed;
		});

		// Only what was written is told, and only once it is: a failure or a repeated operation tells nobody.
		if (created.ok) {
			for (const activity of written) {
				onActivity(activity);
			}
		}

		return created;
	}

	/**
	 * Write down the expenses of one group that came back by a day: each one due becomes the next of its series, and the
	 * newest carries on coming back.
	 *
	 * @param groupId - The group.
	 * @param today - The day.
	 * @returns True when something was written.
	 */
	function postDueIn(groupId: GroupId, today: CalendarDay): boolean {
		return unitOfWork.run(function apply() {
			const ledger = ledgers.load(groupId);

			if (!ledger.found) {
				return false;
			}

			const members = memberIds(ledger.value);
			let wrote = false;

			for (const expense of ledger.value.expenses) {
				const { repeats } = expense.details;
				const days = repeats.found ? dueDays(repeats.value, expense.details.day, today) : [];

				for (const [index, day] of days.entries()) {
					const isNewest = index === days.length - 1;

					ledgers.insertExpense(groupId, {
						id: ids.next<ExpenseId>(),
						details: recheck({ ...expense.details, day, repeats: isNewest ? repeats : absent }, members, ledger.value.group.currency),
						createdAt: clock(),
					});
				}

				if (days.length > 0) {
					ledgers.replaceExpense(groupId, {
						...expense,
						details: recheck({ ...expense.details, repeats: absent }, members, ledger.value.group.currency),
					});

					wrote = true;
				}
			}

			return wrote;
		});
	}

	/**
	 * Check an expense someone wrote down against its group and against today.
	 *
	 * @param draft - The expense as written down.
	 * @param ledger - The group's records.
	 * @returns The expense, or why it is not one, or that it comes back from too far back.
	 */
	function check(draft: ExpenseDraft, ledger: Ledger): Result<Expense["details"], ExpenseFailure | RepeatTooFarBack> {
		const details = toExpenseDetails(draft, memberIds(ledger), ledger.group.currency);
		const today = dayOf(clock());

		if (details.ok && today.found && draft.repeats.found && dueDays(draft.repeats.value, draft.day, today.value).length >= maxCatchUp) {
			return fail({ kind: "repeat-too-far-back", maximum: maxCatchUp });
		}

		return details;
	}

	/**
	 * Write down what came back in one group by today: an expense dated in the past that comes back is due at once.
	 *
	 * @param groupId - The group.
	 * @returns True when something was written.
	 */
	function postDueNow(groupId: GroupId): boolean {
		const today = dayOf(clock());

		return today.found && postDueIn(groupId, today.value);
	}

	const service: GroupService = {
		list(actor) {
			return ledgers.groupsOf(actor).map(function view(groupId) {
				return reopen(actor, groupId);
			});
		},

		create(actor, operationId, group) {
			return unitOfWork.run(function apply() {
				const earlier = operations.find(actor, operationId);

				if (earlier.found) {
					return service.get(actor, earlier.value);
				}

				const groupId = ids.next<GroupId>();

				ledgers.insertGroup({
					id: groupId,
					name: group.name,
					currency: group.currency,
					occasion: group.occasion,
					budget: absent,
					inviteToken: invites.mint(),
					createdAt: clock(),
				});

				ledgers.insertMember(groupId, { id: ids.next<MemberId>(), name: group.memberName, account: found(actor) });

				operations.record(actor, operationId, groupId);

				return succeed(reopen(actor, groupId));
			});
		},

		get(actor, groupId) {
			const opened = open(actor, groupId);

			return opened.ok ? succeed(viewOf(opened.value.ledger, opened.value.me.id)) : opened;
		},

		update(actor, groupId, settings) {
			return change(actor, groupId, function update() {
				ledgers.updateGroup(groupId, settings);

				return succeed(undefined);
			});
		},

		delete(actor, groupId) {
			const deleted = unitOfWork.run(function apply() {
				if (!open(actor, groupId).ok) {
					return false;
				}

				ledgers.deleteGroup(groupId);

				return true;
			});

			if (deleted) {
				onGroupChanged(groupId);
			}
		},

		leave(actor, groupId) {
			const left = unitOfWork.run(function apply(): Result<boolean, { readonly kind: "last-member" }> {
				const opened = open(actor, groupId);

				if (!opened.ok) {
					return succeed(false);
				}

				// Someone must still be able to open the group. The last person in it deletes it instead.
				if (linkedCount(opened.value.ledger) === 1) {
					return fail({ kind: "last-member" });
				}

				ledgers.unlinkMember(opened.value.me.id);

				return succeed(true);
			});

			if (!left.ok) {
				return left;
			}

			if (left.value) {
				onGroupChanged(groupId);
			}

			return succeed(undefined);
		},

		rotateInvite(actor, groupId) {
			return change(actor, groupId, function rotate() {
				ledgers.setInviteToken(groupId, invites.mint());

				return succeed(undefined);
			});
		},

		openInvite(actor, token) {
			const groupId = ledgers.findGroupByInvite(token);
			const ledger = groupId.found ? ledgers.load(groupId.value) : groupId;

			if (!ledger.found) {
				return fail({ kind: "invalid-invite" });
			}

			return succeed(
				memberOf(ledger.value, actor)
					? { kind: "member", groupId: ledger.value.group.id }
					: {
							kind: "invited",
							groupName: ledger.value.group.name,
							unclaimed: ledger.value.members.filter(function isUnclaimed(member) {
								return !member.account.found;
							}),
						},
			);
		},

		join(actor, token, as) {
			return unitOfWork.run(function apply() {
				const groupId = ledgers.findGroupByInvite(token);
				const ledger = groupId.found ? ledgers.load(groupId.value) : groupId;

				if (!ledger.found) {
					return fail({ kind: "invalid-invite" });
				}

				const already = memberOf(ledger.value, actor);

				if (already) {
					return succeed(viewOf(ledger.value, already.id));
				}

				if (as.kind === "claim") {
					const claimed = ledger.value.members.find(function isClaimed(member) {
						return member.id === as.memberId;
					});

					if (!claimed || claimed.account.found) {
						return fail({ kind: "member-unavailable" });
					}

					ledgers.linkMember(claimed.id, actor);
				} else {
					if (ledger.value.members.length >= maxMembers) {
						return fail({ kind: "group-full", maximum: maxMembers });
					}

					ledgers.insertMember(ledger.value.group.id, { id: ids.next<MemberId>(), name: as.name, account: found(actor) });
				}

				onGroupChanged(ledger.value.group.id);

				return succeed(reopen(actor, ledger.value.group.id));
			});
		},

		addMember(actor, operationId, groupId, name) {
			return createOnce(actor, operationId, groupId, function add(ledger): Result<Lookup<GroupActivity>, GroupFull> {
				if (ledger.members.length >= maxMembers) {
					return fail({ kind: "group-full", maximum: maxMembers });
				}

				ledgers.insertMember(groupId, { id: ids.next<MemberId>(), name, account: { found: false } });

				return succeed(absent);
			});
		},

		renameMember(actor, groupId, memberId, name) {
			return change(actor, groupId, function rename(ledger): Result<void, { readonly kind: "unknown-member" }> {
				if (!memberIds(ledger).has(memberId)) {
					return fail({ kind: "unknown-member" });
				}

				ledgers.renameMember(memberId, name);

				return succeed(undefined);
			});
		},

		removeMember(actor, groupId, memberId) {
			return change(actor, groupId, function remove(ledger): Result<
				void,
				{ readonly kind: "member-has-account" } | { readonly kind: "member-in-use" }
			> {
				const member = ledger.members.find(function isTarget(candidate) {
					return candidate.id === memberId;
				});

				if (!member) {
					return succeed(undefined);
				}

				if (member.account.found) {
					return fail({ kind: "member-has-account" });
				}

				if (isOnRecord(ledger, memberId)) {
					return fail({ kind: "member-in-use" });
				}

				ledgers.deleteMember(memberId);

				return succeed(undefined);
			});
		},

		addExpense(actor, operationId, groupId, draft, telling) {
			return createOnce(actor, operationId, groupId, function add(ledger, me): Result<
				Lookup<GroupActivity>,
				ExpenseFailure | RepeatTooFarBack
			> {
				const details = check(draft, ledger);

				if (!details.ok) {
					return details;
				}

				ledgers.insertExpense(groupId, { id: ids.next<ExpenseId>(), details: details.value, createdAt: clock() });
				postDueNow(groupId);

				return succeed(telling === "tell-others" ? found(expenseAdded(ledger, me, details.value)) : absent);
			});
		},

		updateExpense(actor, groupId, expenseId, draft) {
			return change(actor, groupId, function update(ledger): Result<
				void,
				ExpenseFailure | RepeatTooFarBack | { readonly kind: "expense-not-found" }
			> {
				const expense = ledger.expenses.find(function isTarget(candidate) {
					return candidate.id === expenseId;
				});

				if (!expense) {
					return fail({ kind: "expense-not-found" });
				}

				const details = check(draft, ledger);

				if (!details.ok) {
					return details;
				}

				ledgers.replaceExpense(groupId, { id: expense.id, details: details.value, createdAt: expense.createdAt });
				postDueNow(groupId);

				return succeed(undefined);
			});
		},

		deleteExpense(actor, groupId, expenseId) {
			return change(actor, groupId, function remove(ledger) {
				// Only an expense of this group: an identifier from another group removes nothing.
				if (
					ledger.expenses.some(function isTarget(expense) {
						return expense.id === expenseId;
					})
				) {
					ledgers.deleteExpense(expenseId);
				}

				return succeed(undefined);
			});
		},

		addPayment(actor, operationId, groupId, draft, telling) {
			return createOnce(actor, operationId, groupId, function add(ledger, me): Result<
				Lookup<GroupActivity>,
				{ readonly kind: "unknown-member" } | { readonly kind: "same-member" }
			> {
				const details = toPaymentDetails(draft, memberIds(ledger));

				if (!details.ok) {
					return details;
				}

				ledgers.insertPayment(groupId, { id: ids.next<PaymentId>(), details: details.value, createdAt: clock() });

				return succeed(telling === "tell-others" ? found(paymentAdded(ledger, me, details.value)) : absent);
			});
		},

		deletePayment(actor, groupId, paymentId) {
			return change(actor, groupId, function remove(ledger) {
				if (
					ledger.payments.some(function isTarget(payment) {
						return payment.id === paymentId;
					})
				) {
					ledgers.deletePayment(paymentId);
				}

				return succeed(undefined);
			});
		},

		forgetAccount(accountId) {
			unitOfWork.run(function apply() {
				for (const groupId of ledgers.groupsOf(accountId)) {
					const opened = open(accountId, groupId);

					if (opened.ok && linkedCount(opened.value.ledger) === 1) {
						ledgers.deleteGroup(groupId);
					} else if (opened.ok) {
						ledgers.unlinkMember(opened.value.me.id);
					}

					onGroupChanged(groupId);
				}

				operations.forget(accountId);
			});
		},

		postDue() {
			const faults: unknown[] = [];

			// One group at a time, each in its own step: a fault in one leaves the others written.
			for (const groupId of ledgers.groupsRepeating()) {
				try {
					if (postDueNow(groupId)) {
						onGroupChanged(groupId);
					}
				} catch (error) {
					faults.push(error);
				}
			}

			if (faults.length > 0) {
				throw new AggregateError(faults, "Some expenses that come back could not be written down.");
			}
		},
	};

	return service;
}
