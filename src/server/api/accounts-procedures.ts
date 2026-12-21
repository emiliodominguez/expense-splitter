import type { AccountDto } from "#contracts/accounts";
import type { Failure } from "#contracts/system";
import {
	type Account,
	type AccountService,
	type Avatar,
	avatarMaxBytes,
	type DisplayName,
	type EmailAddress,
	type NewPassword,
	type PasswordAttempt,
	type PaymentAlias,
	paymentAliasMaxLength,
	type ResetToken,
	type SignedIn,
	toAvatar,
	toDisplayName,
	toEmailAddress,
	toNewPassword,
	toPasswordAttempt,
	toPaymentAlias,
} from "#core/accounts/index";
import { absent, found, type Lookup } from "#core/shared/domain/lookup";
import { opaqueText } from "#core/shared/domain/opaque";
import { assertNever, fail, type Result, succeed } from "#core/shared/domain/result";

import { accountProcedure, type Answer, answer, publicProcedure, type Runners } from "./procedure";

type AccountsRunners = Pick<Runners, Extract<keyof Runners, `accounts/${string}`>>;

/**
 * An account as the interface shows it.
 *
 * @param account - The account.
 * @returns Its public form.
 */
export function toAccountDto(account: Account): AccountDto {
	return {
		id: account.id,
		email: account.email,
		name: account.name,
		locale: account.locale,
		paymentAlias: account.paymentAlias.found ? account.paymentAlias.value : null,
		avatar: account.avatar.found ? account.avatar.value : null,
	};
}

/**
 * The answer that signs a device in.
 *
 * @param signedIn - The account and its new session token.
 * @returns The answer, starting the session.
 */
function signedInAnswer(signedIn: SignedIn): Result<Answer<"accounts/sign-up" | "accounts/sign-in" | "accounts/reset-password">, never> {
	return succeed({ value: toAccountDto(signedIn.account), session: { kind: "start", token: signedIn.token } });
}

/**
 * Read an email address from a request.
 *
 * @param text - What was typed.
 * @returns The address, or the failure to answer with.
 */
function readEmail(text: string): Result<EmailAddress, Failure> {
	const email = toEmailAddress(text);

	return email.ok ? email : fail({ code: "errors.invalid-email", params: {} });
}

/**
 * Read a display name from a request.
 *
 * @param text - What was typed.
 * @returns The name, or the failure to answer with.
 */
function readName(text: string): Result<DisplayName, Failure> {
	const name = toDisplayName(text);

	return name.ok ? name : fail({ code: "errors.invalid-name", params: {} });
}

/**
 * Read where a person wants to be paid from a request.
 *
 * @param text - What was typed, or null when they do not say.
 * @returns The alias or that there is none, or the failure to answer with.
 */
function readPaymentAlias(text: string | null): Result<Lookup<PaymentAlias>, Failure> {
	if (text === null) {
		return succeed(absent);
	}

	const alias = toPaymentAlias(text);

	return alias.ok ? succeed(found(alias.value)) : fail({ code: "errors.invalid-payment-alias", params: { maximum: paymentAliasMaxLength } });
}

// Base64 as it is written in full: groups of four characters, the last one padded.
const base64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u;

/**
 * Read a picture from a request.
 *
 * @param image - The picture's bytes in base64.
 * @returns The picture, or the failure to answer with, naming how heavy one may be.
 */
function readAvatar(image: string): Result<Avatar, Failure> {
	const avatar = base64.test(image) ? toAvatar(Buffer.from(image, "base64")) : fail({ kind: "invalid-avatar" } as const);

	return avatar.ok ? avatar : fail({ code: "errors.invalid-avatar", params: { kilobytes: avatarMaxBytes / 1024 } });
}

/**
 * Read a new password from a request.
 *
 * @param text - What was typed.
 * @returns The password, or the failure to answer with, naming the limit it broke.
 */
function readNewPassword(text: string): Result<NewPassword, Failure> {
	const password = toNewPassword(text);

	if (password.ok) {
		return password;
	}

	switch (password.error.kind) {
		case "password-too-short": {
			return fail({ code: "errors.password-too-short", params: { minimum: password.error.minimum } });
		}

		case "password-too-long": {
			return fail({ code: "errors.password-too-long", params: { maximum: password.error.maximum } });
		}

		default: {
			return assertNever(password.error);
		}
	}
}

/**
 * Read a password someone claims to hold. Text too long to be any password is simply a wrong one.
 *
 * @param text - What was typed.
 * @param wrong - The failure a wrong password gets where this one is asked for.
 * @returns The attempt, or that failure.
 */
function readAttempt(text: string, wrong: Failure): Result<PasswordAttempt, Failure> {
	const attempt = toPasswordAttempt(text);

	return attempt.ok ? attempt : fail(wrong);
}

const invalidCredentials: Failure = { code: "errors.invalid-credentials", params: {} };
const wrongPassword: Failure = { code: "errors.wrong-password", params: {} };
const notSignedIn: Failure = { code: "errors.not-signed-in", params: {} };

/**
 * The failure to answer with when checking a password before a change did not let it through.
 *
 * @param kind - Why it did not.
 * @returns The failure.
 */
function passwordCheckFailure(kind: "wrong-password" | "not-signed-in"): Failure {
	switch (kind) {
		case "wrong-password": {
			return wrongPassword;
		}

		case "not-signed-in": {
			return notSignedIn;
		}

		default: {
			return assertNever(kind);
		}
	}
}

/**
 * The account procedures: each reads its request into domain values, calls the service and maps every outcome to an
 * answer of the contract.
 *
 * @param accounts - The account service.
 * @returns The runners.
 */
export function createAccountsRunners(accounts: AccountService): AccountsRunners {
	return {
		"accounts/session": publicProcedure("accounts/session", function session(_input, caller) {
			return answer(caller.found ? { kind: "signed-in", account: toAccountDto(caller.value.account) } : { kind: "signed-out" });
		}),

		"accounts/sign-up": publicProcedure("accounts/sign-up", async function signUp(input) {
			const email = readEmail(input.email);

			if (!email.ok) {
				return email;
			}

			const name = readName(input.name);

			if (!name.ok) {
				return name;
			}

			const password = readNewPassword(input.password);

			if (!password.ok) {
				return password;
			}

			const signedUp = await accounts.signUp({ email: email.value, name: name.value, password: password.value, locale: input.locale });

			return signedUp.ok ? signedInAnswer(signedUp.value) : fail({ code: "errors.email-taken", params: {} });
		}),

		"accounts/sign-in": publicProcedure("accounts/sign-in", async function signIn(input) {
			// An address that cannot be one has no account: the same answer as a wrong password, so nothing is revealed.
			const email = toEmailAddress(input.email);
			const attempt = readAttempt(input.password, invalidCredentials);

			if (!email.ok || !attempt.ok) {
				return fail(invalidCredentials);
			}

			const signedIn = await accounts.signIn(email.value, attempt.value);

			return signedIn.ok ? signedInAnswer(signedIn.value) : fail(invalidCredentials);
		}),

		"accounts/sign-out": accountProcedure("accounts/sign-out", function signOut(_input, caller) {
			accounts.signOut(caller.sessionId);

			return succeed({ value: {}, session: { kind: "end" } });
		}),

		"accounts/update-profile": accountProcedure("accounts/update-profile", function updateProfile(input, caller) {
			const name = readName(input.name);

			if (!name.ok) {
				return name;
			}

			const paymentAlias = readPaymentAlias(input.paymentAlias);

			if (!paymentAlias.ok) {
				return paymentAlias;
			}

			const updated = accounts.updateProfile(caller.account.id, { name: name.value, locale: input.locale, paymentAlias: paymentAlias.value });

			return updated.ok ? answer(toAccountDto(updated.value)) : fail(notSignedIn);
		}),

		"accounts/set-avatar": accountProcedure("accounts/set-avatar", function setAvatar(input, caller) {
			const avatar = readAvatar(input.image);

			if (!avatar.ok) {
				return avatar;
			}

			const worn = accounts.setAvatar(caller.account.id, avatar.value);

			return worn.ok ? answer(toAccountDto(worn.value)) : fail(notSignedIn);
		}),

		"accounts/remove-avatar": accountProcedure("accounts/remove-avatar", function removeAvatar(_input, caller) {
			const bare = accounts.removeAvatar(caller.account.id);

			return bare.ok ? answer(toAccountDto(bare.value)) : fail(notSignedIn);
		}),

		"accounts/change-password": accountProcedure("accounts/change-password", async function changePassword(input, caller) {
			const current = readAttempt(input.currentPassword, wrongPassword);

			if (!current.ok) {
				return current;
			}

			const next = readNewPassword(input.newPassword);

			if (!next.ok) {
				return next;
			}

			const changed = await accounts.changePassword(caller, current.value, next.value);

			return changed.ok ? answer({}) : fail(passwordCheckFailure(changed.error.kind));
		}),

		"accounts/request-reset": publicProcedure("accounts/request-reset", function requestReset(input) {
			// An address that cannot be one has no account: the same answer as for one that has, so nothing is revealed.
			const email = toEmailAddress(input.email);

			if (!email.ok) {
				return answer({});
			}

			const requested = accounts.requestPasswordReset(email.value);

			return requested.ok ? answer({}) : fail({ code: "errors.reset-unavailable", params: {} });
		}),

		"accounts/reset-password": publicProcedure("accounts/reset-password", async function resetPassword(input) {
			const next = readNewPassword(input.newPassword);

			if (!next.ok) {
				return next;
			}

			// Any text is a token: one nobody was mailed simply matches no request.
			const reset = await accounts.resetPassword(opaqueText<ResetToken>(input.token), next.value);

			return reset.ok ? signedInAnswer(reset.value) : fail({ code: "errors.invalid-reset", params: {} });
		}),

		"accounts/delete": accountProcedure("accounts/delete", async function deleteAccount(input, caller) {
			const attempt = readAttempt(input.password, wrongPassword);

			if (!attempt.ok) {
				return attempt;
			}

			const deleted = await accounts.deleteAccount(caller.account.id, attempt.value);

			return deleted.ok ? succeed({ value: {}, session: { kind: "end" } }) : fail(passwordCheckFailure(deleted.error.kind));
		}),
	};
}
