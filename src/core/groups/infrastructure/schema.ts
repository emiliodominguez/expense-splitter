import type { Migration } from "#platform/sqlite/migrations";

/**
 * Tables of the groups context. Deleting a group deletes its members and records with it. A member a record names cannot
 * be deleted, so no record ever points at nobody, and a record can only name members of its own group: every reference
 * to a member carries the group along. An account is a member of a group at most once. Amounts are whole
 * minor units. `account_id` names an account without a foreign key: accounts belong to another context, which says when
 * one is deleted.
 */
export const groupsMigrations: readonly Migration[] = [
	{
		id: "0002-groups",
		sql: `
			CREATE TABLE groups (
				id TEXT PRIMARY KEY,
				name TEXT NOT NULL,
				currency TEXT NOT NULL,
				invite_token TEXT NOT NULL UNIQUE,
				created_at TEXT NOT NULL
			) STRICT;

			CREATE TABLE members (
				id TEXT PRIMARY KEY,
				group_id TEXT NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
				name TEXT NOT NULL,
				account_id TEXT,
				sequence INTEGER NOT NULL,
				UNIQUE (group_id, account_id),
				UNIQUE (group_id, sequence),
				UNIQUE (id, group_id)
			) STRICT;

			CREATE INDEX members_by_account ON members (account_id);

			CREATE TABLE expenses (
				id TEXT PRIMARY KEY,
				group_id TEXT NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
				description TEXT NOT NULL,
				amount INTEGER NOT NULL CHECK (amount > 0),
				paid_by TEXT NOT NULL,
				spent_on TEXT NOT NULL,
				split_kind TEXT NOT NULL CHECK (split_kind IN ('equal', 'exact', 'percent', 'shares', 'items')),
				created_at TEXT NOT NULL,
				UNIQUE (id, group_id),
				FOREIGN KEY (paid_by, group_id) REFERENCES members (id, group_id)
			) STRICT;

			CREATE INDEX expenses_by_group ON expenses (group_id, spent_on);

			CREATE TABLE expense_parts (
				expense_id TEXT NOT NULL,
				group_id TEXT NOT NULL,
				position INTEGER NOT NULL,
				member_id TEXT NOT NULL,
				value INTEGER NOT NULL CHECK (value > 0),
				PRIMARY KEY (expense_id, position),
				UNIQUE (expense_id, member_id),
				FOREIGN KEY (expense_id, group_id) REFERENCES expenses (id, group_id) ON DELETE CASCADE,
				FOREIGN KEY (member_id, group_id) REFERENCES members (id, group_id)
			) STRICT;

			CREATE TABLE payments (
				id TEXT PRIMARY KEY,
				group_id TEXT NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
				from_member TEXT NOT NULL,
				to_member TEXT NOT NULL,
				amount INTEGER NOT NULL CHECK (amount > 0),
				paid_on TEXT NOT NULL,
				created_at TEXT NOT NULL,
				CHECK (from_member <> to_member),
				FOREIGN KEY (from_member, group_id) REFERENCES members (id, group_id),
				FOREIGN KEY (to_member, group_id) REFERENCES members (id, group_id)
			) STRICT;

			CREATE INDEX payments_by_group ON payments (group_id, paid_on);

			CREATE TABLE operations (
				account_id TEXT NOT NULL,
				id TEXT NOT NULL,
				group_id TEXT NOT NULL,
				created_at TEXT NOT NULL,
				PRIMARY KEY (account_id, id)
			) STRICT;
		`,
	},
	{
		// What an expense was paid in, when not the group's currency: both the currency and the amount, or neither.
		id: "0004-expense-original",
		sql: `
			ALTER TABLE expenses ADD COLUMN original_currency TEXT;

			ALTER TABLE expenses ADD COLUMN original_amount INTEGER CHECK (
				(original_amount IS NULL) = (original_currency IS NULL) AND (original_amount IS NULL OR original_amount > 0)
			);
		`,
	},
	{
		// The lines of an expense divided as a bill, and who had each. A line names only members of its expense's group.
		id: "0005-expense-items",
		sql: `
			CREATE TABLE expense_items (
				expense_id TEXT NOT NULL,
				group_id TEXT NOT NULL,
				position INTEGER NOT NULL,
				name TEXT NOT NULL,
				amount INTEGER NOT NULL CHECK (amount > 0),
				PRIMARY KEY (expense_id, position),
				UNIQUE (expense_id, position, group_id),
				FOREIGN KEY (expense_id, group_id) REFERENCES expenses (id, group_id) ON DELETE CASCADE
			) STRICT;

			CREATE TABLE expense_item_members (
				expense_id TEXT NOT NULL,
				group_id TEXT NOT NULL,
				position INTEGER NOT NULL,
				member_id TEXT NOT NULL,
				PRIMARY KEY (expense_id, position, member_id),
				FOREIGN KEY (expense_id, position, group_id) REFERENCES expense_items (expense_id, position, group_id) ON DELETE CASCADE,
				FOREIGN KEY (member_id, group_id) REFERENCES members (id, group_id)
			) STRICT;
		`,
	},
	{
		// What a group is for and what it means to spend at most; what an expense was, a note about it, and how it comes
		// back: weekly, or monthly on a day of the month.
		id: "0006-occasions",
		sql: `
			ALTER TABLE groups ADD COLUMN occasion TEXT NOT NULL DEFAULT 'other' CHECK (
				occasion IN ('trip', 'home', 'couple', 'event', 'project', 'other')
			);

			ALTER TABLE groups ADD COLUMN budget INTEGER CHECK (budget IS NULL OR budget > 0);

			ALTER TABLE expenses ADD COLUMN category TEXT NOT NULL DEFAULT 'other' CHECK (
				category IN (
					'food', 'groceries', 'drinks', 'transport', 'lodging', 'rent', 'utilities', 'household',
					'fun', 'shopping', 'health', 'gifts', 'supplies', 'services', 'other'
				)
			);

			ALTER TABLE expenses ADD COLUMN note TEXT CHECK (note IS NULL OR note <> '');

			ALTER TABLE expenses ADD COLUMN repeats TEXT CHECK (repeats IS NULL OR repeats IN ('weekly', 'monthly'));

			ALTER TABLE expenses ADD COLUMN repeats_on INTEGER CHECK (
				(repeats_on IS NOT NULL) = (repeats IS 'monthly') AND (repeats_on IS NULL OR repeats_on BETWEEN 1 AND 31)
			);

			CREATE INDEX expenses_repeating ON expenses (group_id) WHERE repeats IS NOT NULL;
		`,
	},
];
