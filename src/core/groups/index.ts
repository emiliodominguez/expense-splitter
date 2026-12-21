import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { Clock, UnitOfWork } from "#core/shared/application/ports";
import type { GroupId, IdentifierSource } from "#core/shared/domain/identifiers";
import { opaqueText } from "#core/shared/domain/opaque";

import { createGroupService, type GroupService } from "./application/group-service";
import type { GroupActivity } from "./domain/activity";
import type { InviteToken } from "./domain/ledger";
import { createSqliteLedgers, createSqliteOperations } from "./infrastructure/sqlite-ledgers";

export type { GroupService, GroupView, Invitation, JoinAs, NewGroup } from "./application/group-service";
export type { GroupActivity, Telling } from "./domain/activity";
export type { Balance, Transfer } from "./domain/balances";
export {
	type ExpenseDraft,
	type ExpenseFailure,
	type Item,
	maxItems,
	type Original,
	type Share,
	sharesOf,
	type Split,
	type SplitKind,
	splitKinds,
	wholeBasisPoints,
} from "./domain/expense";
export type { Expense, Group, GroupSettings, InviteToken, Ledger, Member, Payment, PaymentDraft } from "./domain/ledger";
export { maxMembers } from "./domain/ledger";
export { type Amount, type CalendarDay, currencies, type CurrencyCode, maxAmount, toAmount, toCalendarDay } from "./domain/money";
export {
	type Description,
	descriptionMaxLength,
	type GroupName,
	groupNameMaxLength,
	type MemberName,
	memberNameMaxLength,
	type Note,
	noteMaxLength,
	toDescription,
	toGroupName,
	toMemberName,
	toNote,
} from "./domain/names";
export { categories, type Category, type Occasion, occasionCategories, occasions } from "./domain/occasion";
export { cadences, type Repeat } from "./domain/repeat";
export { groupsMigrations } from "./infrastructure/schema";

/**
 * What the groups context needs from the app that assembles it.
 */
export interface GroupsParts {
	readonly database: DatabaseSync;
	readonly ids: IdentifierSource;
	readonly clock: Clock;
	readonly unitOfWork: UnitOfWork;
	readonly onGroupChanged: (groupId: GroupId) => void;
	/**
	 * Told what a member wrote down that others would want to hear about, once it is written.
	 */
	readonly onActivity: (activity: GroupActivity) => void;
}

// 128 random bits: nobody finds a group's invitation by guessing.
const inviteTokenBytes = 16;

/**
 * Assemble the groups context on SQLite.
 *
 * @param parts - The database, identifier source, clock and unit of work.
 * @returns The group service.
 */
export function createGroups(parts: GroupsParts): GroupService {
	return createGroupService({
		ledgers: createSqliteLedgers(parts.database),
		operations: createSqliteOperations(parts.database, parts.clock),
		invites: {
			mint() {
				return opaqueText<InviteToken>(randomBytes(inviteTokenBytes).toString("base64url"));
			},
		},
		ids: parts.ids,
		clock: parts.clock,
		unitOfWork: parts.unitOfWork,
		onGroupChanged: parts.onGroupChanged,
		onActivity: parts.onActivity,
	});
}
