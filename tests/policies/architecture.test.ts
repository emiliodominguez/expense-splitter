import { resolve } from "node:path";

import { describe, expect, test } from "vitest";

import { violation } from "../../config/architecture.mjs";

/**
 * Whether the policy lets a file import a module.
 *
 * @param from - Repository-relative path of the importing file.
 * @param specifier - Import source as written.
 * @returns True when the import is allowed.
 */
function allows(from: string, specifier: string): boolean {
	return violation(resolve(import.meta.dirname, "../..", from), specifier) === undefined;
}

describe("architecture policy", () => {
	test.each([
		["src/core/groups/domain/group.ts", "#core/shared/domain/result"],
		["src/core/groups/domain/group.ts", "./member"],
		["src/core/groups/application/group-service.ts", "../domain/group"],
		["src/core/groups/infrastructure/sqlite-groups.ts", "node:sqlite"],
		["src/core/groups/infrastructure/sqlite-groups.ts", "#platform/sqlite/database"],
		["src/core/groups/infrastructure/sqlite-groups.ts", "#core/accounts/index"],
		["src/platform/log.ts", "#core/shared/domain/result"],
		["src/contracts/system.ts", "zod"],
		["src/web/app.tsx", "#contracts/system"],
		["src/web/app.tsx", "#locales/translator"],
		["src/web/app.tsx", "react"],
		["src/server/main.ts", "#core/groups/index"],
		["src/core/groups/domain/group.test.ts", "vitest"],
	])("%s may import %s", (from, specifier) => {
		expect(allows(from, specifier)).toBe(true);
	});

	test.each([
		["src/core/groups/domain/group.ts", "zod"],
		["src/core/groups/domain/group.ts", "node:crypto"],
		["src/core/groups/domain/group.ts", "#core/accounts/domain/account"],
		["src/core/groups/domain/group.ts", "../application/group-service"],
		["src/core/groups/application/group-service.ts", "../infrastructure/sqlite-groups"],
		["src/core/groups/application/group-service.ts", "#platform/sqlite/database"],
		["src/core/groups/infrastructure/sqlite-groups.ts", "#core/accounts/domain/account"],
		["src/core/groups/infrastructure/sqlite-groups.ts", "#core/accounts/infrastructure/sqlite-accounts"],
		["src/platform/log.ts", "#core/groups/index"],
		["src/contracts/system.ts", "#core/shared/domain/result"],
		["src/web/app.tsx", "node:fs"],
		["src/web/app.tsx", "#core/shared/domain/result"],
		["src/web/app.tsx", "#platform/log"],
		["src/locales/en/index.ts", "zod"],
		["src/server/main.ts", "../web/app"],
	])("%s must not import %s", (from, specifier) => {
		expect(allows(from, specifier)).toBe(false);
	});
});
