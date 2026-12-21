import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

import { opaqueText } from "#core/shared/domain/opaque";

import type { PasswordHasher } from "../application/ports";
import type { PasswordHash } from "../domain/password";

/**
 * How hard a hash is to compute: scrypt's cost, block size and parallelism.
 */
export interface ScryptCost {
	readonly cost: number;
	readonly blockSize: number;
	readonly parallelism: number;
}

/**
 * The cost new hashes are made with. A stored hash names the cost it was made with, so raising this later still
 * verifies every older hash.
 */
export const defaultScryptCost: ScryptCost = { cost: 2 ** 15, blockSize: 8, parallelism: 3 };

const saltBytes = 16;
const keyBytes = 32;

/**
 * Derive a key from a password.
 *
 * @param password - The password or attempt.
 * @param salt - Random bytes unique to the hash.
 * @param cost - How hard the derivation is.
 * @returns The key.
 */
function derive(password: string, salt: Buffer, cost: ScryptCost): Promise<Buffer> {
	return new Promise(function run(resolve, reject) {
		scrypt(
			password.normalize("NFKC"),
			salt,
			keyBytes,
			{ N: cost.cost, r: cost.blockSize, p: cost.parallelism, maxmem: 256 * cost.cost * cost.blockSize },
			function onDerived(error, key) {
				if (error) {
					reject(error);
				} else {
					resolve(key);
				}
			},
		);
	});
}

/**
 * Hash passwords with scrypt. A hash is the text `scrypt$<cost>$<block size>$<parallelism>$<salt>$<key>`, the last two in
 * base64url, so it carries everything needed to check an attempt against it.
 *
 * @param cost - How hard new hashes are to compute; tests lower it to stay fast.
 * @returns The hasher.
 */
export function createScryptHasher(cost: ScryptCost = defaultScryptCost): PasswordHasher {
	return {
		async hash(password) {
			const salt = randomBytes(saltBytes);
			const key = await derive(password, salt, cost);

			return opaqueText<PasswordHash>(
				["scrypt", cost.cost, cost.blockSize, cost.parallelism, salt.toString("base64url"), key.toString("base64url")].join("$"),
			);
		},

		async verify(attempt, passwordHash) {
			const [scheme, storedCost, blockSize, parallelism, salt, key] = passwordHash.split("$");

			if (scheme !== "scrypt" || !storedCost || !blockSize || !parallelism || !salt || !key) {
				throw new TypeError("A stored password hash is not in the form this hasher writes.");
			}

			const expected = Buffer.from(key, "base64url");

			const actual = await derive(attempt, Buffer.from(salt, "base64url"), {
				cost: Number(storedCost),
				blockSize: Number(blockSize),
				parallelism: Number(parallelism),
			});

			return actual.length === expected.length && timingSafeEqual(actual, expected);
		},
	};
}
