import { randomUUID } from "node:crypto";

import { asIdentifier, type IdentifierSource } from "#core/shared/domain/identifiers";

/**
 * Mints identifiers nobody can guess or collide with: random UUIDs.
 */
export const randomIdentifiers: IdentifierSource = {
	next() {
		return asIdentifier(randomUUID());
	},
};
