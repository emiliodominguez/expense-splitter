import type { Clock } from "#core/shared/application/ports";
import type { IdentifierSource, SessionId } from "#core/shared/domain/identifiers";

import type { Account } from "../domain/account";
import { sessionExpiry, type SessionToken } from "../domain/session";
import type { SessionStore, SessionTokens } from "./ports";

/**
 * A device that has just signed in: whose account it is, and the token it must present from now on. The token exists
 * only here; it cannot be read back later.
 */
export interface SignedIn {
	readonly account: Account;
	readonly token: SessionToken;
}

/**
 * Build what starts a session for an account that has just proven who it is, by whichever means.
 *
 * @param parts - What a session is made with.
 * @param parts.sessions - Where sessions are kept.
 * @param parts.tokens - Mints the token the device holds.
 * @param parts.ids - Names the session.
 * @param parts.clock - Tells when it starts.
 * @returns What opens a session and hands out its token.
 */
export function createSessionOpener({
	sessions,
	tokens,
	ids,
	clock,
}: {
	readonly sessions: SessionStore;
	readonly tokens: SessionTokens;
	readonly ids: IdentifierSource;
	readonly clock: Clock;
}): (account: Account) => SignedIn {
	return function openSession(account) {
		const token = tokens.mint();

		sessions.insert({ id: ids.next<SessionId>(), accountId: account.id, expiresAt: sessionExpiry(clock()) }, tokens.hash(token));

		return { account, token };
	};
}
