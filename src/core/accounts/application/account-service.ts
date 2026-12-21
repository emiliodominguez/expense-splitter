import type { Clock, UnitOfWork } from "#core/shared/application/ports";
import type { AccountId, IdentifierSource, SessionId } from "#core/shared/domain/identifiers";
import { absent, found, type Lookup } from "#core/shared/domain/lookup";
import { fail, type Result, succeed } from "#core/shared/domain/result";

import type { Account, AccountLocale, ProfileChange } from "../domain/account";
import type { Avatar, AvatarKey } from "../domain/avatar";
import type { DisplayName } from "../domain/display-name";
import type { EmailAddress } from "../domain/email-address";
import type { NewPassword, PasswordAttempt, PasswordHash } from "../domain/password";
import type { PaymentAlias } from "../domain/payment-alias";
import { isResetLive, mayMailAgain, resetRequestedAt, type ResetToken } from "../domain/reset";
import { checkSession, sessionExpiry, type SessionToken } from "../domain/session";
import type {
	AccountStore,
	AvatarKeys,
	AvatarStore,
	PasswordHasher,
	ResetCourier,
	ResetStore,
	ResetTokens,
	SessionStore,
	SessionTokens,
} from "./ports";

/**
 * What the account service is assembled from.
 */
export interface AccountServiceParts {
	readonly accounts: AccountStore;
	readonly sessions: SessionStore;
	readonly resets: ResetStore;
	readonly avatars: AvatarStore;
	readonly avatarKeys: AvatarKeys;
	readonly hasher: PasswordHasher;
	readonly tokens: SessionTokens;
	readonly resetTokens: ResetTokens;
	/**
	 * How reset links reach their mailbox, when the server can send mail. Without it nobody can ask for one.
	 */
	readonly courier: Lookup<ResetCourier>;
	readonly ids: IdentifierSource;
	readonly clock: Clock;
	readonly unitOfWork: UnitOfWork;
	/**
	 * A hash no password matches. Signing in to an address with no account checks the attempt against it, so the answer
	 * takes as long as for a real account and does not reveal which addresses have one.
	 */
	readonly decoyHash: PasswordHash;
	/**
	 * Told an account is being deleted, in the same step that deletes it: whatever else the app keeps for the account
	 * goes or stays with it, never half.
	 */
	readonly onAccountDeleted: (accountId: AccountId) => void;
}

/**
 * What someone gives to open an account.
 */
export interface SignUp {
	readonly email: EmailAddress;
	readonly name: DisplayName;
	readonly password: NewPassword;
	readonly locale: AccountLocale;
}

/**
 * A device that has just signed in: whose account it is, and the token it must present from now on. The token exists
 * only here; it cannot be read back later.
 */
export interface SignedIn {
	readonly account: Account;
	readonly token: SessionToken;
}

/**
 * A request that presented a live session.
 */
export interface Authenticated {
	readonly account: Account;
	readonly sessionId: SessionId;
}

/**
 * Accounts and their sessions: opening an account, signing in and out, and what a person changes about themselves.
 */
export interface AccountService {
	signUp(input: SignUp): Promise<Result<SignedIn, { readonly kind: "email-taken" }>>;
	signIn(email: EmailAddress, attempt: PasswordAttempt): Promise<Result<SignedIn, { readonly kind: "invalid-credentials" }>>;
	authenticate(token: SessionToken): Result<Authenticated, { readonly kind: "not-signed-in" }>;
	signOut(sessionId: SessionId): void;
	/**
	 * Whether a session is still one its device is signed in with: it was not ended and has not run out.
	 */
	isSessionLive(sessionId: SessionId): boolean;
	/**
	 * Forget the sessions that have ended and the reset links that stopped working, so what nobody presents again does
	 * not pile up.
	 */
	purgeExpired(): void;
	/**
	 * Mail a link to choose a new password to an address, if it has an account. The answer never says whether it does.
	 */
	requestPasswordReset(email: EmailAddress): Result<void, { readonly kind: "reset-unavailable" }>;
	/**
	 * Choose a new password with a mailed link. The link works once; every device signed in with the old password is
	 * signed out, and the one that followed the link is signed in.
	 */
	resetPassword(token: ResetToken, next: NewPassword): Promise<Result<SignedIn, { readonly kind: "invalid-reset" }>>;
	updateProfile(accountId: AccountId, change: ProfileChange): Result<Account, { readonly kind: "not-signed-in" }>;
	/**
	 * Where an account wants to be paid, for the people who share a group with it.
	 */
	paymentAliasOf(accountId: AccountId): Lookup<PaymentAlias>;
	/**
	 * The language an account reads, for what is written to it while it is not looking.
	 */
	localeOf(accountId: AccountId): Lookup<AccountLocale>;
	/**
	 * Wear a picture, in place of the one worn before.
	 */
	setAvatar(accountId: AccountId, avatar: Avatar): Result<Account, { readonly kind: "not-signed-in" }>;
	/**
	 * Go back to wearing no picture.
	 */
	removeAvatar(accountId: AccountId): Result<Account, { readonly kind: "not-signed-in" }>;
	/**
	 * The key of the picture an account wears, for the people who share a group with it.
	 */
	avatarKeyOf(accountId: AccountId): Lookup<AvatarKey>;
	/**
	 * The picture a key names.
	 */
	avatar(key: AvatarKey): Lookup<Avatar>;
	changePassword(
		who: Authenticated,
		current: PasswordAttempt,
		next: NewPassword,
	): Promise<Result<void, { readonly kind: "wrong-password" } | { readonly kind: "not-signed-in" }>>;
	deleteAccount(
		accountId: AccountId,
		attempt: PasswordAttempt,
	): Promise<Result<void, { readonly kind: "wrong-password" } | { readonly kind: "not-signed-in" }>>;
}

/**
 * Build the account service.
 *
 * @param parts - Its stores, hasher, token mint, identifier source, clock and unit of work.
 * @returns The service.
 */
export function createAccountService(parts: AccountServiceParts): AccountService {
	const {
		accounts,
		sessions,
		resets,
		avatars,
		avatarKeys,
		hasher,
		tokens,
		resetTokens,
		courier,
		ids,
		clock,
		unitOfWork,
		decoyHash,
		onAccountDeleted,
	} = parts;

	/**
	 * Start a session for an account and hand out its token.
	 *
	 * @param account - Whose session it is.
	 * @returns The account with the new token.
	 */
	function openSession(account: Account): SignedIn {
		const token = tokens.mint();

		sessions.insert({ id: ids.next<SessionId>(), accountId: account.id, expiresAt: sessionExpiry(clock()) }, tokens.hash(token));

		return { account, token };
	}

	/**
	 * Change something about an account and read the account back, as one step.
	 *
	 * @param accountId - Whose account it is.
	 * @param apply - Makes the change.
	 * @returns The account after the change, or that it is gone.
	 */
	function changed(accountId: AccountId, apply: () => void): Result<Account, { readonly kind: "not-signed-in" }> {
		return unitOfWork.run(function change() {
			const before = accounts.findById(accountId);

			if (!before.found) {
				return fail({ kind: "not-signed-in" });
			}

			apply();

			const after = accounts.findById(accountId);

			return after.found ? succeed(after.value.account) : fail({ kind: "not-signed-in" });
		});
	}

	return {
		async signUp(input) {
			const passwordHash = await hasher.hash(input.password);

			const account: Account = {
				id: ids.next<AccountId>(),
				email: input.email,
				name: input.name,
				locale: input.locale,
				paymentAlias: absent,
				avatar: absent,
				createdAt: clock(),
			};

			// The account and its first session are kept together: an account nobody is signed in to is never left behind.
			return unitOfWork.run(function keep() {
				const inserted = accounts.insert({ account, passwordHash });

				return inserted.ok ? succeed(openSession(account)) : inserted;
			});
		},

		async signIn(email, attempt) {
			const stored = accounts.findByEmail(email);
			const matches = await hasher.verify(attempt, stored.found ? stored.value.passwordHash : decoyHash);

			return stored.found && matches ? succeed(openSession(stored.value.account)) : fail({ kind: "invalid-credentials" });
		},

		authenticate(token) {
			const session = sessions.findByTokenHash(tokens.hash(token));

			if (!session.found) {
				return fail({ kind: "not-signed-in" });
			}

			const check = checkSession(session.value, clock());

			if (check.kind === "expired") {
				sessions.delete(session.value.id);

				return fail({ kind: "not-signed-in" });
			}

			const stored = accounts.findById(session.value.accountId);

			if (!stored.found) {
				return fail({ kind: "not-signed-in" });
			}

			if (check.kind === "extend") {
				sessions.extend(session.value.id, check.expiresAt);
			}

			return succeed({ account: stored.value.account, sessionId: session.value.id });
		},

		signOut(sessionId) {
			sessions.delete(sessionId);
		},

		isSessionLive(sessionId) {
			const session = sessions.findById(sessionId);

			return session.found && checkSession(session.value, clock()).kind !== "expired";
		},

		purgeExpired() {
			const now = clock();

			sessions.deleteExpired(now);
			resets.deleteExpired(now);
		},

		requestPasswordReset(email) {
			if (!courier.found) {
				return fail({ kind: "reset-unavailable" });
			}

			const stored = accounts.findByEmail(email);

			if (!stored.found) {
				return succeed(undefined);
			}

			const { account } = stored.value;
			const now = clock();
			const last = resets.findByAccount(account.id);

			if (last.found && !mayMailAgain(last.value, now)) {
				return succeed(undefined);
			}

			const token = resetTokens.mint();

			resets.replace(resetRequestedAt(account.id, now), resetTokens.hash(token));
			courier.value.deliver(account, token);

			return succeed(undefined);
		},

		async resetPassword(token, next) {
			const tokenHash = resetTokens.hash(token);
			const standing = resets.findByTokenHash(tokenHash);

			// A guess costs the server next to nothing: only a real link gets the slow hash.
			if (!standing.found || !isResetLive(standing.value, clock())) {
				return fail({ kind: "invalid-reset" });
			}

			// The slow hash runs before the link is used up, so a link is never spent on a password that was not kept.
			const passwordHash = await hasher.hash(next);

			return unitOfWork.run(function replace() {
				const reset = resets.take(tokenHash);

				if (!reset.found || !isResetLive(reset.value, clock())) {
					return fail({ kind: "invalid-reset" });
				}

				const stored = accounts.findById(reset.value.accountId);

				if (!stored.found) {
					return fail({ kind: "invalid-reset" });
				}

				accounts.updatePasswordHash(stored.value.account.id, passwordHash);
				sessions.deleteAll(stored.value.account.id);

				return succeed(openSession(stored.value.account));
			});
		},

		updateProfile(accountId, change) {
			return changed(accountId, function apply() {
				accounts.updateProfile(accountId, change);
			});
		},

		setAvatar(accountId, avatar) {
			return changed(accountId, function wear() {
				avatars.replace(accountId, avatarKeys.mint(), avatar);
			});
		},

		removeAvatar(accountId) {
			return changed(accountId, function bare() {
				avatars.delete(accountId);
			});
		},

		avatarKeyOf(accountId) {
			const stored = accounts.findById(accountId);

			return stored.found ? stored.value.account.avatar : absent;
		},

		avatar(key) {
			return avatars.findByKey(key);
		},

		paymentAliasOf(accountId) {
			const stored = accounts.findById(accountId);

			return stored.found ? stored.value.account.paymentAlias : absent;
		},

		localeOf(accountId) {
			const stored = accounts.findById(accountId);

			return stored.found ? found(stored.value.account.locale) : absent;
		},

		async changePassword(who, current, next) {
			const stored = accounts.findById(who.account.id);

			if (!stored.found) {
				return fail({ kind: "not-signed-in" });
			}

			if (!(await hasher.verify(current, stored.value.passwordHash))) {
				return fail({ kind: "wrong-password" });
			}

			const passwordHash = await hasher.hash(next);

			// Whoever else held the old password is signed out in the same step the password changes.
			unitOfWork.run(function replace() {
				accounts.updatePasswordHash(who.account.id, passwordHash);
				sessions.deleteOthers(who.account.id, who.sessionId);
				// A link mailed before the change would undo it.
				resets.delete(who.account.id);
			});

			return succeed(undefined);
		},

		async deleteAccount(accountId, attempt) {
			const stored = accounts.findById(accountId);

			if (!stored.found) {
				return fail({ kind: "not-signed-in" });
			}

			if (!(await hasher.verify(attempt, stored.value.passwordHash))) {
				return fail({ kind: "wrong-password" });
			}

			unitOfWork.run(function remove() {
				onAccountDeleted(accountId);
				accounts.delete(accountId);
			});

			return succeed(undefined);
		},
	};
}
