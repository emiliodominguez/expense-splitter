import type { DatabaseSync } from "node:sqlite";

import type { Clock } from "#core/shared/application/ports";
import { createPushSender, generateServerKeys, type PushOutcome, type ServerKeys } from "#platform/push/web-push";
import { text } from "#platform/sqlite/rows";

import type { Delivery, DeviceSender } from "../application/ports";

// How long a push service may take to answer before a message is given up.
const timeoutMs = 10_000;

/**
 * The server's own pair of keys: the one it was given the first time, made now if this is the first time.
 *
 * @param database - Open connection.
 * @returns The keys.
 */
export function serverKeysIn(database: DatabaseSync): ServerKeys {
	const made = generateServerKeys();

	// Two servers starting on one database at once still end up with one pair: the first row stays.
	database
		.prepare("INSERT INTO push_keys (id, private_key, public_key) VALUES (1, ?, ?) ON CONFLICT (id) DO NOTHING")
		.run(made.privateKey, made.publicKey);

	const row = database.prepare("SELECT private_key, public_key FROM push_keys WHERE id = 1").get();

	if (!row) {
		throw new Error("The server's keys are gone right after they were kept.");
	}

	return { privateKey: text(row, "private_key"), publicKey: text(row, "public_key") };
}

/**
 * What a push service's answer means for the device it was about.
 *
 * @param outcome - What became of the message.
 * @returns What became of the notice.
 */
function deliveryOf(outcome: PushOutcome): Delivery {
	switch (outcome.kind) {
		case "sent": {
			return { kind: "sent" };
		}

		case "gone": {
			return { kind: "gone" };
		}

		case "refused":
		case "unreachable": {
			return { kind: "failed" };
		}

		default: {
			return outcome satisfies never;
		}
	}
}

/**
 * Build the sender that reaches devices through their browsers' push services.
 *
 * @param parts - What the sender is assembled from.
 * @param parts.keys - The server's keys.
 * @param parts.subject - An address where whoever runs the server can be reached.
 * @param parts.clock - Tells when a message is sent.
 * @param parts.post - Makes the request. The network's own by default; tests pass their own.
 * @returns The sender.
 */
export function createWebPushSender({
	keys,
	subject,
	clock,
	post,
}: {
	readonly keys: ServerKeys;
	readonly subject: string;
	readonly clock: Clock;
	readonly post?: typeof fetch;
}): DeviceSender {
	const sender = createPushSender({ keys, subject, timeoutMs }, clock, post);

	return {
		publicKey: keys.publicKey,

		async send(subscription, payload) {
			return deliveryOf(
				await sender.send(
					{ endpoint: new URL(subscription.endpoint), publicKey: subscription.publicKey, secret: subscription.secret },
					payload,
				),
			);
		},
	};
}
