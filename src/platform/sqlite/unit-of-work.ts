import type { DatabaseSync } from "node:sqlite";

import type { UnitOfWork } from "#core/shared/application/ports";

import { inTransaction } from "./database";

/**
 * Build the unit of work of a database: one transaction around the work. Work started inside another unit of work joins
 * it, so a service can call another inside its own step and still commit or roll back as one.
 *
 * @param database - Open connection.
 * @returns The unit of work.
 */
export function createUnitOfWork(database: DatabaseSync): UnitOfWork {
	let depth = 0;

	return {
		run(work) {
			if (depth > 0) {
				return work();
			}

			depth += 1;

			try {
				return inTransaction(database, work);
			} finally {
				depth -= 1;
			}
		},
	};
}
