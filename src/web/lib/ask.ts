import type { GroupDto, TransferDto } from "#contracts/groups";
import type { Translator } from "#locales/translator";
import type { Locale } from "#locales/types";

import { memberName } from "./members";
import { formatMoney } from "./money";

/**
 * The message a person sends to ask for what they are owed: who owes what and for which group, where to pay when the
 * person said where, and the way back to the group.
 *
 * @param t - Words in the sender's language.
 * @param locale - The sender's language.
 * @param group - The group.
 * @param transfer - What is owed, to the sender.
 * @param link - The group's address.
 * @returns The message, one thing per line.
 */
export function askText(t: Translator, locale: Locale, group: GroupDto, transfer: TransferDto, link: string): string {
	const alias = group.members.find(function isReceiver(member) {
		return member.id === transfer.to;
	})?.paymentAlias;

	return [
		t("ask.message", {
			name: memberName(group, transfer.from),
			amount: formatMoney(transfer.amount, group.currency, locale),
			group: group.name,
		}),
		...(alias ? [t("ask.alias", { alias })] : []),
		link,
	].join("\n");
}

/**
 * How handing a text over ended: the device's own sharing took it, it was copied for the person to paste, or neither.
 */
export type Handed = "shared" | "copied" | "neither";

/**
 * Copy a text for the person to paste.
 *
 * @param text - The text.
 * @returns Whether it was copied.
 */
export async function copy(text: string): Promise<Exclude<Handed, "shared">> {
	try {
		await navigator.clipboard.writeText(text);

		return "copied";
	} catch {
		return "neither";
	}
}

/**
 * Hand a text to the person to send: through the device's own sharing where there is one, by copying it otherwise.
 *
 * @param text - The text.
 * @returns How it ended.
 */
export async function hand(text: string): Promise<Handed> {
	if (typeof navigator.share !== "function") {
		return copy(text);
	}

	try {
		await navigator.share({ text });

		return "shared";
	} catch {
		// The person closed the sharing sheet: nothing to say.
		return "neither";
	}
}
