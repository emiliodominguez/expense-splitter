import type { DatabaseSync } from "node:sqlite";

import type { Clock, UnitOfWork } from "#core/shared/application/ports";
import type { SessionId } from "#core/shared/domain/identifiers";

import { createNotificationService, type NotificationService } from "./application/notification-service";
import { createWebPushSender, serverKeysIn } from "./infrastructure/push-sender";
import { createSqliteSubscriptions } from "./infrastructure/sqlite-subscriptions";

export type { NotificationService, Told } from "./application/notification-service";
export {
	devicePublicKeyBytes,
	deviceSecretBytes,
	type DeviceSubscription,
	endpointMaxLength,
	maxDevicesPerAccount,
	type Notice,
	type PushEndpoint,
	pushHosts,
	type SubscriptionDraft,
	toDeviceSubscription,
} from "./domain/subscription";
export { notificationsMigrations } from "./infrastructure/schema";

/**
 * What the notifications context needs from the app that assembles it.
 */
export interface NotificationsParts {
	readonly database: DatabaseSync;
	readonly clock: Clock;
	readonly unitOfWork: UnitOfWork;
	/**
	 * Says whether a session is still one its device is signed in with.
	 */
	readonly isSessionLive: (sessionId: SessionId) => boolean;
	/**
	 * An address where whoever runs the server can be reached, should a push service need to: the app's own.
	 */
	readonly subject: string;
	/**
	 * Makes the requests to push services. The network's own by default; tests pass their own.
	 */
	readonly post?: typeof fetch;
}

/**
 * Assemble the notifications context on SQLite and the browsers' push services. The server's pair of keys is read from
 * the database, and made the first time.
 *
 * @param parts - The database, clock, unit of work and the server's contact.
 * @returns The notification service.
 */
export function createNotifications(parts: NotificationsParts): NotificationService {
	return createNotificationService({
		subscriptions: createSqliteSubscriptions(parts.database),
		sender: createWebPushSender({
			keys: serverKeysIn(parts.database),
			subject: parts.subject,
			clock: parts.clock,
			...(parts.post ? { post: parts.post } : {}),
		}),
		isSessionLive: parts.isSessionLive,
		clock: parts.clock,
		unitOfWork: parts.unitOfWork,
	});
}
