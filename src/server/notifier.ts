import type { AccountLocale, AccountService } from "#core/accounts/index";
import { currencies, type GroupActivity } from "#core/groups/index";
import type { Notice, NotificationService } from "#core/notifications/index";
import type { AccountId } from "#core/shared/domain/identifiers";
import { formatAmount } from "#locales/money";
import { createTranslator } from "#locales/translator";
import type { Log } from "#platform/log";

/**
 * The path of a group's screen in the app.
 *
 * @param groupId - The group.
 * @returns The path.
 */
function groupPath(groupId: string): string {
	return `/groups/${encodeURIComponent(groupId)}`;
}

/**
 * What a device shows about something written down in a group, in its reader's language. A payment is told to the two it
 * is between, each in their own terms.
 *
 * @param activity - What was written down.
 * @param reader - The account being told.
 * @param locale - The language it reads.
 * @returns The notice.
 */
export function noticeOf(activity: GroupActivity, reader: AccountId, locale: AccountLocale): Notice {
	const t = createTranslator(locale);
	const { group } = activity;
	const place = { title: group.name, path: groupPath(group.id), tag: `group-${group.id}` };

	/**
	 * Write an amount of the group's money for the reader.
	 *
	 * @param amount - The amount, in minor units.
	 * @returns The text.
	 */
	function money(amount: bigint): string {
		return formatAmount(String(amount), group.currency, currencies[group.currency], locale);
	}

	switch (activity.kind) {
		case "expense-added": {
			return {
				...place,
				body: t("push.expense-added", {
					name: activity.by.name,
					description: activity.expense.description,
					amount: money(activity.expense.amount),
				}),
			};
		}

		case "payment-added": {
			const readerPaid = activity.payer.account.found && activity.payer.account.value === reader;

			return {
				...place,
				body: readerPaid
					? t("push.you-paid", { by: activity.by.name, name: activity.payee.name, amount: money(activity.payment.amount) })
					: t("push.paid-you", { name: activity.payer.name, amount: money(activity.payment.amount) }),
			};
		}

		default: {
			return activity satisfies never;
		}
	}
}

/**
 * Build what tells people about the things written down in their groups: each account that should hear is told on its
 * devices, in its own language, in the background. Nothing here ever fails the request that wrote the thing down; how
 * the telling went is logged, without saying who was told or what.
 *
 * @param parts - What the notifier is assembled from.
 * @param parts.accounts - Says which language an account reads.
 * @param parts.notifications - Reaches an account's devices.
 * @param parts.log - Where the outcome is reported.
 * @returns What to call with each activity.
 */
export function createNotifier({
	accounts,
	notifications,
	log,
}: {
	readonly accounts: AccountService;
	readonly notifications: NotificationService;
	readonly log: Log;
}): (activity: GroupActivity) => void {
	return function notify(activity) {
		const telling = activity.audience.map(async function tell(accountId) {
			const locale = accounts.localeOf(accountId);

			return locale.found ? notifications.tell(accountId, noticeOf(activity, accountId, locale.value)) : { sent: 0, gone: 0, failed: 0 };
		});

		void Promise.all(telling).then(
			function report(told) {
				const total = { sent: 0, gone: 0, failed: 0 };

				for (const one of told) {
					total.sent += one.sent;
					total.gone += one.gone;
					total.failed += one.failed;
				}

				if (total.sent + total.gone + total.failed > 0) {
					log.info("push.told", { activity: activity.kind, ...total });
				}
			},
			function reportFault(error: unknown) {
				log.error("push.failed", { activity: activity.kind, error: error instanceof Error ? error.name : "unknown" });
			},
		);
	};
}
