import type { Clock, UnitOfWork } from "#core/shared/application/ports";
import type { AccountId } from "#core/shared/domain/identifiers";
import { absent, type Lookup } from "#core/shared/domain/lookup";
import { fail, type Result, succeed } from "#core/shared/domain/result";

import type { Account } from "../domain/account";
import {
	type Ceremony,
	type CeremonyPurpose,
	ceremonyStartedAt,
	type Challenge,
	counterHolds,
	type CredentialId,
	isCeremonyLive,
	maxPasskeysPerAccount,
	type Passkey,
	type PasskeyName,
} from "../domain/passkey";
import type { PasswordAttempt } from "../domain/password";
import type { AccountStore, CeremonyStore, Challenges, PasskeyOffer, PasskeyProof, PasskeyStore, PasskeyVerifier, PasswordHasher } from "./ports";
import type { SignedIn } from "./sessions";

/**
 * What the passkey service is assembled from.
 */
export interface PasskeyServiceParts {
	readonly accounts: AccountStore;
	readonly passkeys: PasskeyStore;
	readonly ceremonies: CeremonyStore;
	readonly challenges: Challenges;
	readonly verifier: PasskeyVerifier;
	readonly hasher: PasswordHasher;
	readonly openSession: (account: Account) => SignedIn;
	readonly clock: Clock;
	readonly unitOfWork: UnitOfWork;
}

/**
 * What a browser needs to make a passkey for an account.
 */
export interface AddStarted {
	readonly challenge: Challenge;
	readonly account: Account;
	/**
	 * The passkeys the account already holds, so an authenticator that has one is not asked for a second.
	 */
	readonly held: readonly CredentialId[];
}

type TooMany = { readonly kind: "too-many-passkeys"; readonly maximum: number };

/**
 * Passkeys: keys on a person's devices that sign them in without a password.
 */
export interface PasskeyService {
	/**
	 * The site passkeys are made for.
	 */
	readonly site: string;
	/**
	 * The numbers of the key algorithms taken, the preferred one first.
	 */
	readonly algorithms: readonly number[];
	/**
	 * Start adding a passkey. The account's password is asked for first: a device left signed in is not enough to give
	 * someone a key to the account.
	 */
	beginAdd(
		accountId: AccountId,
		attempt: PasswordAttempt,
	): Promise<Result<AddStarted, { readonly kind: "wrong-password" } | { readonly kind: "not-signed-in" } | TooMany>>;
	/**
	 * Keep the passkey a browser made in answer to a started ceremony.
	 */
	add(accountId: AccountId, name: PasskeyName, offer: PasskeyOffer): Result<readonly Passkey[], { readonly kind: "invalid-passkey" } | TooMany>;
	listOf(accountId: AccountId): readonly Passkey[];
	/**
	 * Stop a passkey from signing in to an account.
	 */
	remove(accountId: AccountId, id: CredentialId): readonly Passkey[];
	/**
	 * Start signing in with whichever passkey the person's device offers.
	 */
	beginSignIn(): Challenge;
	/**
	 * Sign in with a passkey's proof. Every way it can fall short gets the same answer.
	 */
	signIn(id: CredentialId, proof: PasskeyProof): Result<SignedIn, { readonly kind: "passkey-refused" }>;
}

/**
 * Build the passkey service.
 *
 * @param parts - Its stores, verifier, hasher, session opener, clock and unit of work.
 * @returns The service.
 */
export function createPasskeyService(parts: PasskeyServiceParts): PasskeyService {
	const { accounts, passkeys, ceremonies, challenges, verifier, hasher, openSession, clock, unitOfWork } = parts;
	const tooMany: TooMany = { kind: "too-many-passkeys", maximum: maxPasskeysPerAccount };

	/**
	 * Start a ceremony and hand out its challenge.
	 *
	 * @param purpose - What the ceremony is for.
	 * @returns The challenge.
	 */
	function start(purpose: CeremonyPurpose): Challenge {
		const challenge = challenges.mint();

		ceremonies.insert(ceremonyStartedAt(challenge, purpose, clock()));

		return challenge;
	}

	/**
	 * Use up the ceremony an answer says it answers, if it is still answerable.
	 *
	 * @param clientData - What the browser says it was asked.
	 * @returns The ceremony, or that there is no such live one.
	 */
	function answered(clientData: Uint8Array): Lookup<Ceremony> {
		const challenge = verifier.challengeOf(clientData);
		// Taken before anything is checked: an answer, good or bad, is all a challenge is ever good for.
		const ceremony = challenge.found ? ceremonies.take(challenge.value) : absent;

		return ceremony.found && isCeremonyLive(ceremony.value, clock()) ? ceremony : absent;
	}

	return {
		site: verifier.site,
		algorithms: verifier.algorithms,

		async beginAdd(accountId, attempt) {
			const stored = accounts.findById(accountId);

			if (!stored.found) {
				return fail({ kind: "not-signed-in" });
			}

			if (!(await hasher.verify(attempt, stored.value.passwordHash))) {
				return fail({ kind: "wrong-password" });
			}

			const held = passkeys.listOf(accountId);

			if (held.length >= maxPasskeysPerAccount) {
				return fail(tooMany);
			}

			return succeed({ challenge: start({ kind: "add", accountId }), account: stored.value.account, held: held.map((passkey) => passkey.id) });
		},

		add(accountId, name, offer) {
			const ceremony = answered(offer.clientData);

			if (!ceremony.found || ceremony.value.purpose.kind !== "add" || ceremony.value.purpose.accountId !== accountId) {
				return fail({ kind: "invalid-passkey" });
			}

			const checked = verifier.checkOffer(offer, ceremony.value.challenge);

			if (!checked.ok) {
				return checked;
			}

			return unitOfWork.run(function keep() {
				if (passkeys.listOf(accountId).length >= maxPasskeysPerAccount) {
					return fail(tooMany);
				}

				const kept = passkeys.insert({ ...checked.value, accountId, name, createdAt: clock(), lastUsedAt: absent });

				return kept.ok ? succeed(passkeys.listOf(accountId)) : fail({ kind: "invalid-passkey" });
			});
		},

		listOf(accountId) {
			return passkeys.listOf(accountId);
		},

		remove(accountId, id) {
			return unitOfWork.run(function forget() {
				passkeys.deleteOf(accountId, id);

				return passkeys.listOf(accountId);
			});
		},

		beginSignIn() {
			return start({ kind: "sign-in" });
		},

		signIn(id, proof) {
			const refused = fail({ kind: "passkey-refused" } as const);
			const ceremony = answered(proof.clientData);

			if (!ceremony.found || ceremony.value.purpose.kind !== "sign-in") {
				return refused;
			}

			const passkey = passkeys.findById(id);

			if (!passkey.found) {
				return refused;
			}

			const verified = verifier.checkProof(proof, passkey.value, ceremony.value.challenge);

			if (!verified.ok || !counterHolds(passkey.value.counter, verified.value.counter)) {
				return refused;
			}

			const { counter } = verified.value;

			return unitOfWork.run(function enter() {
				const stored = accounts.findById(passkey.value.accountId);

				if (!stored.found) {
					return refused;
				}

				passkeys.markUsed(id, counter, clock());

				return succeed(openSession(stored.value.account));
			});
		},
	};
}
