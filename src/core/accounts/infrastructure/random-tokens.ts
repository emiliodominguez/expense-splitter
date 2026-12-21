import { createHash, randomBytes } from "node:crypto";

import { type Opaque, opaqueText } from "#core/shared/domain/opaque";

import type { ResetTokens, SecretTokens, SessionTokens } from "../application/ports";

const tokenBytes = 32;

/**
 * Tokens of 256 random bits, stored as their SHA-256. A fast hash is enough here: unlike a password, a token cannot be
 * guessed, so there is nothing for a slow hash to protect.
 *
 * @returns The mint for one kind of token.
 */
function randomTokens<Token extends Opaque<string, string>, Hash extends Opaque<string, string>>(): SecretTokens<Token, Hash> {
	return {
		mint() {
			return opaqueText<Token>(randomBytes(tokenBytes).toString("base64url"));
		},

		hash(token) {
			return opaqueText<Hash>(createHash("sha256").update(token).digest("hex"));
		},
	};
}

/**
 * The tokens signed-in devices hold.
 */
export const randomSessionTokens: SessionTokens = randomTokens();

/**
 * The tokens mailed to choose a new password.
 */
export const randomResetTokens: ResetTokens = randomTokens();
