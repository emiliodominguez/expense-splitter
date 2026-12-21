import { resetPath } from "#contracts/paths";
import { type ResetCourier, resetLifetimeMs } from "#core/accounts/index";
import { createTranslator } from "#locales/translator";
import type { Log } from "#platform/log";
import type { MailSender } from "#platform/mail/smtp";

const paragraphBreak = "\n\n";

/**
 * Build the courier that mails reset links: the message is written in the account's own language and leads to the app's
 * reset screen. The secret travels after the `#`, which a browser keeps to itself, so it never reaches a server's log.
 * A mail that does not go out is logged, without the address, and nothing else happens: the person can ask again.
 *
 * @param parts - What the courier is assembled from.
 * @param parts.sender - Sends the mail.
 * @param parts.origin - The address the app is opened from.
 * @param parts.log - Where the outcome is reported.
 * @returns The courier.
 */
export function createResetCourier({
	sender,
	origin,
	log,
}: {
	readonly sender: MailSender;
	readonly origin: string;
	readonly log: Log;
}): ResetCourier {
	return {
		deliver(account, token) {
			const t = createTranslator(account.locale);

			const text = [
				t("mail.reset.greeting", { name: account.name }),
				t("mail.reset.body"),
				`${origin}${resetPath}#${token}`,
				t("mail.reset.expires", { minutes: resetLifetimeMs / 60_000 }),
				t("mail.reset.ignore"),
			].join(paragraphBreak);

			void sender.send({ to: account.email, fromName: t("app.name"), subject: t("mail.reset.subject"), text }).then(function report(sent) {
				if (sent.ok) {
					log.info("mail.sent", { purpose: "password-reset" });
				} else {
					log.error("mail.failed", { purpose: "password-reset", reason: sent.error.kind });
				}
			});
		},
	};
}
