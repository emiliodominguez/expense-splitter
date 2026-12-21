import { accountsMigrations } from "#core/accounts/index";
import { groupsMigrations } from "#core/groups/index";
import { notificationsMigrations } from "#core/notifications/index";
import type { Migration } from "#platform/sqlite/migrations";

/**
 * The schema's whole history, in order. Each bounded context contributes the steps for its own tables; a released step is
 * never edited.
 */
export const migrations: readonly Migration[] = [...accountsMigrations, ...groupsMigrations, ...notificationsMigrations].toSorted(
	function byId(left, right) {
		return left.id < right.id ? -1 : 1;
	},
);
