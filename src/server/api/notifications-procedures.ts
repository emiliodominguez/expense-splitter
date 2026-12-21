import { type NotificationService, type PushEndpoint, toDeviceSubscription } from "#core/notifications/index";
import { opaqueText } from "#core/shared/domain/opaque";
import { fail } from "#core/shared/domain/result";

import { accountProcedure, answer, type Runners } from "./procedure";

type NotificationsRunners = Pick<Runners, Extract<keyof Runners, `notifications/${string}`>>;

// Base64url as browsers write keys: no padding.
const base64url = /^[\w-]*$/u;

/**
 * Read a key a browser wrote in base64url.
 *
 * @param text - The key as sent.
 * @returns Its bytes; none when the text is not base64url, which no key's size matches.
 */
function bytesOf(text: string): Uint8Array {
	return base64url.test(text) ? Buffer.from(text, "base64url") : new Uint8Array();
}

/**
 * The notification procedures: each reads its request into domain values and calls the service as the signed-in account.
 *
 * @param notifications - The notification service.
 * @returns The runners.
 */
export function createNotificationsRunners(notifications: NotificationService): NotificationsRunners {
	return {
		"notifications/key": accountProcedure("notifications/key", function key() {
			return answer({ publicKey: notifications.publicKey });
		}),

		"notifications/subscribe": accountProcedure("notifications/subscribe", function subscribe(input, caller) {
			const subscription = toDeviceSubscription({
				endpoint: input.endpoint,
				publicKey: bytesOf(input.keys.p256dh),
				secret: bytesOf(input.keys.auth),
			});

			if (!subscription.ok) {
				return fail({ code: "errors.invalid-subscription", params: {} });
			}

			notifications.subscribe(caller.account.id, caller.sessionId, subscription.value);

			return answer({});
		}),

		"notifications/unsubscribe": accountProcedure("notifications/unsubscribe", function unsubscribe(input, caller) {
			// Any text is an address: one no device of the account subscribed with simply matches none.
			notifications.unsubscribe(caller.account.id, opaqueText<PushEndpoint>(input.endpoint));

			return answer({});
		}),
	};
}
