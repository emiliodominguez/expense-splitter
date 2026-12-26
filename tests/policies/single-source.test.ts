import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, test } from "vitest";
import { z } from "zod";

import {
	cadences as offeredCadences,
	categories as offeredCategories,
	currencyDecimals,
	currencySchema,
	occasionCategories as offeredOccasionCategories,
	occasions as offeredOccasions,
	repeatSchema,
	splitKinds as offeredSplitKinds,
	splitSchema,
} from "#contracts/groups";
import { limits } from "#contracts/limits";
import { passkeysProcedures } from "#contracts/passkeys";
import { failureCodes, failureSchema, localeSchema } from "#contracts/system";
import {
	accountLocales,
	accountsMigrations,
	avatarMaxBytes,
	avatarTypes,
	displayNameMaxLength,
	passkeyAlgorithms,
	passkeyNameMaxLength,
	passwordMinLength,
	paymentAliasMaxLength,
} from "#core/accounts/index";
import {
	cadences,
	categories,
	currencies,
	descriptionMaxLength,
	groupNameMaxLength,
	groupsMigrations,
	maxItems,
	memberNameMaxLength,
	noteMaxLength,
	occasionCategories,
	occasions,
	splitKinds,
	wholeBasisPoints,
} from "#core/groups/index";
import { devicePublicKeyBytes, deviceSecretBytes, notificationsMigrations } from "#core/notifications/index";
import { catalogMessages } from "#locales/translator";
import { locales } from "#locales/types";
import { keyAlgorithms, publicKeyMaxBytes } from "#platform/passkeys/webauthn";
import { publicKeyBytes, secretBytes } from "#platform/push/web-push";

import { failureStatus, maxBodyBytes } from "../../src/server/api/router";
import { readEnvironment } from "../../src/server/environment";
import { migrations } from "../../src/server/migrations";

const root = resolve(import.meta.dirname, "../..");

/**
 * Text of a file of the repository.
 *
 * @param path - Repository-relative path.
 * @returns Its contents.
 */
function read(path: string): string {
	return readFileSync(join(root, path), "utf8");
}

/**
 * Every file under a folder of the repository.
 *
 * @param folder - Repository-relative folder.
 * @returns Repository-relative paths.
 */
function filesUnder(folder: string): string[] {
	return readdirSync(join(root, folder), { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => join(entry.parentPath, entry.name).slice(root.length + 1));
}

const manifest = z
	.object({ engines: z.object({ node: z.string(), pnpm: z.string() }), packageManager: z.string() })
	.parse(JSON.parse(read("package.json")));

const nodeVersion = read(".node-version").trim();

describe("the Node version", () => {
	test("is the same in .node-version, .nvmrc and package.json", () => {
		expect(read(".nvmrc").trim()).toBe(nodeVersion);
		expect(manifest.engines.node).toBe(nodeVersion);
	});

	test("is the one every stage of the Docker image runs", () => {
		const images = [...read("Dockerfile").matchAll(/^FROM node:(\S+?)-/gmu)].map((match) => match[1]);

		expect(images.length).toBeGreaterThan(0);
		expect(new Set(images)).toEqual(new Set([nodeVersion]));
	});

	test("is the major version the server bundle targets", () => {
		expect(read("vite.server.config.ts")).toContain(`target: "node${nodeVersion.split(".")[0]}"`);
	});
});

describe("the pnpm version", () => {
	test("is the same in engines and packageManager", () => {
		expect(manifest.packageManager).toBe(`pnpm@${manifest.engines.pnpm}`);
	});
});

describe("the server's settings", () => {
	test("have the defaults .env.example documents", () => {
		const documented = Object.fromEntries(
			read(".env.example")
				.split("\n")
				.filter((line) => line.includes("=") && !line.startsWith("#"))
				.map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
		);

		expect(Object.keys(documented).toSorted()).toEqual([
			"AMIGASTOS_DATABASE",
			"AMIGASTOS_MAIL_FROM",
			"AMIGASTOS_MAIL_URL",
			"AMIGASTOS_ORIGINS",
			"AMIGASTOS_TRUST_PROXY",
			"AMIGASTOS_WEB_DIR",
			"PORT",
		]);

		expect(readEnvironment(documented)).toEqual(readEnvironment({}));
	});

	test("are each in the README's table with the same default", () => {
		const table = new Map(
			read("README.md")
				.split("\n")
				.filter((line) => line.startsWith("| `"))
				.map((line) => line.split("|").map((cell) => cell.trim().replaceAll("`", "")))
				.map((cells): [string, string] => [cells[1] ?? "", cells[2] ?? ""]),
		);

		const documented = read(".env.example")
			.split("\n")
			.filter((line) => line.includes("=") && !line.startsWith("#"))
			.map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]);

		expect(documented.map(([name]) => [name, table.get(name ?? "")])).toEqual(documented);
	});

	test("are what the Docker image and the compose file assume", () => {
		const dockerfile = read("Dockerfile");
		const port = String(readEnvironment({}).port);

		expect(dockerfile).toContain(`PORT=${port}`);
		expect(dockerfile).toContain(`EXPOSE ${port}`);
		expect(read("compose.yaml")).toContain(`:${port}"]`);
		expect(read("compose.yaml")).toContain(`http://localhost:${port}/api/health`);
		expect(read("vite.web.config.ts")).toContain(`"/api": "http://127.0.0.1:${port}"`);
	});
});

describe("API failures", () => {
	test("each have a message in the catalogs", () => {
		const keys = new Set(catalogMessages("en").keys());

		for (const code of failureCodes) {
			expect(keys, code).toContain(code);
		}
	});

	test("carry exactly the values their message uses", () => {
		const messages = catalogMessages("en");

		for (const option of failureSchema.options) {
			const code = option.shape.code.value;
			const used = new Set([...(messages.get(code) ?? "").matchAll(/\{(\w+)\}/gu)].map((match) => match[1]));

			expect(used, code).toEqual(new Set(Object.keys(option.shape.params.shape)));
		}
	});

	test("each travel with an error status", () => {
		for (const code of failureCodes) {
			expect(failureStatus[code], code).toBeGreaterThanOrEqual(400);
		}
	});
});

describe("the languages", () => {
	test("are the same in the catalogs, the accounts and the contracts", () => {
		expect([...accountLocales].toSorted()).toEqual([...locales].toSorted());
		expect([...localeSchema.options].toSorted()).toEqual([...locales].toSorted());
	});
});

describe("limits a message states", () => {
	test("are the ones the domain enforces", () => {
		for (const locale of locales) {
			expect(catalogMessages(locale).get("errors.invalid-name"), locale).toContain(String(displayNameMaxLength));
			expect(catalogMessages(locale).get("errors.split-percent-mismatch"), locale).toContain(String(wholeBasisPoints / 100n));
		}
	});
});

describe("names", () => {
	test("of members and of accounts have the one limit their shared message states", () => {
		expect(memberNameMaxLength).toBe(displayNameMaxLength);
	});
});

describe("limits the interface holds people to", () => {
	test("are the ones the domain enforces", () => {
		expect(limits).toEqual({
			nameMaxLength: displayNameMaxLength,
			groupNameMaxLength,
			descriptionMaxLength,
			noteMaxLength,
			passwordMinLength,
			paymentAliasMaxLength,
			avatarMaxBytes,
			passkeyNameMaxLength,
			maxItems,
			wholeBasisPoints: Number(wholeBasisPoints),
		});
	});
});

describe("the kinds of picture an account wears", () => {
	test("are the same in the domain and in what is stored", () => {
		const stored = /content_type IN \(([^)]+)\)/u.exec(accountsMigrations.map((migration) => migration.sql).join("\n"))?.[1];

		expect(stored?.split(",").map((kind) => kind.trim().replaceAll("'", ""))).toEqual([...avatarTypes]);
	});

	test("fit, at their heaviest and written as text, in the body a request may carry", () => {
		expect(Math.ceil(avatarMaxBytes / 3) * 4).toBeLessThan(maxBodyBytes - 1024);
	});
});

describe("the keys of a device to notify", () => {
	test("are of the sizes the sender seals a message for", () => {
		expect(devicePublicKeyBytes).toBe(publicKeyBytes);
		expect(deviceSecretBytes).toBe(secretBytes);
	});

	test("are checked for the same sizes where they are stored", () => {
		const sql = notificationsMigrations.map((migration) => migration.sql).join("\n");

		expect(sql).toContain(`length(public_key) = ${devicePublicKeyBytes}`);
		expect(sql).toContain(`length(secret) = ${deviceSecretBytes}`);
	});
});

describe("the kinds of key a passkey signs with", () => {
	test("are the same in the domain, in the verifier and in what is stored", () => {
		const stored = /algorithm IN \(([^)]+)\)/u.exec(accountsMigrations.map((migration) => migration.sql).join("\n"))?.[1];

		expect(Object.keys(keyAlgorithms)).toEqual([...passkeyAlgorithms]);
		expect(stored?.split(",").map((kind) => kind.trim().replaceAll("'", ""))).toEqual([...passkeyAlgorithms]);
	});

	test("fit, at their heaviest and written as text, in what a request may carry of them", () => {
		const input = passkeysProcedures["passkeys/add"].input.shape.publicKey;

		expect(input.safeParse("A".repeat(Math.ceil((publicKeyMaxBytes * 4) / 3))).success).toBe(true);
	});
});

describe("the ways to divide an expense", () => {
	test("are the same where the interface offers them, in what a request may say, in the domain and in what is stored", () => {
		expect([...offeredSplitKinds]).toEqual([...splitKinds]);
		expect(splitSchema.options.map((option) => option.shape.kind.value)).toEqual([...splitKinds]);

		const stored = /split_kind IN \(([^)]+)\)/u.exec(groupsMigrations.map((migration) => migration.sql).join("\n"))?.[1];

		expect(stored?.split(",").map((kind) => kind.trim().replaceAll("'", ""))).toEqual([...splitKinds]);
	});
});

describe("what a group is for and what its expenses are", () => {
	const sql = groupsMigrations.map((migration) => migration.sql).join("\n");

	/**
	 * The words a column is held to in what is stored.
	 *
	 * @param column - The column.
	 * @returns The words, in the order written.
	 */
	function storedWords(column: string): readonly string[] {
		const list = new RegExp(`${column} IN \\(([^)]+)\\)`, "u").exec(sql)?.[1] ?? "";

		return list.split(",").map((word) => word.trim().replaceAll("'", ""));
	}

	test("are the same where the interface offers them, in the domain and in what is stored", () => {
		expect([...offeredOccasions]).toEqual([...occasions]);
		expect(storedWords("occasion")).toEqual([...occasions]);
		expect([...offeredCategories]).toEqual([...categories]);
		expect(storedWords("category")).toEqual([...categories]);
		expect(offeredOccasionCategories).toEqual(occasionCategories);
	});

	test("every occasion offers categories that exist, none twice, and the one for whatever fits no other", () => {
		for (const occasion of occasions) {
			const offered = occasionCategories[occasion];

			expect(new Set(offered).size).toBe(offered.length);
			expect(offered).toContain("other");
			expect(offered.every((category) => categories.includes(category))).toBe(true);
		}
	});

	test("an expense comes back the same ways in a request, in the domain and in what is stored", () => {
		expect([...offeredCadences]).toEqual([...cadences]);
		expect(repeatSchema.options.map((option) => option.shape.cadence.value)).toEqual([...cadences]);
		expect(storedWords("repeats IS NULL OR repeats")).toEqual([...cadences]);
	});
});

describe("the currencies", () => {
	test("are the same, with the same decimals, where the server divides and where the interface shows", () => {
		expect(currencyDecimals).toEqual(currencies);
		expect([...currencySchema.options].toSorted()).toEqual(Object.keys(currencies).toSorted());
	});
});

describe("the schema's history", () => {
	test("has unique ids in ascending order", () => {
		const ids = migrations.map((migration) => migration.id);

		expect(ids).toEqual([...new Set(ids)].toSorted());
	});
});

/**
 * The values a color token takes, light first.
 *
 * @param token - The token's name.
 * @returns Its values in the order the stylesheet declares them.
 */
function tokenValues(token: string): string[] {
	return [...read("src/web/styles/tokens/_color.scss").matchAll(new RegExp(`${token}: (#[0-9a-f]{6});`, "gu"))].map((match) => match[1] ?? "");
}

describe("what a phone installs", () => {
	test("wears the app's own colors", () => {
		const [page] = tokenValues("--color-surface");
		const [light, dark] = tokenValues("--color-brand-edge");

		const installed = z
			.object({ background_color: z.string(), theme_color: z.string() })
			.parse(JSON.parse(read("src/web/public/manifest.webmanifest")));

		const document = read("src/web/index.html");

		// The window's own bar takes the color of the app's bar under it; the splash takes the page's.
		expect(installed).toEqual({ background_color: page, theme_color: light });
		expect(document).toContain(`<meta name="theme-color" content="${light}" media="(prefers-color-scheme: light)" />`);
		expect(document).toContain(`<meta name="theme-color" content="${dark}" media="(prefers-color-scheme: dark)" />`);

		const script = read("scripts/make-icons.mjs").replaceAll(/0x([0-9a-f]{2}), 0x([0-9a-f]{2}), 0x([0-9a-f]{2})/gu, "#$1$2$3");

		expect(script).toContain(`const ink = [${tokenValues("--color-brand")[0]}];`);
		expect(script).toContain(`const paper = [${tokenValues("--color-brand-soft")[0]}];`);
		expect(script).toContain(`const muted = [${tokenValues("--color-brand-text")[1]}];`);
	});

	test("has the icons the script draws, at every address the manifest and the page name", () => {
		expect(() => execFileSync(process.execPath, ["scripts/make-icons.mjs", "--check"], { cwd: root, stdio: "pipe" })).not.toThrow();

		const installed = z.object({ icons: z.array(z.object({ src: z.string() })) }).parse(JSON.parse(read("src/web/public/manifest.webmanifest")));
		const linked = [...read("src/web/index.html").matchAll(/href="(\/[^"]+)"/gu)].map((match) => match[1] ?? "");
		const files = new Set(readdirSync(join(root, "src/web/public")).map((name) => `/${name}`));

		expect([...installed.icons.map((icon) => icon.src), ...linked].filter((address) => !files.has(address))).toEqual([]);
	});
});

describe("design tokens", () => {
	test("are all used by a stylesheet", () => {
		const styles = filesUnder("src/web").filter((path) => path.endsWith(".scss"));

		const declared = styles
			.filter((path) => path.includes("/tokens/"))
			.flatMap((path) => [...read(path).matchAll(/^\s*(--[\w-]+):/gmu)].map((match) => match[1]!));

		const used = new Set(styles.flatMap((path) => [...read(path).matchAll(/var\((--[\w-]+)/gu)].map((match) => match[1]!)));

		expect([...new Set(declared)].filter((token) => !used.has(token))).toEqual([]);
	});
});
