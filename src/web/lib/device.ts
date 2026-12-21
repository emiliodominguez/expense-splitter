import { type AccountDto, accountSchema } from "#contracts/accounts";

import { discard, discardUnless, isOutboxName, keep, kept, keptNames } from "./store";

/**
 * The account this device last signed in as, to open the app without signal.
 *
 * @returns The account, or undefined when the device knows nobody.
 */
export async function recallAccount(): Promise<AccountDto | undefined> {
	const account = accountSchema.safeParse(await kept(keptNames.account));

	return account.success ? account.data : undefined;
}

/**
 * Remember who signed in on this device.
 *
 * @param account - The account signed in.
 */
export async function rememberAccount(account: AccountDto): Promise<void> {
	await keep(keptNames.account, account);
}

/**
 * Forget who was signed in and everything kept to show, when a session ends. What people wrote and is still waiting to
 * be sent stays: it is theirs, and it goes out when they sign in again.
 */
export async function forgetViews(): Promise<void> {
	await discardUnless(isOutboxName);
}

/**
 * Forget everything a person left on this device, when their account is deleted: nothing of theirs can be sent any more.
 *
 * @param accountId - The account deleted.
 */
export async function forgetAccount(accountId: string): Promise<void> {
	await forgetViews();
	await discard(keptNames.outbox(accountId));
}
