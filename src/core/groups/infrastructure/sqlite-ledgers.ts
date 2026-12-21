import type { DatabaseSync } from "node:sqlite";

import type { Clock } from "#core/shared/application/ports";
import { type AccountId, asIdentifier, type ExpenseId, type GroupId, type MemberId, type PaymentId } from "#core/shared/domain/identifiers";
import { absent, found, type Lookup } from "#core/shared/domain/lookup";
import { opaqueInteger, opaqueRecord, opaqueText } from "#core/shared/domain/opaque";
import { instant, integer, optionalText, type Row, text } from "#platform/sqlite/rows";

import type { LedgerStore, OperationStore } from "../application/ports";
import {
	type ExpenseDetails,
	type Item,
	type Original,
	type Part,
	partsOf,
	type Split,
	splitFrom,
	type SplitKind,
	splitKinds,
} from "../domain/expense";
import type { Expense, InviteToken, Member, Payment, PaymentDetails } from "../domain/ledger";
import { type Amount, type CalendarDay, currencies, type CurrencyCode } from "../domain/money";
import type { Description, GroupName, MemberName, Note } from "../domain/names";
import { categories, type Category, type Occasion, occasions } from "../domain/occasion";
import type { Repeat } from "../domain/repeat";

/**
 * Read a stored currency, which only ever holds one the app wrote.
 *
 * @param value - What a currency column holds.
 * @returns The currency.
 */
function currencyOf(value: string): CurrencyCode {
	const code = Object.keys(currencies).find(function isStored(candidate): candidate is CurrencyCode {
		return candidate === value;
	});

	if (!code) {
		throw new TypeError("Column currency holds a currency the app does not keep accounts in.");
	}

	return code;
}

/**
 * Read what an expense was paid in, when that was not the group's currency.
 *
 * @param row - Row of the expenses table.
 * @returns The original currency and amount, or that it was paid in the group's.
 */
function originalOf(row: Row): Lookup<Original> {
	const currency = optionalText(row, "original_currency");

	return currency.found ? found({ currency: currencyOf(currency.value), amount: opaqueInteger<Amount>(integer(row, "original_amount")) }) : absent;
}

/**
 * What the two columns of an expense's original hold: both, or neither.
 *
 * @param details - The expense.
 * @returns The currency and the amount, or two empty columns.
 */
function originalColumns(details: ExpenseDetails): readonly [string, bigint] | readonly [null, null] {
	return details.original.found ? [details.original.value.currency, details.original.value.amount] : [null, null];
}

/**
 * Read a stored way of dividing an expense.
 *
 * @param row - Row of the expenses table.
 * @returns The kind of split.
 */
/**
 * Read a column that holds one of a closed set of words.
 *
 * @param row - The row.
 * @param column - The column.
 * @param words - The words it may hold.
 * @returns The word; anything else stored is a fault.
 */
function wordOf<Word extends string>(row: Row, column: string, words: readonly Word[]): Word {
	const value = text(row, column);

	const word = words.find(function isStored(candidate) {
		return candidate === value;
	});

	if (word === undefined) {
		throw new TypeError(`Column ${column} holds a value the app does not know.`);
	}

	return word;
}

/**
 * How an expense comes back, read from its row.
 *
 * @param row - The expense's row.
 * @returns The repeat, when it has one.
 */
function repeatOf(row: Row): Lookup<Repeat> {
	const cadence = optionalText(row, "repeats");

	if (!cadence.found) {
		return absent;
	}

	return found(cadence.value === "monthly" ? { cadence: "monthly", dayOfMonth: Number(integer(row, "repeats_on")) } : { cadence: "weekly" });
}

/**
 * How an expense comes back, as its two columns.
 *
 * @param details - The expense.
 * @returns The cadence and the day of the month, each when there is one.
 */
function repeatColumns(details: ExpenseDetails): readonly [string | null, number | null] {
	if (!details.repeats.found) {
		return [null, null];
	}

	return details.repeats.value.cadence === "monthly" ? ["monthly", details.repeats.value.dayOfMonth] : ["weekly", null];
}

/**
 * What an expense says beyond who paid what: its category, its note and how it comes back, as columns.
 *
 * @param details - The expense.
 * @returns The four columns, in the order they are written.
 */
function extraColumns(details: ExpenseDetails): readonly [Category, string | null, string | null, number | null] {
	return [details.category, details.note.found ? details.note.value : null, ...repeatColumns(details)];
}

/**
 * What a group means to spend at most, read from its row.
 *
 * @param row - The group's row.
 * @returns The budget, when it set one.
 */
function budgetOf(row: Row): Lookup<Amount> {
	const budget = row["budget"];

	return budget === null || budget === undefined ? absent : found(opaqueInteger<Amount>(integer(row, "budget")));
}

/**
 * The note of an expense, read from its row.
 *
 * @param row - The expense's row.
 * @returns The note, when it has one.
 */
function noteOf(row: Row): Lookup<Note> {
	const note = optionalText(row, "note");

	return note.found ? found(opaqueText<Note>(note.value)) : absent;
}

/**
 * Turn a row into a member.
 *
 * @param row - Row of the members table.
 * @returns The member.
 */
function toMember(row: Row): Member {
	const account = optionalText(row, "account_id");

	return {
		id: asIdentifier<MemberId>(text(row, "id")),
		name: opaqueText<MemberName>(text(row, "name")),
		account: account.found ? found(asIdentifier<AccountId>(account.value)) : absent,
	};
}

/**
 * Turn a row into a payment. Stored values were checked when they were written, so reading them back is where they
 * regain their types.
 *
 * @param row - Row of the payments table.
 * @returns The payment.
 */
function toPayment(row: Row): Payment {
	return {
		id: asIdentifier<PaymentId>(text(row, "id")),
		details: opaqueRecord<PaymentDetails>({
			from: asIdentifier<MemberId>(text(row, "from_member")),
			to: asIdentifier<MemberId>(text(row, "to_member")),
			amount: opaqueInteger<Amount>(integer(row, "amount")),
			day: opaqueText<CalendarDay>(text(row, "paid_on")),
		}),
		createdAt: instant(row, "created_at"),
	};
}

/**
 * Keep groups and their records in SQLite.
 *
 * @param database - Open connection.
 * @returns The store.
 */
export function createSqliteLedgers(database: DatabaseSync): LedgerStore {
	const groupById = database.prepare("SELECT * FROM groups WHERE id = ?");
	const groupByInvite = database.prepare("SELECT id FROM groups WHERE invite_token = ?");

	const groupsOfAccount = database.prepare(
		"SELECT g.id FROM groups g JOIN members m ON m.group_id = g.id WHERE m.account_id = ? ORDER BY g.created_at DESC, g.rowid DESC",
	);

	const membersOfGroup = database.prepare("SELECT * FROM members WHERE group_id = ? ORDER BY sequence");
	const expensesOfGroup = database.prepare("SELECT * FROM expenses WHERE group_id = ? ORDER BY spent_on DESC, created_at DESC, rowid DESC");

	const partsOfGroup = database.prepare(
		"SELECT p.* FROM expense_parts p JOIN expenses e ON e.id = p.expense_id WHERE e.group_id = ? ORDER BY p.expense_id, p.position",
	);

	const paymentsOfGroup = database.prepare("SELECT * FROM payments WHERE group_id = ? ORDER BY paid_on DESC, created_at DESC, rowid DESC");

	const insertGroup = database.prepare(
		"INSERT INTO groups (id, name, currency, occasion, budget, invite_token, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
	);

	const updateGroup = database.prepare("UPDATE groups SET name = ?, occasion = ?, budget = ? WHERE id = ?");
	const groupsRepeating = database.prepare("SELECT DISTINCT group_id FROM expenses WHERE repeats IS NOT NULL ORDER BY group_id");
	const setInviteToken = database.prepare("UPDATE groups SET invite_token = ? WHERE id = ?");
	const deleteGroup = database.prepare("DELETE FROM groups WHERE id = ?");

	const insertMember = database.prepare(
		"INSERT INTO members (id, group_id, name, account_id, sequence) " +
			"VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(sequence), 0) + 1 FROM members WHERE group_id = ?))",
	);

	const renameMember = database.prepare("UPDATE members SET name = ? WHERE id = ?");
	const setMemberAccount = database.prepare("UPDATE members SET account_id = ? WHERE id = ?");
	const deleteMember = database.prepare("DELETE FROM members WHERE id = ?");

	const insertExpense = database.prepare(
		"INSERT INTO expenses (id, group_id, description, amount, original_currency, original_amount, paid_by, spent_on, split_kind, " +
			"category, note, repeats, repeats_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
	);

	const updateExpense = database.prepare(
		"UPDATE expenses SET description = ?, amount = ?, original_currency = ?, original_amount = ?, paid_by = ?, spent_on = ?, split_kind = ?, " +
			"category = ?, note = ?, repeats = ?, repeats_on = ? WHERE id = ?",
	);

	const deleteExpense = database.prepare("DELETE FROM expenses WHERE id = ?");
	const insertPart = database.prepare("INSERT INTO expense_parts (expense_id, group_id, position, member_id, value) VALUES (?, ?, ?, ?, ?)");
	const deleteParts = database.prepare("DELETE FROM expense_parts WHERE expense_id = ?");

	const itemsOfGroup = database.prepare("SELECT * FROM expense_items WHERE group_id = ? ORDER BY expense_id, position");

	const itemMembersOfGroup = database.prepare("SELECT * FROM expense_item_members WHERE group_id = ? ORDER BY expense_id, position, rowid");

	const insertItem = database.prepare("INSERT INTO expense_items (expense_id, group_id, position, name, amount) VALUES (?, ?, ?, ?, ?)");

	const insertItemMember = database.prepare("INSERT INTO expense_item_members (expense_id, group_id, position, member_id) VALUES (?, ?, ?, ?)");

	// Deleting a line deletes who had it.
	const deleteItems = database.prepare("DELETE FROM expense_items WHERE expense_id = ?");

	const insertPayment = database.prepare(
		"INSERT INTO payments (id, group_id, from_member, to_member, amount, paid_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
	);

	const deletePayment = database.prepare("DELETE FROM payments WHERE id = ?");

	// Amounts come back as exact whole numbers, never as floating point.
	for (const statement of [groupById, expensesOfGroup, partsOfGroup, itemsOfGroup, paymentsOfGroup]) {
		statement.setReadBigInts(true);
	}

	/**
	 * Store the parts of an expense's split.
	 *
	 * @param groupId - The group the expense is in.
	 * @param expense - The expense.
	 */
	function insertParts(groupId: GroupId, expense: Expense): void {
		const { split } = expense.details;

		if (split.kind !== "items") {
			for (const [position, part] of partsOf(split).entries()) {
				insertPart.run(expense.id, groupId, position, part.member, part.value);
			}

			return;
		}

		for (const [position, item] of split.items.entries()) {
			insertItem.run(expense.id, groupId, position, item.name, item.amount);

			for (const member of item.members) {
				insertItemMember.run(expense.id, groupId, position, member);
			}
		}
	}

	/**
	 * The lines of every bill of a group, by expense.
	 *
	 * @param groupId - The group.
	 * @returns Each expense's lines, in order, each with who had it.
	 */
	function loadItems(groupId: GroupId): Map<string, Item[]> {
		const members = new Map<string, MemberId[]>();

		for (const row of itemMembersOfGroup.all(groupId)) {
			const line = `${text(row, "expense_id")}/${String(row["position"])}`;

			members.set(line, [...(members.get(line) ?? []), asIdentifier<MemberId>(text(row, "member_id"))]);
		}

		const items = new Map<string, Item[]>();

		for (const row of itemsOfGroup.all(groupId)) {
			const expenseId = text(row, "expense_id");

			items.set(expenseId, [
				...(items.get(expenseId) ?? []),
				{
					name: opaqueText<Description>(text(row, "name")),
					amount: integer(row, "amount"),
					members: members.get(`${expenseId}/${String(row["position"])}`) ?? [],
				},
			]);
		}

		return items;
	}

	/**
	 * The expenses of a group, each put back together with its split.
	 *
	 * @param groupId - The group.
	 * @returns The expenses, newest first.
	 */
	function loadExpenses(groupId: GroupId): Expense[] {
		const parts = new Map<string, Part[]>();

		for (const row of partsOfGroup.all(groupId)) {
			const expenseId = text(row, "expense_id");

			parts.set(expenseId, [
				...(parts.get(expenseId) ?? []),
				{ member: asIdentifier<MemberId>(text(row, "member_id")), value: integer(row, "value") },
			]);
		}

		const items = loadItems(groupId);

		/**
		 * Put an expense's split back together from what is stored for it.
		 *
		 * @param id - The expense.
		 * @param kind - How it is divided.
		 * @returns The split.
		 */
		function splitOf(id: string, kind: SplitKind): Split {
			return kind === "items" ? { kind, items: items.get(id) ?? [] } : splitFrom(kind, parts.get(id) ?? []);
		}

		return expensesOfGroup.all(groupId).map(function toExpense(row) {
			const id = text(row, "id");

			return {
				id: asIdentifier<ExpenseId>(id),
				details: opaqueRecord<ExpenseDetails>({
					description: opaqueText<Description>(text(row, "description")),
					amount: opaqueInteger<Amount>(integer(row, "amount")),
					original: originalOf(row),
					paidBy: asIdentifier<MemberId>(text(row, "paid_by")),
					day: opaqueText<CalendarDay>(text(row, "spent_on")),
					split: splitOf(id, wordOf(row, "split_kind", splitKinds)),
					category: wordOf(row, "category", categories),
					note: noteOf(row),
					repeats: repeatOf(row),
				}),
				createdAt: instant(row, "created_at"),
			};
		});
	}

	return {
		load(groupId) {
			const row = groupById.get(groupId);

			if (!row) {
				return absent;
			}

			return found({
				group: {
					id: groupId,
					name: opaqueText<GroupName>(text(row, "name")),
					currency: currencyOf(text(row, "currency")),
					occasion: wordOf<Occasion>(row, "occasion", occasions),
					budget: budgetOf(row),
					inviteToken: opaqueText<InviteToken>(text(row, "invite_token")),
					createdAt: instant(row, "created_at"),
				},
				members: membersOfGroup.all(groupId).map(toMember),
				expenses: loadExpenses(groupId),
				payments: paymentsOfGroup.all(groupId).map(toPayment),
			});
		},

		groupsOf(accountId) {
			return groupsOfAccount.all(accountId).map(function idOf(row) {
				return asIdentifier<GroupId>(text(row, "id"));
			});
		},

		findGroupByInvite(token): Lookup<GroupId> {
			const row = groupByInvite.get(token);

			return row ? found(asIdentifier<GroupId>(text(row, "id"))) : absent;
		},

		insertGroup(group) {
			insertGroup.run(
				group.id,
				group.name,
				group.currency,
				group.occasion,
				group.budget.found ? group.budget.value : null,
				group.inviteToken,
				group.createdAt.toISOString(),
			);
		},

		groupsRepeating() {
			return groupsRepeating.all().map(function idOf(row) {
				return asIdentifier<GroupId>(text(row, "group_id"));
			});
		},

		updateGroup(groupId, settings) {
			updateGroup.run(settings.name, settings.occasion, settings.budget.found ? settings.budget.value : null, groupId);
		},

		setInviteToken(groupId, token) {
			setInviteToken.run(token, groupId);
		},

		deleteGroup(groupId) {
			deleteGroup.run(groupId);
		},

		insertMember(groupId, member) {
			insertMember.run(member.id, groupId, member.name, member.account.found ? member.account.value : null, groupId);
		},

		renameMember(memberId, name) {
			renameMember.run(name, memberId);
		},

		linkMember(memberId, accountId) {
			setMemberAccount.run(accountId, memberId);
		},

		unlinkMember(memberId) {
			setMemberAccount.run(null, memberId);
		},

		deleteMember(memberId) {
			deleteMember.run(memberId);
		},

		insertExpense(groupId, expense) {
			const { details } = expense;

			insertExpense.run(
				expense.id,
				groupId,
				details.description,
				details.amount,
				...originalColumns(details),
				details.paidBy,
				details.day,
				details.split.kind,
				...extraColumns(details),
				expense.createdAt.toISOString(),
			);

			insertParts(groupId, expense);
		},

		replaceExpense(groupId, expense) {
			const { details } = expense;

			updateExpense.run(
				details.description,
				details.amount,
				...originalColumns(details),
				details.paidBy,
				details.day,
				details.split.kind,
				...extraColumns(details),
				expense.id,
			);

			deleteParts.run(expense.id);
			deleteItems.run(expense.id);
			insertParts(groupId, expense);
		},

		deleteExpense(expenseId) {
			deleteExpense.run(expenseId);
		},

		insertPayment(groupId, payment) {
			const { details } = payment;

			insertPayment.run(payment.id, groupId, details.from, details.to, details.amount, details.day, payment.createdAt.toISOString());
		},

		deletePayment(paymentId) {
			deletePayment.run(paymentId);
		},
	};
}

/**
 * Remember in SQLite which attempts to create something already went through.
 *
 * @param database - Open connection.
 * @param clock - Tells the current time.
 * @returns The store.
 */
export function createSqliteOperations(database: DatabaseSync, clock: Clock): OperationStore {
	const find = database.prepare("SELECT group_id FROM operations WHERE account_id = ? AND id = ?");
	const record = database.prepare("INSERT INTO operations (account_id, id, group_id, created_at) VALUES (?, ?, ?, ?)");
	const forget = database.prepare("DELETE FROM operations WHERE account_id = ?");

	return {
		find(accountId, operationId) {
			const row = find.get(accountId, operationId);

			return row ? found(asIdentifier<GroupId>(text(row, "group_id"))) : absent;
		},

		record(accountId, operationId, groupId) {
			record.run(accountId, operationId, groupId, clock().toISOString());
		},

		forget(accountId) {
			forget.run(accountId);
		},
	};
}
