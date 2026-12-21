import { createHash, randomBytes } from "node:crypto";

import { opaqueText } from "#core/shared/domain/opaque";

import type { SessionTokens } from "../application/ports";
import type { SessionToken, SessionTokenHash } from "../domain/session";

const tokenBytes = 32;

/**
 * Session tokens of 256 random bits, stored as their SHA-256. A fast hash is enough here: unlike a password, a token
 * cannot be guessed, so there is nothing for a slow hash to protect.
 */
export const randomSessionTokens: SessionTokens = {
	mint() {
		return opaqueText<SessionToken>(randomBytes(tokenBytes).toString("base64url"));
	},

	hash(token) {
		return opaqueText<SessionTokenHash>(createHash("sha256").update(token).digest("hex"));
	},
};
