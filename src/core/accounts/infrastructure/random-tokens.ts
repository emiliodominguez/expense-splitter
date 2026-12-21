import { createHash, randomBytes } from "node:crypto";

import { type Opaque, opaqueText } from "#core/shared/domain/opaque";

import type { AvatarKeys, Challenges, ResetTokens, SecretTokens, SessionTokens } from "../application/ports";
import type { AvatarKey } from "../domain/avatar";
import type { Challenge } from "../domain/passkey";

const tokenBytes = 32;
const avatarKeyBytes = 16;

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

/**
 * The keys pictures are fetched by: 128 random bits, enough that none is found by trying.
 */
export const randomAvatarKeys: AvatarKeys = {
	mint() {
		return opaqueText<AvatarKey>(randomBytes(avatarKeyBytes).toString("base64url"));
	},
};

/**
 * The challenges passkey ceremonies answer: 256 random bits each.
 */
export const randomChallenges: Challenges = {
	mint() {
		return opaqueText<Challenge>(randomBytes(tokenBytes).toString("base64url"));
	},
};
