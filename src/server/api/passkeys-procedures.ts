import type { PasskeyDto } from "#contracts/passkeys";
import type { Failure } from "#contracts/system";
import {
	type CredentialId,
	type Passkey,
	passkeyNameMaxLength,
	type PasskeyService,
	type SignedIn,
	toPasskeyName,
	toPasswordAttempt,
} from "#core/accounts/index";
import { opaqueText } from "#core/shared/domain/opaque";
import { assertNever, fail, type Result, succeed } from "#core/shared/domain/result";

import { toAccountDto } from "./accounts-procedures";
import { bytesOf } from "./base64url";
import { accountProcedure, type Answer, answer, publicProcedure, type Runners } from "./procedure";

type PasskeysRunners = Pick<Runners, Extract<keyof Runners, `passkeys/${string}`>>;

/**
 * A passkey as its owner sees it.
 *
 * @param passkey - The passkey.
 * @returns Its public form: nothing of its key.
 */
function toDto(passkey: Passkey): PasskeyDto {
	return {
		id: passkey.id,
		name: passkey.name,
		createdAt: passkey.createdAt.toISOString(),
		lastUsedAt: passkey.lastUsedAt.found ? passkey.lastUsedAt.value.toISOString() : null,
	};
}

/**
 * The answer that lists an account's passkeys.
 *
 * @param passkeys - The passkeys, oldest first.
 * @returns The answer.
 */
function listAnswer(passkeys: readonly Passkey[]): Result<Answer<"passkeys/list" | "passkeys/add" | "passkeys/remove">, never> {
	return answer({ passkeys: passkeys.map(toDto) });
}

/**
 * The answer that signs a device in.
 *
 * @param signedIn - The account and its new session token.
 * @returns The answer, starting the session.
 */
function signedInAnswer(signedIn: SignedIn): Result<Answer<"passkeys/sign-in">, never> {
	return succeed({ value: toAccountDto(signedIn.account), session: { kind: "start", token: signedIn.token } });
}

const wrongPassword: Failure = { code: "errors.wrong-password", params: {} };
const invalidPasskey: Failure = { code: "errors.invalid-passkey", params: {} };

/**
 * The failure to answer with when a passkey could not be added or its adding could not start.
 *
 * @param error - Why.
 * @returns The failure.
 */
function addFailure(
	error:
		| { readonly kind: "wrong-password" }
		| { readonly kind: "not-signed-in" }
		| { readonly kind: "invalid-passkey" }
		| { readonly kind: "too-many-passkeys"; readonly maximum: number },
): Failure {
	switch (error.kind) {
		case "wrong-password": {
			return wrongPassword;
		}

		case "not-signed-in": {
			return { code: "errors.not-signed-in", params: {} };
		}

		case "invalid-passkey": {
			return invalidPasskey;
		}

		case "too-many-passkeys": {
			return { code: "errors.too-many-passkeys", params: { maximum: error.maximum } };
		}

		default: {
			return assertNever(error);
		}
	}
}

/**
 * The passkey procedures: each reads its request into domain values and bytes, calls the service and maps every outcome
 * to an answer of the contract.
 *
 * @param passkeys - The passkey service.
 * @returns The runners.
 */
export function createPasskeysRunners(passkeys: PasskeyService): PasskeysRunners {
	return {
		"passkeys/list": accountProcedure("passkeys/list", function list(_input, caller) {
			return listAnswer(passkeys.listOf(caller.account.id));
		}),

		"passkeys/begin-add": accountProcedure("passkeys/begin-add", async function beginAdd(input, caller) {
			// Text too long to be any password is simply a wrong one.
			const attempt = toPasswordAttempt(input.password);

			if (!attempt.ok) {
				return fail(wrongPassword);
			}

			const started = await passkeys.beginAdd(caller.account.id, attempt.value);

			if (!started.ok) {
				return fail(addFailure(started.error));
			}

			const { account, challenge, held } = started.value;

			return answer({
				challenge,
				site: passkeys.site,
				// The browser is told who the passkey is for by the account's own identifier, as bytes, and shows its address.
				user: { id: Buffer.from(account.id).toString("base64url"), name: account.email, displayName: account.name },
				algorithms: [...passkeys.algorithms],
				held: [...held],
			});
		}),

		"passkeys/add": accountProcedure("passkeys/add", function add(input, caller) {
			const name = toPasskeyName(input.name);

			if (!name.ok) {
				return fail({ code: "errors.invalid-passkey-name", params: { maximum: passkeyNameMaxLength } });
			}

			const added = passkeys.add(caller.account.id, name.value, {
				clientData: bytesOf(input.clientData),
				authenticatorData: bytesOf(input.authenticatorData),
				publicKey: bytesOf(input.publicKey),
				algorithm: input.algorithm,
			});

			return added.ok ? listAnswer(added.value) : fail(addFailure(added.error));
		}),

		"passkeys/remove": accountProcedure("passkeys/remove", function remove(input, caller) {
			// Any text is an identifier: one the account holds no passkey under simply matches none.
			return listAnswer(passkeys.remove(caller.account.id, opaqueText<CredentialId>(input.id)));
		}),

		"passkeys/begin-sign-in": publicProcedure("passkeys/begin-sign-in", function beginSignIn() {
			return answer({ challenge: passkeys.beginSignIn(), site: passkeys.site });
		}),

		"passkeys/sign-in": publicProcedure("passkeys/sign-in", function signIn(input) {
			const signedIn = passkeys.signIn(opaqueText<CredentialId>(input.id), {
				clientData: bytesOf(input.clientData),
				authenticatorData: bytesOf(input.authenticatorData),
				signature: bytesOf(input.signature),
			});

			return signedIn.ok ? signedInAnswer(signedIn.value) : fail({ code: "errors.passkey-refused", params: {} });
		}),
	};
}
