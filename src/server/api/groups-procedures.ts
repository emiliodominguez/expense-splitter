import type { InputOf } from "#contracts/api";
import type { ExpenseInput, GroupDto, GroupSummaryDto, OriginalDto, PaymentInput, SplitDto } from "#contracts/groups";
import type { Failure } from "#contracts/system";
import {
	type Amount,
	type CalendarDay,
	type Description,
	descriptionMaxLength,
	type ExpenseDraft,
	type GroupName,
	groupNameMaxLength,
	type GroupService,
	type GroupView,
	type Item,
	type JoinAs,
	type MemberName,
	type Note,
	noteMaxLength,
	type Original,
	type PaymentDraft,
	sharesOf,
	type Split,
	type Telling,
	toAmount,
	toCalendarDay,
	toDescription,
	toGroupName,
	toMemberName,
	toNote,
} from "#core/groups/index";
import { type AccountId, asIdentifier, type MemberId } from "#core/shared/domain/identifiers";
import { absent, found, type Lookup } from "#core/shared/domain/lookup";
import { opaqueText } from "#core/shared/domain/opaque";
import { assertNever, fail, type Result, succeed } from "#core/shared/domain/result";

import { accountProcedure, answer, type Runners } from "./procedure";

/**
 * What the groups show of the accounts behind their members. The groups themselves know accounts only by their
 * identifier.
 */
export interface AccountFacts {
	/**
	 * Says where an account wants to be paid.
	 */
	readonly aliasOf: (accountId: AccountId) => Lookup<string>;
	/**
	 * Says the key of the picture an account wears.
	 */
	readonly avatarOf: (accountId: AccountId) => Lookup<string>;
}

type GroupsRunners = Pick<Runners, Extract<keyof Runners, `${"groups" | "members" | "expenses" | "payments"}/${string}`>>;

/**
 * The failure kinds the group service answers with, across its operations.
 */
type ServiceFailure = Extract<
	| ReturnType<GroupService["create"]>
	| ReturnType<GroupService["leave"]>
	| ReturnType<GroupService["openInvite"]>
	| ReturnType<GroupService["join"]>
	| ReturnType<GroupService["addMember"]>
	| ReturnType<GroupService["renameMember"]>
	| ReturnType<GroupService["removeMember"]>
	| ReturnType<GroupService["addExpense"]>
	| ReturnType<GroupService["updateExpense"]>
	| ReturnType<GroupService["addPayment"]>,
	{ readonly ok: false }
>["error"];

/**
 * The failure a service outcome travels as.
 *
 * @param failure - What the service answered.
 * @returns The failure of the contract.
 */
function toFailure(failure: ServiceFailure): Failure {
	switch (failure.kind) {
		// A group someone is not in, and anything inside it, answers exactly like one that does not exist.
		case "group-not-found":
		case "expense-not-found": {
			return { code: "errors.not-found", params: {} };
		}

		case "group-full": {
			return { code: "errors.group-full", params: { maximum: failure.maximum } };
		}

		case "invalid-invite": {
			return { code: "errors.invalid-invite", params: {} };
		}

		case "member-unavailable": {
			return { code: "errors.member-unavailable", params: {} };
		}

		case "member-has-account": {
			return { code: "errors.member-has-account", params: {} };
		}

		case "member-in-use": {
			return { code: "errors.member-in-use", params: {} };
		}

		case "last-member": {
			return { code: "errors.last-member", params: {} };
		}

		case "unknown-member": {
			return { code: "errors.unknown-member", params: {} };
		}

		case "same-member": {
			return { code: "errors.same-member", params: {} };
		}

		case "original-in-group-currency": {
			return { code: "errors.original-in-group-currency", params: {} };
		}

		case "repeat-off-schedule": {
			return { code: "errors.repeat-off-schedule", params: {} };
		}

		case "repeat-too-far-back": {
			return { code: "errors.repeat-too-far-back", params: { maximum: failure.maximum } };
		}

		case "split-empty": {
			return { code: "errors.split-empty", params: {} };
		}

		case "too-many-items": {
			return { code: "errors.too-many-items", params: { maximum: failure.maximum } };
		}

		case "split-duplicate-member": {
			return { code: "errors.split-duplicate-member", params: {} };
		}

		case "split-invalid-value": {
			return { code: "errors.split-invalid-value", params: {} };
		}

		case "split-total-mismatch": {
			return { code: "errors.split-total-mismatch", params: {} };
		}

		case "split-percent-mismatch": {
			return { code: "errors.split-percent-mismatch", params: {} };
		}

		default: {
			return assertNever(failure);
		}
	}
}

/**
 * A group as its member's interface shows it.
 *
 * @param view - The group as the service sees it for that member.
 * @param facts - What to show of the accounts behind the members.
 * @returns Its public form.
 */
function toGroupDto(view: GroupView, { aliasOf, avatarOf }: AccountFacts): GroupDto {
	const { ledger } = view;

	const balances = new Map(
		view.balances.map(function entry(balance) {
			return [balance.member, balance.amount];
		}),
	);

	const payees = new Set(
		view.transfers
			.filter(function isMine(transfer) {
				return transfer.from === view.me;
			})
			.map(function receiverOf(transfer) {
				return transfer.to;
			}),
	);

	return {
		id: ledger.group.id,
		name: ledger.group.name,
		currency: ledger.group.currency,
		occasion: ledger.group.occasion,
		budget: ledger.group.budget.found ? String(ledger.group.budget.value) : null,
		inviteToken: ledger.group.inviteToken,
		me: view.me,
		members: ledger.members.map(function toMember(member) {
			// Where someone wants to be paid is for whoever has to pay them, and for themselves to pass on.
			const alias = member.account.found && (member.id === view.me || payees.has(member.id)) ? aliasOf(member.account.value) : absent;

			const avatar = member.account.found ? avatarOf(member.account.value) : absent;

			return {
				id: member.id,
				name: member.name,
				hasAccount: member.account.found,
				avatar: avatar.found ? avatar.value : null,
				paymentAlias: alias.found ? alias.value : null,
				balance: String(balances.get(member.id) ?? 0n),
			};
		}),
		expenses: ledger.expenses.map(function toExpense(expense) {
			const { details } = expense;

			return {
				id: expense.id,
				description: details.description,
				amount: String(details.amount),
				original: details.original.found
					? { currency: details.original.value.currency, amount: String(details.original.value.amount) }
					: null,
				paidBy: details.paidBy,
				day: details.day,
				split: toSplitDto(details.split),
				category: details.category,
				note: details.note.found ? details.note.value : null,
				repeats: details.repeats.found ? details.repeats.value : null,
				shares: sharesOf(details).map(function toShare(share) {
					return { member: share.member, amount: String(share.amount) };
				}),
			};
		}),
		payments: ledger.payments.map(function toPayment(payment) {
			const { details } = payment;

			return { id: payment.id, from: details.from, to: details.to, amount: String(details.amount), day: details.day };
		}),
		transfers: view.transfers.map(function toTransfer(transfer) {
			return { from: transfer.from, to: transfer.to, amount: String(transfer.amount) };
		}),
	};
}

/**
 * A group in the list of its member's groups.
 *
 * @param view - The group as the service sees it for that member.
 * @returns Its line in the list.
 */
function toSummaryDto(view: GroupView): GroupSummaryDto {
	const mine = view.balances.find(function isMine(balance) {
		return balance.member === view.me;
	});

	return {
		id: view.ledger.group.id,
		name: view.ledger.group.name,
		currency: view.ledger.group.currency,
		occasion: view.ledger.group.occasion,
		memberCount: view.ledger.members.length,
		balance: String(mine?.amount ?? 0n),
	};
}

/**
 * A split as the interface shows it.
 *
 * @param split - How an expense is divided.
 * @returns Its public form.
 */
function toSplitDto(split: Split): SplitDto {
	switch (split.kind) {
		case "equal": {
			return { kind: "equal", members: [...split.members] };
		}

		case "exact": {
			return {
				kind: "exact",
				entries: split.entries.map(function exact(entry) {
					return { member: entry.member, amount: String(entry.amount) };
				}),
			};
		}

		case "percent": {
			return {
				kind: "percent",
				entries: split.entries.map(function percent(entry) {
					return { member: entry.member, basisPoints: Number(entry.basisPoints) };
				}),
			};
		}

		case "shares": {
			return {
				kind: "shares",
				entries: split.entries.map(function shares(entry) {
					return { member: entry.member, parts: Number(entry.parts) };
				}),
			};
		}

		case "items": {
			return {
				kind: "items",
				items: split.items.map(function line(item) {
					return { name: item.name, amount: String(item.amount), members: [...item.members] };
				}),
			};
		}

		default: {
			return assertNever(split);
		}
	}
}

/**
 * Read a split from a request. Only its shape and the names of a bill's lines are read here; whether it holds together
 * is the group's to say.
 *
 * @param split - The split as sent.
 * @returns The split in the domain's terms, or the failure to answer with when a line has no name.
 */
function readSplit(split: SplitDto): Result<Split, Failure> {
	switch (split.kind) {
		case "equal": {
			return succeed({ kind: "equal", members: split.members.map(asIdentifier<MemberId>) });
		}

		case "exact": {
			return succeed({
				kind: "exact",
				entries: split.entries.map(function exact(entry) {
					return { member: asIdentifier<MemberId>(entry.member), amount: BigInt(entry.amount) };
				}),
			});
		}

		case "percent": {
			return succeed({
				kind: "percent",
				entries: split.entries.map(function percent(entry) {
					return { member: asIdentifier<MemberId>(entry.member), basisPoints: BigInt(entry.basisPoints) };
				}),
			});
		}

		case "shares": {
			return succeed({
				kind: "shares",
				entries: split.entries.map(function shares(entry) {
					return { member: asIdentifier<MemberId>(entry.member), parts: BigInt(entry.parts) };
				}),
			});
		}

		case "items": {
			const items: Item[] = [];

			for (const line of split.items) {
				const name = readDescription(line.name);

				if (!name.ok) {
					return name;
				}

				items.push({ name: name.value, amount: BigInt(line.amount), members: line.members.map(asIdentifier<MemberId>) });
			}

			return succeed({ kind: "items", items });
		}

		default: {
			return assertNever(split);
		}
	}
}

/**
 * Read a group's name from a request.
 *
 * @param text - What was typed.
 * @returns The name, or the failure to answer with.
 */
function readGroupName(text: string): Result<GroupName, Failure> {
	const name = toGroupName(text);

	return name.ok ? name : fail({ code: "errors.invalid-group-name", params: { maximum: groupNameMaxLength } });
}

/**
 * Read a member's name from a request.
 *
 * @param text - What was typed.
 * @returns The name, or the failure to answer with.
 */
function readMemberName(text: string): Result<MemberName, Failure> {
	const name = toMemberName(text);

	return name.ok ? name : fail({ code: "errors.invalid-name", params: {} });
}

/**
 * Read an amount from a request.
 *
 * @param digits - Minor units, in digits.
 * @returns The amount, or the failure to answer with.
 */
function readAmount(digits: string): Result<Amount, Failure> {
	const amount = toAmount(BigInt(digits));

	return amount.ok ? amount : fail({ code: "errors.invalid-amount", params: {} });
}

/**
 * Read a day from a request.
 *
 * @param text - A date as sent.
 * @returns The day, or the failure to answer with.
 */
function readDay(text: string): Result<CalendarDay, Failure> {
	const day = toCalendarDay(text);

	return day.ok ? day : fail({ code: "errors.invalid-date", params: {} });
}

/**
 * Read an expense's description from a request.
 *
 * @param text - What was typed.
 * @returns The description, or the failure to answer with.
 */
function readDescription(text: string): Result<Description, Failure> {
	const description = toDescription(text);

	return description.ok ? description : fail({ code: "errors.invalid-description", params: { maximum: descriptionMaxLength } });
}

/**
 * Read how someone joins a group from a request.
 *
 * @param as - The choice as sent.
 * @returns The choice in the domain's terms, or the failure to answer with.
 */
function readJoinAs(as: InputOf<"groups/join">["as"]): Result<JoinAs, Failure> {
	if (as.kind === "claim") {
		return succeed({ kind: "claim", memberId: asIdentifier(as.memberId) });
	}

	const name = readMemberName(as.name);

	return name.ok ? succeed({ kind: "new", name: name.value }) : name;
}

/**
 * Read the note of an expense.
 *
 * @param input - What a request said, or null for none.
 * @returns The note when there is one, or the failure to answer with.
 */
function readNote(input: string | null): Result<Lookup<Note>, Failure> {
	if (input === null) {
		return succeed(absent);
	}

	const note = toNote(input);

	return note.ok ? succeed(found(note.value)) : fail({ code: "errors.invalid-note", params: { maximum: noteMaxLength } });
}

/**
 * Read what a group means to spend at most.
 *
 * @param input - What a request said, or null for no limit.
 * @returns The budget when there is one, or the failure to answer with.
 */
function readBudget(input: string | null): Result<Lookup<Amount>, Failure> {
	if (input === null) {
		return succeed(absent);
	}

	const amount = readAmount(input);

	return amount.ok ? succeed(found(amount.value)) : amount;
}

/**
 * Read what an expense was paid in from a request.
 *
 * @param input - The original currency and amount as sent, or null when it was paid in the group's currency.
 * @returns The original or that there is none, or the failure to answer with.
 */
function readOriginal(input: OriginalDto | null): Result<Lookup<Original>, Failure> {
	if (input === null) {
		return succeed(absent);
	}

	const amount = readAmount(input.amount);

	return amount.ok ? succeed(found({ currency: input.currency, amount: amount.value })) : amount;
}

/**
 * Read an expense from a request.
 *
 * @param input - The expense as sent.
 * @returns The draft, or the first failure to answer with.
 */
function readExpense(input: ExpenseInput): Result<ExpenseDraft, Failure> {
	const description = readDescription(input.description);

	if (!description.ok) {
		return description;
	}

	const amount = readAmount(input.amount);

	if (!amount.ok) {
		return amount;
	}

	const day = readDay(input.day);

	if (!day.ok) {
		return day;
	}

	const original = readOriginal(input.original);

	if (!original.ok) {
		return original;
	}

	const split = readSplit(input.split);

	if (!split.ok) {
		return split;
	}

	const note = readNote(input.note);

	if (!note.ok) {
		return note;
	}

	return succeed({
		description: description.value,
		amount: amount.value,
		original: original.value,
		paidBy: asIdentifier(input.paidBy),
		day: day.value,
		split: split.value,
		category: input.category,
		note: note.value,
		repeats: input.repeats === null ? absent : found(input.repeats),
	});
}

/**
 * Read a payment from a request.
 *
 * @param input - The payment as sent.
 * @returns The draft, or the first failure to answer with.
 */
function readPayment(input: PaymentInput): Result<PaymentDraft, Failure> {
	const amount = readAmount(input.amount);

	if (!amount.ok) {
		return amount;
	}

	const day = readDay(input.day);

	return day.ok ? succeed({ from: asIdentifier(input.from), to: asIdentifier(input.to), amount: amount.value, day: day.value }) : day;
}

/**
 * Whether the others hear about an entry, from what its request says.
 *
 * @param quiet - Present when the entry is brought in from somewhere else.
 * @returns The telling.
 */
function tellingOf(quiet: true | undefined): Telling {
	return quiet ? "quietly" : "tell-others";
}

/**
 * The group procedures: each reads its request into domain values, calls the service as the signed-in account and maps
 * every outcome to an answer of the contract.
 *
 * @param groups - The group service.
 * @param facts - What to show of the accounts behind the members, to the people who share a group with them.
 * @returns The runners.
 */
export function createGroupsRunners(groups: GroupService, facts: AccountFacts): GroupsRunners {
	/**
	 * The answer of a procedure that shows the group after what it did.
	 *
	 * @param outcome - What the service answered.
	 * @returns The answer holding the group, or the failure of the contract.
	 */
	function groupAnswer(
		outcome: Result<GroupView, ServiceFailure>,
	): Result<{ readonly value: GroupDto; readonly session: { readonly kind: "keep" } }, Failure> {
		return outcome.ok ? succeed({ value: toGroupDto(outcome.value, facts), session: { kind: "keep" } }) : fail(toFailure(outcome.error));
	}

	return {
		"groups/list": accountProcedure("groups/list", function list(_input, caller) {
			return answer({ groups: groups.list(caller.account.id).map(toSummaryDto) });
		}),

		"groups/create": accountProcedure("groups/create", function create(input, caller) {
			const name = readGroupName(input.name);

			if (!name.ok) {
				return name;
			}

			const memberName = readMemberName(input.memberName);

			if (!memberName.ok) {
				return memberName;
			}

			return groupAnswer(
				groups.create(caller.account.id, asIdentifier(input.operationId), {
					name: name.value,
					currency: input.currency,
					occasion: input.occasion,
					memberName: memberName.value,
				}),
			);
		}),

		"groups/get": accountProcedure("groups/get", function get(input, caller) {
			return groupAnswer(groups.get(caller.account.id, asIdentifier(input.groupId)));
		}),

		"groups/update": accountProcedure("groups/update", function update(input, caller) {
			const name = readGroupName(input.name);

			if (!name.ok) {
				return name;
			}

			const budget = readBudget(input.budget);

			if (!budget.ok) {
				return budget;
			}

			return groupAnswer(
				groups.update(caller.account.id, asIdentifier(input.groupId), { name: name.value, occasion: input.occasion, budget: budget.value }),
			);
		}),

		"groups/delete": accountProcedure("groups/delete", function remove(input, caller) {
			groups.delete(caller.account.id, asIdentifier(input.groupId));

			return answer({});
		}),

		"groups/leave": accountProcedure("groups/leave", function leave(input, caller) {
			const left = groups.leave(caller.account.id, asIdentifier(input.groupId));

			return left.ok ? answer({}) : fail(toFailure(left.error));
		}),

		"groups/rotate-invite": accountProcedure("groups/rotate-invite", function rotate(input, caller) {
			return groupAnswer(groups.rotateInvite(caller.account.id, asIdentifier(input.groupId)));
		}),

		"groups/open-invite": accountProcedure("groups/open-invite", function openInvite(input, caller) {
			const invitation = groups.openInvite(caller.account.id, opaqueText(input.token));

			if (!invitation.ok) {
				return fail(toFailure(invitation.error));
			}

			return answer(
				invitation.value.kind === "member"
					? { kind: "member", groupId: invitation.value.groupId }
					: {
							kind: "invited",
							groupName: invitation.value.groupName,
							unclaimed: invitation.value.unclaimed.map(function toName(member) {
								return { id: member.id, name: member.name };
							}),
						},
			);
		}),

		"groups/join": accountProcedure("groups/join", function join(input, caller) {
			const as = readJoinAs(input.as);

			return as.ok ? groupAnswer(groups.join(caller.account.id, opaqueText(input.token), as.value)) : as;
		}),

		"members/add": accountProcedure("members/add", function add(input, caller) {
			const name = readMemberName(input.name);

			if (!name.ok) {
				return name;
			}

			return groupAnswer(groups.addMember(caller.account.id, asIdentifier(input.operationId), asIdentifier(input.groupId), name.value));
		}),

		"members/rename": accountProcedure("members/rename", function rename(input, caller) {
			const name = readMemberName(input.name);

			if (!name.ok) {
				return name;
			}

			return groupAnswer(groups.renameMember(caller.account.id, asIdentifier(input.groupId), asIdentifier(input.memberId), name.value));
		}),

		"members/remove": accountProcedure("members/remove", function remove(input, caller) {
			return groupAnswer(groups.removeMember(caller.account.id, asIdentifier(input.groupId), asIdentifier(input.memberId)));
		}),

		"expenses/add": accountProcedure("expenses/add", function add(input, caller) {
			const draft = readExpense(input.expense);

			if (!draft.ok) {
				return draft;
			}

			return groupAnswer(
				groups.addExpense(
					caller.account.id,
					asIdentifier(input.operationId),
					asIdentifier(input.groupId),
					draft.value,
					tellingOf(input.quiet),
				),
			);
		}),

		"expenses/update": accountProcedure("expenses/update", function update(input, caller) {
			const draft = readExpense(input.expense);

			if (!draft.ok) {
				return draft;
			}

			return groupAnswer(groups.updateExpense(caller.account.id, asIdentifier(input.groupId), asIdentifier(input.expenseId), draft.value));
		}),

		"expenses/delete": accountProcedure("expenses/delete", function remove(input, caller) {
			return groupAnswer(groups.deleteExpense(caller.account.id, asIdentifier(input.groupId), asIdentifier(input.expenseId)));
		}),

		"payments/add": accountProcedure("payments/add", function add(input, caller) {
			const draft = readPayment(input.payment);

			if (!draft.ok) {
				return draft;
			}

			return groupAnswer(
				groups.addPayment(
					caller.account.id,
					asIdentifier(input.operationId),
					asIdentifier(input.groupId),
					draft.value,
					tellingOf(input.quiet),
				),
			);
		}),

		"payments/delete": accountProcedure("payments/delete", function remove(input, caller) {
			return groupAnswer(groups.deletePayment(caller.account.id, asIdentifier(input.groupId), asIdentifier(input.paymentId)));
		}),
	};
}
