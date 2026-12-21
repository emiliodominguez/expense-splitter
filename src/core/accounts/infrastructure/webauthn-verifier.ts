import { absent, found } from "#core/shared/domain/lookup";
import { opaqueText } from "#core/shared/domain/opaque";
import { fail, succeed } from "#core/shared/domain/result";
import { challengeOf, keyAlgorithms, type RelyingParty, verifyAssertion, verifyRegistration } from "#platform/passkeys/webauthn";

import type { PasskeyVerifier } from "../application/ports";
import type { Challenge, CredentialId } from "../domain/passkey";

/**
 * Check passkey ceremonies as browsers run them (WebAuthn), for one site.
 *
 * @param party - The site and the addresses its pages are opened from.
 * @returns The verifier.
 */
export function createWebAuthnVerifier(party: RelyingParty): PasskeyVerifier {
	return {
		site: party.id,
		algorithms: [keyAlgorithms.ES256, keyAlgorithms.RS256],

		challengeOf(clientData) {
			const challenge = challengeOf(clientData);

			return challenge.found ? found(opaqueText<Challenge>(challenge.value)) : absent;
		},

		checkOffer(offer, challenge) {
			const registered = verifyRegistration(party, offer, challenge);

			if (!registered.ok) {
				return fail({ kind: "invalid-passkey" });
			}

			return succeed({
				id: opaqueText<CredentialId>(Buffer.from(registered.value.credentialId).toString("base64url")),
				publicKey: registered.value.publicKey,
				algorithm: registered.value.algorithm,
				counter: registered.value.counter,
			});
		},

		checkProof(proof, passkey, challenge) {
			const verified = verifyAssertion(party, proof, passkey, challenge);

			return verified.ok ? verified : fail({ kind: "invalid-passkey" });
		},
	};
}
