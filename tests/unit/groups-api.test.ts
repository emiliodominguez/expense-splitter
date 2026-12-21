import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { z } from "zod";

import type { InputOf, OutputOf, ProcedureName } from "#contracts/api";
import { liveEvents, liveGroupPrefix, procedures } from "#contracts/api";
import type { ExpenseInput, GroupDto } from "#contracts/groups";
import { type Failure, failureSchema } from "#contracts/system";
import { createLog } from "#platform/log";

import { type RunningApp, startApp } from "../../src/server/app";
import { readEnvironment } from "../../src/server/environment";

const pageOrigin = "http://app.test";

let folder: string;
let app: RunningApp;
let counter = 0;

// The contract seen as one output schema per name, so an answer is checked as the output of the procedure called.
const outputs: { readonly [Name in ProcedureName]: { readonly output: z.ZodType<OutputOf<Name>> } } = procedures;

/**
 * What a call answered: the procedure's output, or the failure with its status.
 */
type Called<Name extends ProcedureName> =
	| { readonly ok: true; readonly value: OutputOf<Name>; readonly cookie: string }
	| { readonly ok: false; readonly status: number; readonly failure: Failure };

/**
 * Call a procedure the way the web app does, checking the answer against the contract.
 *
 * @param name - Procedure to call.
 * @param input - Its input.
 * @param cookie - The caller's session cookie, or empty when signed out.
 * @param client - The address the proxy reports the call from.
 * @returns What it answered.
 */
async function call<Name extends ProcedureName>(name: Name, input: InputOf<Name>, cookie = "", client = "203.0.113.1"): Promise<Called<Name>> {
	const response = await fetch(`http://127.0.0.1:${app.port}/api/${name}`, {
		method: "POST",
		headers: { "Content-Type": "application/json", Origin: pageOrigin, Cookie: cookie, "X-Real-IP": client },
		body: JSON.stringify(input),
	});

	const body: unknown = await response.json();

	if (!response.ok) {
		return { ok: false, status: response.status, failure: failureSchema.parse(body) };
	}

	return { ok: true, value: outputs[name].output.parse(body), cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "" };
}

/**
 * The output of a call a test knows succeeds.
 *
 * @param name - Procedure to call.
 * @param input - Its input.
 * @param cookie - The caller's session cookie.
 * @returns Its output; throws naming the failure otherwise.
 */
async function ask<Name extends ProcedureName>(name: Name, input: InputOf<Name>, cookie = ""): Promise<OutputOf<Name>> {
	const called = await call(name, input, cookie);

	if (!called.ok) {
		throw new Error(`Expected ${name} to succeed, got ${called.status} ${called.failure.code}`);
	}

	return called.value;
}

/**
 * The failure of a call a test knows fails.
 *
 * @param name - Procedure to call.
 * @param input - Its input.
 * @param cookie - The caller's session cookie.
 * @returns The status and failure; throws when it succeeded.
 */
async function refused<Name extends ProcedureName>(name: Name, input: InputOf<Name>, cookie = ""): Promise<{ status: number; failure: Failure }> {
	const called = await call(name, input, cookie);

	if (called.ok) {
		throw new Error(`Expected ${name} to fail.`);
	}

	return { status: called.status, failure: called.failure };
}

/**
 * Where the running app keeps its data.
 *
 * @returns The path of its database file.
 */
function databasePath(): string {
	return join(folder, "data", "app.sqlite");
}

/**
 * Count something in what the app stored, read straight from its database.
 *
 * @param sql - A query answering one row with a column `n`.
 * @returns The count.
 */
function stored(sql: string): number {
	const database = new DatabaseSync(databasePath(), { readOnly: true });
	const row = database.prepare(sql).get();

	database.close();

	return Number(row?.["n"]);
}

/**
 * Give up on something a live stream should have done by now.
 *
 * @returns Never: it rejects after a moment.
 */
async function tooLate(): Promise<never> {
	await new Promise((resolve) => {
		setTimeout(resolve, 2000);
	});

	throw new Error("The live stream sent nothing in time.");
}

/**
 * A group's live stream as a device holds it open.
 */
interface Watching {
	readonly status: number;
	/**
	 * The next event the stream sends; throws when none comes in time, or the stream ended.
	 */
	next(): Promise<string>;
	/**
	 * Whether the server ended the stream.
	 */
	ended(): Promise<boolean>;
	close(): void;
}

/**
 * Open a group's live stream the way a browser's EventSource does.
 *
 * @param groupId - The group to watch.
 * @param cookie - The watcher's session cookie.
 * @returns The stream, already past nothing: its first event is still to be read.
 */
async function watch(groupId: string, cookie: string): Promise<Watching> {
	const abort = new AbortController();

	const response = await fetch(`http://127.0.0.1:${app.port}${liveGroupPrefix}${encodeURIComponent(groupId)}`, {
		headers: { Accept: "text/event-stream", Cookie: cookie },
		signal: abort.signal,
	});

	const reader = response.body?.getReader();
	const decoder = new TextDecoder();
	let buffered = "";

	/**
	 * Read until the buffer holds a whole event, or the stream ends.
	 *
	 * @returns The event's name, or undefined when the stream ended first.
	 */
	async function read(): Promise<string | undefined> {
		const name = /^event: (\w+)\ndata: \{\}\n\n/mu.exec(buffered);

		if (name) {
			buffered = buffered.slice(name.index + name[0].length);

			return name[1];
		}

		const chunk = await reader?.read();
		const bytes: unknown = chunk?.value;

		if (!chunk || chunk.done || !(bytes instanceof Uint8Array)) {
			return undefined;
		}

		buffered += decoder.decode(bytes, { stream: true });

		return read();
	}

	return {
		status: response.status,
		async next() {
			const name = await Promise.race([read(), tooLate()]);

			if (name === undefined) {
				throw new Error("The live stream ended.");
			}

			return name;
		},
		async ended() {
			return (await Promise.race([read(), tooLate()])) === undefined;
		},
		close() {
			abort.abort();
		},
	};
}

/**
 * Open an account for a new person.
 *
 * @param name - What they are called.
 * @returns Their session cookie.
 */
async function person(name: string): Promise<string> {
	counter += 1;

	const called = await call(
		"accounts/sign-up",
		{ email: `${name}-${counter}@example.com`, name, password: "correct horse battery", locale: "en" },
		"",
		`198.51.100.${counter}`,
	);

	if (!called.ok) {
		throw new Error(`Could not sign ${name} up: ${called.failure.code}`);
	}

	return called.cookie;
}

/**
 * An operation identifier no other call used.
 *
 * @returns The identifier.
 */
function operation(): string {
	counter += 1;

	return `operation-${counter}`;
}

/**
 * Start a group as a new person, with two more names nobody signs in as.
 *
 * @returns The owner's cookie and the group with its three members.
 */
async function trip(): Promise<{ cookie: string; group: GroupDto; ana: string; beto: string; caro: string }> {
	const cookie = await person("Ana");

	const created = await ask(
		"groups/create",
		{ operationId: operation(), name: "Bariloche", currency: "ARS", occasion: "trip", memberName: "Ana" },
		cookie,
	);

	await ask("members/add", { operationId: operation(), groupId: created.id, name: "Beto" }, cookie);

	const group = await ask("members/add", { operationId: operation(), groupId: created.id, name: "Caro" }, cookie);
	const [ana, beto, caro] = group.members.map((member) => member.id);

	if (!ana || !beto || !caro) {
		throw new Error("The group does not have its three members.");
	}

	return { cookie, group, ana, beto, caro };
}

/**
 * An expense input with defaults a test overrides.
 *
 * @param overrides - Fields that matter to the test.
 * @returns The input.
 */
function expense(overrides: Partial<ExpenseInput> & Pick<ExpenseInput, "paidBy" | "split">): ExpenseInput {
	return { description: "Dinner", amount: "9000", original: null, day: "2027-01-15", category: "food", note: null, repeats: null, ...overrides };
}

/**
 * A day some days before today, in universal time: the day the server goes by.
 *
 * @param days - How many days back.
 * @returns The day as `YYYY-MM-DD`.
 */
function daysAgo(days: number): string {
	return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * Start the app on the test's folder, as the real process does.
 */
async function start(): Promise<void> {
	const started = await startApp(
		readEnvironment({
			PORT: "0",
			AMIGASTOS_DATABASE: databasePath(),
			AMIGASTOS_WEB_DIR: join(folder, "web"),
			AMIGASTOS_ORIGINS: pageOrigin,
			// Each person signs up from an address of their own, so the limit on sign-ups from one address, tested with the
			// accounts, stays out of the way here.
			AMIGASTOS_TRUST_PROXY: "true",
		}),
		"1.2.3",
		createLog(() => undefined),
	);

	if (!started.ok) {
		throw new Error(`Expected the app to start, got ${started.error.kind}`);
	}

	app = started.value;
}

beforeAll(async () => {
	folder = mkdtempSync(join(tmpdir(), "amigastos-groups-"));
	mkdirSync(join(folder, "web"));
	writeFileSync(join(folder, "web", "index.html"), "<!doctype html><title>app</title>");

	await start();
});

afterAll(async () => {
	await app.stop();
	rmSync(folder, { recursive: true, force: true });
});

describe("a group, from start to settled", () => {
	test("keeps accounts as expenses and payments come in, and says who pays whom", async () => {
		const { cookie, group, ana, beto, caro } = await trip();

		expect(group).toMatchObject({ name: "Bariloche", currency: "ARS", me: ana, expenses: [], payments: [], transfers: [] });
		expect(group.members.map((member) => [member.name, member.hasAccount, member.balance])).toEqual([
			["Ana", true, "0"],
			["Beto", false, "0"],
			["Caro", false, "0"],
		]);

		await ask(
			"expenses/add",
			{ operationId: operation(), groupId: group.id, expense: expense({ paidBy: ana, split: { kind: "equal", members: [ana, beto, caro] } }) },
			cookie,
		);

		const after = await ask(
			"expenses/add",
			{
				operationId: operation(),
				groupId: group.id,
				expense: expense({
					description: "  Taxi   home ",
					amount: "1000",
					day: "2027-01-16",
					paidBy: beto,
					split: {
						kind: "shares",
						entries: [
							{ member: ana, parts: 1 },
							{ member: caro, parts: 3 },
						],
					},
				}),
			},
			cookie,
		);

		// Newest first, each with the shares the server worked out.
		expect(after.expenses.map((item) => [item.description, item.amount, item.shares.map((share) => share.amount)])).toEqual([
			["Taxi home", "1000", ["250", "750"]],
			["Dinner", "9000", ["3000", "3000", "3000"]],
		]);

		expect(after.members.map((member) => member.balance)).toEqual(["5750", "-2000", "-3750"]);
		expect(after.transfers).toEqual([
			{ from: caro, to: ana, amount: "3750" },
			{ from: beto, to: ana, amount: "2000" },
		]);

		const paid = await ask(
			"payments/add",
			{ operationId: operation(), groupId: group.id, payment: { from: caro, to: ana, amount: "3750", day: "2027-01-20" } },
			cookie,
		);

		expect(paid.members.map((member) => member.balance)).toEqual(["2000", "-2000", "0"]);
		expect(paid.transfers).toEqual([{ from: beto, to: ana, amount: "2000" }]);

		const list = await ask("groups/list", {}, cookie);

		expect(list.groups).toEqual([{ id: group.id, name: "Bariloche", occasion: "trip", currency: "ARS", memberCount: 3, balance: "2000" }]);

		const payment = paid.payments[0];
		const undone = await ask("payments/delete", { groupId: group.id, paymentId: payment?.id ?? "" }, cookie);

		expect(undone.payments).toEqual([]);
		expect(undone.members.map((member) => member.balance)).toEqual(["5750", "-2000", "-3750"]);
	});

	test("changes and removes an expense, and removing it again changes nothing", async () => {
		const { cookie, group, ana, beto } = await trip();

		const added = await ask(
			"expenses/add",
			{ operationId: operation(), groupId: group.id, expense: expense({ paidBy: ana, split: { kind: "equal", members: [ana, beto] } }) },
			cookie,
		);

		const expenseId = added.expenses[0]?.id ?? "";

		const updated = await ask(
			"expenses/update",
			{
				groupId: group.id,
				expenseId,
				expense: expense({
					description: "Dinner and wine",
					amount: "10000",
					paidBy: beto,
					split: {
						kind: "percent",
						entries: [
							{ member: ana, basisPoints: 2500 },
							{ member: beto, basisPoints: 7500 },
						],
					},
				}),
			},
			cookie,
		);

		expect(updated.expenses).toHaveLength(1);
		expect(updated.expenses[0]).toMatchObject({ id: expenseId, description: "Dinner and wine", amount: "10000", paidBy: beto });
		expect(updated.members.map((member) => member.balance)).toEqual(["-2500", "2500", "0"]);

		const removed = await ask("expenses/delete", { groupId: group.id, expenseId }, cookie);
		const again = await ask("expenses/delete", { groupId: group.id, expenseId }, cookie);

		expect(removed.expenses).toEqual([]);
		expect(again).toEqual(removed);
		expect(
			(
				await refused(
					"expenses/update",
					{ groupId: group.id, expenseId, expense: expense({ paidBy: ana, split: { kind: "equal", members: [ana] } }) },
					cookie,
				)
			).status,
		).toBe(404);
	});

	test("creates each thing once when the same form is sent twice", async () => {
		const cookie = await person("Ana");
		const create = { operationId: operation(), name: "Flat", currency: "EUR", occasion: "trip", memberName: "Ana" } as const;
		const first = await ask("groups/create", create, cookie);
		const second = await ask("groups/create", create, cookie);

		expect(second.id).toBe(first.id);
		expect((await ask("groups/list", {}, cookie)).groups).toHaveLength(1);

		const member = { operationId: operation(), groupId: first.id, name: "Beto" };

		await ask("members/add", member, cookie);

		const withBeto = await ask("members/add", member, cookie);

		expect(withBeto.members).toHaveLength(2);

		const [ana, beto] = withBeto.members.map((item) => item.id);

		const add = {
			operationId: operation(),
			groupId: first.id,
			expense: expense({ paidBy: ana ?? "", split: { kind: "equal", members: [ana ?? "", beto ?? ""] } }),
		} as const;

		await ask("expenses/add", add, cookie);

		expect((await ask("expenses/add", add, cookie)).expenses).toHaveLength(1);

		const pay = { operationId: operation(), groupId: first.id, payment: { from: beto ?? "", to: ana ?? "", amount: "100", day: "2027-01-20" } };

		await ask("payments/add", pay, cookie);

		expect((await ask("payments/add", pay, cookie)).payments).toHaveLength(1);
	});

	test("a creation sent again after its group was deleted starts no second group", async () => {
		const cookie = await person("Ana");
		const create = { operationId: operation(), name: "Flat", currency: "EUR", occasion: "trip", memberName: "Ana" } as const;
		const first = await ask("groups/create", create, cookie);

		await ask("groups/delete", { groupId: first.id }, cookie);

		expect((await refused("groups/create", create, cookie)).status).toBe(404);
		expect((await ask("groups/list", {}, cookie)).groups).toEqual([]);
	});
});

describe("money that was not the group's", () => {
	test("an expense paid in another currency keeps what was paid beside what it cost the group, and only the cost counts", async () => {
		const { cookie, group, ana, beto } = await trip();

		const added = await ask(
			"expenses/add",
			{
				operationId: operation(),
				groupId: group.id,
				expense: expense({
					description: "Hotel",
					amount: "14505000",
					original: { currency: "USD", amount: "10000" },
					paidBy: ana,
					split: { kind: "equal", members: [ana, beto] },
				}),
			},
			cookie,
		);

		expect(added.expenses[0]).toMatchObject({ amount: "14505000", original: { currency: "USD", amount: "10000" } });
		expect(added.expenses[0]?.shares).toEqual([
			{ member: ana, amount: "7252500" },
			{ member: beto, amount: "7252500" },
		]);

		expect(added.members.find((member) => member.id === beto)?.balance).toBe("-7252500");

		// Read again from what was stored, it says the same.
		expect(await ask("groups/get", { groupId: group.id }, cookie)).toEqual(added);

		const expenseId = added.expenses[0]?.id ?? "";

		const inPesos = await ask(
			"expenses/update",
			{ groupId: group.id, expenseId, expense: expense({ amount: "9000", paidBy: ana, split: { kind: "equal", members: [ana, beto] } }) },
			cookie,
		);

		expect(inPesos.expenses[0]).toMatchObject({ amount: "9000", original: null });

		const inYen = await ask(
			"expenses/update",
			{
				groupId: group.id,
				expenseId,
				expense: expense({
					amount: "9000",
					original: { currency: "JPY", amount: "950" },
					paidBy: ana,
					split: { kind: "equal", members: [ana, beto] },
				}),
			},
			cookie,
		);

		expect(inYen.expenses[0]).toMatchObject({ amount: "9000", original: { currency: "JPY", amount: "950" } });
	});

	test.each<{ why: string; original: ExpenseInput["original"]; code: Failure["code"] }>([
		{ why: "the group's own currency as another one", original: { currency: "ARS", amount: "9000" }, code: "errors.original-in-group-currency" },
		{ why: "nothing paid", original: { currency: "USD", amount: "0" }, code: "errors.invalid-amount" },
		{ why: "more than the largest amount", original: { currency: "USD", amount: "1000000000000" }, code: "errors.invalid-amount" },
	])("is refused when it names $why", async ({ original, code }) => {
		const { cookie, group, ana, beto } = await trip();
		const input = expense({ original, paidBy: ana, split: { kind: "equal", members: [ana, beto] } });

		expect(await refused("expenses/add", { operationId: operation(), groupId: group.id, expense: input }, cookie)).toEqual({
			status: 422,
			failure: { code, params: {} },
		});
	});

	test("a currency the app does not know never reaches the group", async () => {
		const { cookie, group, ana } = await trip();

		const answered = await fetch(`http://127.0.0.1:${app.port}/api/expenses/add`, {
			method: "POST",
			headers: { "Content-Type": "application/json", Origin: pageOrigin, Cookie: cookie, "X-Real-IP": "203.0.113.1" },
			body: JSON.stringify({
				operationId: operation(),
				groupId: group.id,
				expense: { ...expense({ paidBy: ana, split: { kind: "equal", members: [ana] } }), original: { currency: "XXX", amount: "100" } },
			}),
		});

		expect(answered.status).toBe(400);
	});

	test("the database itself refuses half of what was paid: a currency without an amount, or an amount without a currency", async () => {
		const { group, ana } = await trip();
		const database = new DatabaseSync(databasePath());

		const spend = database.prepare(
			"INSERT INTO expenses (id, group_id, description, amount, original_currency, original_amount, paid_by, spent_on, split_kind, created_at) " +
				"VALUES (?, ?, 'Dinner', 100, ?, ?, ?, '2027-01-01', 'equal', '2027-01-01')",
		);

		expect(() => spend.run("half-currency", group.id, "USD", null, ana)).toThrow(/CHECK/u);
		expect(() => spend.run("half-amount", group.id, null, 100, ana)).toThrow(/CHECK/u);
		expect(() => spend.run("nothing-paid", group.id, "USD", 0, ana)).toThrow(/CHECK/u);
		expect(() => spend.run("whole", group.id, "USD", 100, ana)).not.toThrow();
		expect(() => spend.run("plain", group.id, null, null, ana)).not.toThrow();

		database.close();
	});
});

describe("a bill, line by line", () => {
	test("is kept as written, divided by what each had with the tip in proportion, and replaced whole when changed", async () => {
		const { cookie, group, ana, beto, caro } = await trip();

		const bill: ExpenseInput["split"] = {
			kind: "items",
			items: [
				{ name: "  Pizza  grande ", amount: "3000", members: [ana, beto, caro] },
				{ name: "Wine", amount: "1000", members: [beto] },
			],
		};

		const added = await ask(
			"expenses/add",
			{ operationId: operation(), groupId: group.id, expense: expense({ amount: "4400", paidBy: ana, split: bill }) },
			cookie,
		);

		expect(added.expenses[0]?.split).toEqual({
			kind: "items",
			items: [
				{ name: "Pizza grande", amount: "3000", members: [ana, beto, caro] },
				{ name: "Wine", amount: "1000", members: [beto] },
			],
		});

		// 400 of tip on lines of 4000: a tenth more for each.
		expect(added.expenses[0]?.shares).toEqual([
			{ member: ana, amount: "1100" },
			{ member: beto, amount: "2200" },
			{ member: caro, amount: "1100" },
		]);

		expect(await ask("groups/get", { groupId: group.id }, cookie)).toEqual(added);

		// Caro is named only in a line of the bill, and that is enough to keep her.
		expect(await refused("members/remove", { groupId: group.id, memberId: caro }, cookie)).toMatchObject({
			failure: { code: "errors.member-in-use" },
		});

		const expenseId = added.expenses[0]?.id ?? "";

		const shorter = await ask(
			"expenses/update",
			{
				groupId: group.id,
				expenseId,
				expense: expense({
					amount: "500",
					paidBy: ana,
					split: { kind: "items", items: [{ name: "Coffee", amount: "500", members: [ana] }] },
				}),
			},
			cookie,
		);

		expect(shorter.expenses[0]?.split).toEqual({ kind: "items", items: [{ name: "Coffee", amount: "500", members: [ana] }] });
		expect(stored("SELECT COUNT(*) AS n FROM expense_items")).toBe(1);
		expect(stored("SELECT COUNT(*) AS n FROM expense_item_members")).toBe(1);

		const equal = await ask(
			"expenses/update",
			{ groupId: group.id, expenseId, expense: expense({ paidBy: ana, split: { kind: "equal", members: [ana, beto] } }) },
			cookie,
		);

		expect(equal.expenses[0]?.split).toEqual({ kind: "equal", members: [ana, beto] });
		expect(stored("SELECT COUNT(*) AS n FROM expense_items")).toBe(0);
		expect(stored("SELECT COUNT(*) AS n FROM expense_item_members")).toBe(0);

		// Nothing names Caro any more.
		await ask("members/remove", { groupId: group.id, memberId: caro }, cookie);
	});

	test.each<{
		why: string;
		items: (ids: { ana: string; beto: string }) => { name: string; amount: string; members: string[] }[];
		code: Failure["code"];
	}>([
		{ why: "a line without a name", items: ({ ana }) => [{ name: "  ", amount: "100", members: [ana] }], code: "errors.invalid-description" },
		{ why: "a line nobody had", items: () => [{ name: "Pizza", amount: "100", members: [] }], code: "errors.split-empty" },
		{
			why: "lines that cost more than the expense",
			items: ({ ana, beto }) => [
				{ name: "Pizza", amount: "9000", members: [ana] },
				{ name: "Wine", amount: "1", members: [beto] },
			],
			code: "errors.split-total-mismatch",
		},
		{ why: "a line had by a stranger", items: () => [{ name: "Pizza", amount: "100", members: ["stranger"] }], code: "errors.unknown-member" },
	])("is refused with $why", async ({ items, code }) => {
		const { cookie, group, ana, beto } = await trip();
		const input = expense({ paidBy: ana, split: { kind: "items", items: items({ ana, beto }) } });
		const answered = await refused("expenses/add", { operationId: operation(), groupId: group.id, expense: input }, cookie);

		expect(answered.status).toBe(422);
		expect(answered.failure.code).toBe(code);
	});

	test("more lines than a bill holds are refused, saying how many it holds", async () => {
		const { cookie, group, ana } = await trip();
		const items = Array.from({ length: 101 }, () => ({ name: "Thing", amount: "1", members: [ana] }));

		expect(
			await refused(
				"expenses/add",
				{ operationId: operation(), groupId: group.id, expense: expense({ paidBy: ana, split: { kind: "items", items } }) },
				cookie,
			),
		).toEqual({ status: 422, failure: { code: "errors.too-many-items", params: { maximum: 100 } } });
	});

	test("the database itself refuses a line had by a member of another group", async () => {
		const here = await trip();
		const there = await trip();
		const database = new DatabaseSync(databasePath());

		database.exec("PRAGMA foreign_keys = ON");

		database
			.prepare(
				"INSERT INTO expenses (id, group_id, description, amount, paid_by, spent_on, split_kind, created_at) " +
					"VALUES ('bill-here', ?, 'Dinner', 100, ?, '2027-01-01', 'items', '2027-01-01')",
			)
			.run(here.group.id, here.ana);

		const line = database.prepare(
			"INSERT INTO expense_items (expense_id, group_id, position, name, amount) VALUES ('bill-here', ?, ?, 'Pizza', ?)",
		);

		expect(() => line.run(there.group.id, 0, 100)).toThrow(/FOREIGN KEY/u);
		expect(() => line.run(here.group.id, 0, 0)).toThrow(/CHECK/u);
		expect(() => line.run(here.group.id, 0, 100)).not.toThrow();

		const had = database.prepare("INSERT INTO expense_item_members (expense_id, group_id, position, member_id) VALUES ('bill-here', ?, 0, ?)");

		expect(() => had.run(here.group.id, there.ana)).toThrow(/FOREIGN KEY/u);
		expect(() => had.run(there.group.id, there.ana)).toThrow(/FOREIGN KEY/u);
		expect(() => had.run(here.group.id, here.ana)).not.toThrow();

		database.close();
	});
});

describe("a group for any occasion", () => {
	test("says what it is for from the start, and changes its name, what it is for and its budget together", async () => {
		const cookie = await person("Ana");

		const created = await ask(
			"groups/create",
			{ operationId: operation(), name: "Flat", currency: "EUR", occasion: "home", memberName: "Ana" },
			cookie,
		);

		expect(created).toMatchObject({ occasion: "home", budget: null });
		expect((await ask("groups/list", {}, cookie)).groups).toMatchObject([{ id: created.id, occasion: "home" }]);

		const changed = await ask("groups/update", { groupId: created.id, name: " Our  flat ", occasion: "couple", budget: "150000" }, cookie);

		expect(changed).toMatchObject({ name: "Our flat", occasion: "couple", budget: "150000" });
		expect(await ask("groups/get", { groupId: created.id }, cookie)).toMatchObject({ name: "Our flat", occasion: "couple", budget: "150000" });

		const unlimited = await ask("groups/update", { groupId: created.id, name: "Our flat", occasion: "couple", budget: null }, cookie);

		expect(unlimited.budget).toBeNull();
	});

	test("refuses a budget of nothing and an occasion it does not know, and changes nothing", async () => {
		const { cookie, group } = await trip();

		expect(await refused("groups/update", { groupId: group.id, name: "Bariloche", occasion: "trip", budget: "0" }, cookie)).toEqual({
			status: 422,
			failure: { code: "errors.invalid-amount", params: {} },
		});

		const unknown = await fetch(`http://127.0.0.1:${app.port}/api/groups/update`, {
			method: "POST",
			headers: { "Content-Type": "application/json", Origin: pageOrigin, Cookie: cookie },
			body: JSON.stringify({ groupId: group.id, name: "Bariloche", occasion: "heist", budget: null }),
		});

		expect(unknown.status).toBe(400);
		expect(await ask("groups/get", { groupId: group.id }, cookie)).toMatchObject({ name: "Bariloche", occasion: "trip", budget: null });
	});

	test("an expense keeps its category and its note as written, over several lines", async () => {
		const { cookie, group, ana, beto } = await trip();
		const split: ExpenseInput["split"] = { kind: "equal", members: [ana, beto] };

		const added = await ask(
			"expenses/add",
			{
				operationId: operation(),
				groupId: group.id,
				expense: expense({ paidBy: ana, split, category: "lodging", note: "  Cabin by the lake.\nCheck-out at 10.  " }),
			},
			cookie,
		);

		expect(added.expenses[0]).toMatchObject({ category: "lodging", note: "Cabin by the lake.\nCheck-out at 10.", repeats: null });

		const expenseId = added.expenses[0]?.id ?? "";
		const cleared = await ask("expenses/update", { groupId: group.id, expenseId, expense: expense({ paidBy: ana, split }) }, cookie);

		expect(cleared.expenses[0]).toMatchObject({ category: "food", note: null });
	});

	test.each([
		{ why: "blank", note: " \n " },
		{ why: "one character too long", note: "x".repeat(501) },
	])("a note that is $why is refused", async ({ note }) => {
		const { cookie, group, ana } = await trip();

		const input = {
			operationId: operation(),
			groupId: group.id,
			expense: expense({ paidBy: ana, split: { kind: "equal", members: [ana] }, note }),
		};

		expect(await refused("expenses/add", input, cookie)).toEqual({
			status: 422,
			failure: { code: "errors.invalid-note", params: { maximum: 500 } },
		});

		expect(stored(`SELECT COUNT(*) AS n FROM expenses WHERE group_id = '${group.id}'`)).toBe(0);
	});

	test("a note as long as a note may be is kept whole", async () => {
		const { cookie, group, ana } = await trip();
		const note = "x".repeat(500);

		const added = await ask(
			"expenses/add",
			{ operationId: operation(), groupId: group.id, expense: expense({ paidBy: ana, split: { kind: "equal", members: [ana] }, note }) },
			cookie,
		);

		expect(added.expenses[0]?.note).toBe(note);
	});
});

describe("an expense that comes back", () => {
	test("one dated ahead waits, and says how it comes back", async () => {
		const { cookie, group, ana, beto } = await trip();
		const split: ExpenseInput["split"] = { kind: "equal", members: [ana, beto] };

		const added = await ask(
			"expenses/add",
			{
				operationId: operation(),
				groupId: group.id,
				expense: expense({ description: "Rent", day: "2099-01-31", paidBy: ana, split, repeats: { cadence: "monthly", dayOfMonth: 31 } }),
			},
			cookie,
		);

		expect(added.expenses).toHaveLength(1);
		expect(added.expenses[0]).toMatchObject({ day: "2099-01-31", repeats: { cadence: "monthly", dayOfMonth: 31 } });
	});

	test("a monthly one dated another day of the month is refused", async () => {
		const { cookie, group, ana } = await trip();

		const input = {
			operationId: operation(),
			groupId: group.id,
			expense: expense({
				day: "2099-01-15",
				paidBy: ana,
				split: { kind: "equal", members: [ana] },
				repeats: { cadence: "monthly", dayOfMonth: 16 },
			}),
		} as const;

		expect(await refused("expenses/add", input, cookie)).toEqual({ status: 422, failure: { code: "errors.repeat-off-schedule", params: {} } });
		expect(stored(`SELECT COUNT(*) AS n FROM expenses WHERE group_id = '${group.id}'`)).toBe(0);
	});

	test("one dated in the past is written down for every time it came back since, and only the newest carries on", async () => {
		const { cookie, group, ana, beto } = await trip();

		const input = {
			operationId: operation(),
			groupId: group.id,
			expense: expense({
				description: "Cleaning",
				amount: "3000",
				day: daysAgo(15),
				paidBy: ana,
				split: {
					kind: "shares",
					entries: [
						{ member: ana, parts: 1 },
						{ member: beto, parts: 2 },
					],
				},
				category: "household",
				note: "Every Friday",
				repeats: { cadence: "weekly" },
			}),
		} as const;

		const added = await ask("expenses/add", input, cookie);

		expect(added.expenses.map((written) => [written.day, written.repeats])).toEqual([
			[daysAgo(1), { cadence: "weekly" }],
			[daysAgo(8), null],
			[daysAgo(15), null],
		]);

		for (const written of added.expenses) {
			expect(written).toMatchObject({
				description: "Cleaning",
				amount: "3000",
				category: "household",
				note: "Every Friday",
				split: input.expense.split,
			});
		}

		expect(new Set(added.expenses.map((written) => written.id)).size).toBe(3);
		expect(added.members.find((member) => member.id === beto)?.balance).toBe("-6000");

		// The same form sent again writes nothing more.
		expect((await ask("expenses/add", input, cookie)).expenses).toHaveLength(3);
	});

	test("one that would already be due as many times as one go writes is refused, and one time fewer is written in full", async () => {
		const { cookie, group, ana } = await trip();
		const split: ExpenseInput["split"] = { kind: "equal", members: [ana] };

		/**
		 * A weekly expense dated some weeks back.
		 *
		 * @param weeks - How many weeks.
		 * @returns What to send.
		 */
		function weeksBack(weeks: number): InputOf<"expenses/add"> {
			return {
				operationId: operation(),
				groupId: group.id,
				expense: expense({ day: daysAgo(7 * weeks), paidBy: ana, split, repeats: { cadence: "weekly" } }),
			};
		}

		expect(await refused("expenses/add", weeksBack(24), cookie)).toEqual({
			status: 422,
			failure: { code: "errors.repeat-too-far-back", params: { maximum: 24 } },
		});

		expect(stored(`SELECT COUNT(*) AS n FROM expenses WHERE group_id = '${group.id}'`)).toBe(0);

		const added = await ask("expenses/add", weeksBack(23), cookie);

		expect(added.expenses).toHaveLength(24);
		expect(added.expenses[0]).toMatchObject({ day: daysAgo(0), repeats: { cadence: "weekly" } });

		// Moving one that does not come back far into the past is fine; making it come back from there is not.
		const oldest = added.expenses.at(-1);
		const moved = { groupId: group.id, expenseId: oldest?.id ?? "", expense: expense({ day: daysAgo(400), paidBy: ana, split }) };

		expect((await ask("expenses/update", moved, cookie)).expenses).toHaveLength(24);

		expect(await refused("expenses/update", { ...moved, expense: { ...moved.expense, repeats: { cadence: "weekly" } } }, cookie)).toMatchObject({
			status: 422,
			failure: { code: "errors.repeat-too-far-back" },
		});
	});

	test("turning it on for an old expense catches up, and turning it off on the newest stops it for good", async () => {
		const { cookie, group, ana } = await trip();
		const split: ExpenseInput["split"] = { kind: "equal", members: [ana] };
		const old = expense({ description: "Gym", day: daysAgo(10), paidBy: ana, split });
		const added = await ask("expenses/add", { operationId: operation(), groupId: group.id, expense: old }, cookie);

		expect(added.expenses).toHaveLength(1);

		const expenseId = added.expenses[0]?.id ?? "";
		const repeating = await ask("expenses/update", { groupId: group.id, expenseId, expense: { ...old, repeats: { cadence: "weekly" } } }, cookie);

		expect(repeating.expenses.map((written) => [written.day, written.repeats])).toEqual([
			[daysAgo(3), { cadence: "weekly" }],
			[daysAgo(10), null],
		]);

		// The one that was changed keeps its identity.
		expect(repeating.expenses[1]?.id).toBe(expenseId);

		const newest = repeating.expenses[0];

		const stopped = await ask(
			"expenses/update",
			{ groupId: group.id, expenseId: newest?.id ?? "", expense: { ...old, day: daysAgo(3), repeats: null } },
			cookie,
		);

		expect(stopped.expenses.every((written) => written.repeats === null)).toBe(true);
		expect(stopped.expenses).toHaveLength(2);
	});

	test("what came due while nobody asked is written down when the server looks, once", async () => {
		const { cookie, group, ana, beto } = await trip();

		const added = await ask(
			"expenses/add",
			{
				operationId: operation(),
				groupId: group.id,
				expense: expense({
					description: "Internet",
					amount: "4000",
					day: daysAgo(3),
					paidBy: ana,
					split: { kind: "equal", members: [ana, beto] },
					repeats: { cadence: "weekly" },
				}),
			},
			cookie,
		);

		expect(added.expenses).toHaveLength(1);

		// A week goes by: the same as the expense having been written a week earlier.
		const database = new DatabaseSync(databasePath());

		database.prepare("UPDATE expenses SET spent_on = ? WHERE group_id = ?").run(daysAgo(10), group.id);
		database.close();

		await app.stop();
		await start();

		const later = await ask("groups/get", { groupId: group.id }, cookie);

		expect(later.expenses.map((written) => [written.day, written.repeats])).toEqual([
			[daysAgo(3), { cadence: "weekly" }],
			[daysAgo(10), null],
		]);

		expect(later.expenses[1]?.id).toBe(added.expenses[0]?.id);
		expect(later.members.find((member) => member.id === beto)?.balance).toBe("-4000");

		await app.stop();
		await start();

		expect((await ask("groups/get", { groupId: group.id }, cookie)).expenses).toHaveLength(2);
	});

	test("what is stored holds a day of the month for a monthly one and for nothing else", async () => {
		const { group, ana } = await trip();
		const database = new DatabaseSync(databasePath());

		const spend = database.prepare(
			"INSERT INTO expenses (id, group_id, description, amount, paid_by, spent_on, split_kind, repeats, repeats_on, created_at) " +
				"VALUES (?, ?, 'Rent', 100, ?, '2027-01-01', 'equal', ?, ?, '2027-01-01')",
		);

		expect(() => spend.run("weekly-with-day", group.id, ana, "weekly", 5)).toThrow(/CHECK/u);
		expect(() => spend.run("monthly-without-day", group.id, ana, "monthly", null)).toThrow(/CHECK/u);
		expect(() => spend.run("day-without-repeat", group.id, ana, null, 5)).toThrow(/CHECK/u);
		expect(() => spend.run("no-such-day", group.id, ana, "monthly", 32)).toThrow(/CHECK/u);
		expect(() => spend.run("day-zero", group.id, ana, "monthly", 0)).toThrow(/CHECK/u);
		expect(() => spend.run("yearly", group.id, ana, "yearly", null)).toThrow(/CHECK/u);
		expect(() => spend.run("monthly", group.id, ana, "monthly", 31)).not.toThrow();
		expect(() => spend.run("weekly", group.id, ana, "weekly", null)).not.toThrow();
		expect(() => spend.run("once", group.id, ana, null, null)).not.toThrow();

		database.close();
	});
});

describe("the picture of someone in a group", () => {
	test("is shown to everyone in it once they wear one, and members with no account have none", async () => {
		const { cookie, group, ana, beto, caro } = await trip();
		const betoCookie = await person("Beto");

		await ask("groups/join", { token: group.inviteToken, as: { kind: "claim", memberId: beto } }, betoCookie);

		const worn = await ask("accounts/set-avatar", { image: Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString("base64") }, betoCookie);
		const seen = await ask("groups/get", { groupId: group.id }, cookie);

		expect(worn.avatar).not.toBeNull();
		expect(Object.fromEntries(seen.members.map((member) => [member.id, member.avatar]))).toEqual({
			[ana]: null,
			[beto]: worn.avatar,
			[caro]: null,
		});

		await ask("accounts/remove-avatar", {}, betoCookie);

		const after = await ask("groups/get", { groupId: group.id }, cookie);

		expect(after.members.map((member) => member.avatar)).toEqual([null, null, null]);
	});
});

describe("where to pay someone", () => {
	test("is shown to whoever has to pay them and to themselves, for as long as they say it, and to nobody else", async () => {
		const { cookie, group, ana, beto, caro } = await trip();
		const betoCookie = await person("Beto");
		const caroCookie = await person("Caro");

		await ask("groups/join", { token: group.inviteToken, as: { kind: "claim", memberId: beto } }, betoCookie);
		await ask("groups/join", { token: group.inviteToken, as: { kind: "claim", memberId: caro } }, caroCookie);
		await ask("accounts/update-profile", { name: "Beto", locale: "en", paymentAlias: "beto.banco" }, betoCookie);

		/**
		 * Where each member is paid, as one of them sees the group.
		 *
		 * @param viewer - The session cookie of who is looking.
		 * @returns The alias of each member, by member.
		 */
		async function aliases(viewer: string): Promise<Record<string, string | null>> {
			const seen = await ask("groups/get", { groupId: group.id }, viewer);

			return Object.fromEntries(seen.members.map((member) => [member.id, member.paymentAlias]));
		}

		// Nobody owes Beto anything yet: only he sees where he is paid.
		expect(await aliases(cookie)).toEqual({ [ana]: null, [beto]: null, [caro]: null });
		expect(await aliases(betoCookie)).toEqual({ [ana]: null, [beto]: "beto.banco", [caro]: null });

		// Beto pays for something he shared with Ana: now Ana has to pay him, and Caro does not.
		await ask(
			"expenses/add",
			{ operationId: operation(), groupId: group.id, expense: expense({ paidBy: beto, split: { kind: "equal", members: [ana, beto] } }) },
			cookie,
		);

		expect(await aliases(cookie)).toEqual({ [ana]: null, [beto]: "beto.banco", [caro]: null });
		expect(await aliases(caroCookie)).toEqual({ [ana]: null, [beto]: null, [caro]: null });

		await ask("accounts/update-profile", { name: "Beto", locale: "en", paymentAlias: null }, betoCookie);

		expect(await aliases(cookie)).toEqual({ [ana]: null, [beto]: null, [caro]: null });
		expect(await aliases(betoCookie)).toEqual({ [ana]: null, [beto]: null, [caro]: null });
	});
});

describe("what a group refuses", () => {
	test.each<{ why: string; change: (ids: { ana: string; beto: string }) => Partial<ExpenseInput>; status: number; code: Failure["code"] }>([
		{ why: "a blank description", change: () => ({ description: " " }), status: 422, code: "errors.invalid-description" },
		{ why: "an amount of zero", change: () => ({ amount: "0" }), status: 422, code: "errors.invalid-amount" },
		{ why: "an amount beyond the largest", change: () => ({ amount: "1000000000000" }), status: 422, code: "errors.invalid-amount" },
		{ why: "a day that does not exist", change: () => ({ day: "2027-02-30" }), status: 422, code: "errors.invalid-date" },
		{ why: "a payer who is not in the group", change: () => ({ paidBy: "stranger" }), status: 422, code: "errors.unknown-member" },
		{ why: "a split among nobody", change: () => ({ split: { kind: "equal", members: [] } }), status: 422, code: "errors.split-empty" },
		{
			why: "the same person twice",
			change: ({ ana }) => ({ split: { kind: "equal", members: [ana, ana] } }),
			status: 422,
			code: "errors.split-duplicate-member",
		},
		{
			why: "a part of nothing",
			change: ({ ana, beto }) => ({
				split: {
					kind: "shares",
					entries: [
						{ member: ana, parts: 1 },
						{ member: beto, parts: 0 },
					],
				},
			}),
			status: 422,
			code: "errors.split-invalid-value",
		},
		{
			why: "exact amounts that miss the total",
			change: ({ ana, beto }) => ({
				split: {
					kind: "exact",
					entries: [
						{ member: ana, amount: "5000" },
						{ member: beto, amount: "3999" },
					],
				},
			}),
			status: 422,
			code: "errors.split-total-mismatch",
		},
		{
			why: "percentages that miss the whole",
			change: ({ ana, beto }) => ({
				split: {
					kind: "percent",
					entries: [
						{ member: ana, basisPoints: 5000 },
						{ member: beto, basisPoints: 4000 },
					],
				},
			}),
			status: 422,
			code: "errors.split-percent-mismatch",
		},
	])("an expense with $why, writing nothing", async ({ change, status, code }) => {
		const { cookie, group, ana, beto } = await trip();
		const input = { ...expense({ paidBy: ana, split: { kind: "equal", members: [ana, beto] } }), ...change({ ana, beto }) };
		const answered = await refused("expenses/add", { operationId: operation(), groupId: group.id, expense: input }, cookie);

		expect(answered).toMatchObject({ status, failure: { code } });
		expect((await ask("groups/get", { groupId: group.id }, cookie)).expenses).toEqual([]);
	});

	test("a payment to oneself, and names that are blank", async () => {
		const { cookie, group, ana } = await trip();

		expect(
			await refused(
				"payments/add",
				{ operationId: operation(), groupId: group.id, payment: { from: ana, to: ana, amount: "100", day: "2027-01-20" } },
				cookie,
			),
		).toMatchObject({
			status: 422,
			failure: { code: "errors.same-member" },
		});

		expect(await refused("groups/update", { groupId: group.id, name: " ", occasion: "trip", budget: null }, cookie)).toMatchObject({
			status: 422,
			failure: { code: "errors.invalid-group-name", params: { maximum: 60 } },
		});

		expect(await refused("members/add", { operationId: operation(), groupId: group.id, name: "" }, cookie)).toMatchObject({
			status: 422,
			failure: { code: "errors.invalid-name" },
		});

		expect(await refused("members/rename", { groupId: group.id, memberId: "stranger", name: "Someone" }, cookie)).toMatchObject({
			status: 422,
			failure: { code: "errors.unknown-member" },
		});
	});

	test("removing a member who is on record or signs in, while a name with nothing recorded goes", async () => {
		const { cookie, group, ana, beto, caro } = await trip();

		await ask(
			"expenses/add",
			{ operationId: operation(), groupId: group.id, expense: expense({ paidBy: ana, split: { kind: "equal", members: [ana, beto] } }) },
			cookie,
		);

		expect(await refused("members/remove", { groupId: group.id, memberId: beto }, cookie)).toMatchObject({
			status: 409,
			failure: { code: "errors.member-in-use" },
		});

		expect(await refused("members/remove", { groupId: group.id, memberId: ana }, cookie)).toMatchObject({
			status: 409,
			failure: { code: "errors.member-has-account" },
		});

		const without = await ask("members/remove", { groupId: group.id, memberId: caro }, cookie);

		expect(without.members.map((member) => member.name)).toEqual(["Ana", "Beto"]);
		expect(await ask("members/remove", { groupId: group.id, memberId: caro }, cookie)).toEqual(without);
		expect((await ask("members/rename", { groupId: group.id, memberId: beto, name: "Alberto" }, cookie)).members[1]?.name).toBe("Alberto");
	});
});

describe("watching a group", () => {
	test("everyone watching is told when anyone changes it", async () => {
		const { cookie, group, ana, beto } = await trip();
		const betoCookie = await person("Beto");

		await ask("groups/join", { token: group.inviteToken, as: { kind: "claim", memberId: beto } }, betoCookie);

		const watching = await watch(group.id, betoCookie);

		expect(watching.status).toBe(200);
		expect(await watching.next()).toBe(liveEvents.ready);

		await ask(
			"expenses/add",
			{ operationId: operation(), groupId: group.id, expense: expense({ paidBy: ana, split: { kind: "equal", members: [ana, beto] } }) },
			cookie,
		);

		expect(await watching.next()).toBe(liveEvents.changed);

		await ask("groups/update", { groupId: group.id, name: "Patagonia", occasion: "trip", budget: null }, cookie);

		expect(await watching.next()).toBe(liveEvents.changed);

		watching.close();
	});

	test("a change that was refused, or made to another group, tells nobody", async () => {
		const here = await trip();
		const there = await trip();
		const watching = await watch(here.group.id, here.cookie);

		expect(await watching.next()).toBe(liveEvents.ready);

		await refused("groups/update", { groupId: here.group.id, name: "  ", occasion: "trip", budget: null }, here.cookie);
		await ask("groups/update", { groupId: there.group.id, name: "Elsewhere", occasion: "trip", budget: null }, there.cookie);
		await ask("groups/update", { groupId: here.group.id, name: "Here", occasion: "trip", budget: null }, here.cookie);

		// The first thing heard is the one change that happened here.
		expect(await watching.next()).toBe(liveEvents.changed);
		await expect(watching.next()).rejects.toThrow("nothing in time");

		watching.close();
	});

	test("someone who leaves, or whose group is deleted, is told it is gone and the stream ends", async () => {
		const { cookie, group, beto } = await trip();
		const betoCookie = await person("Beto");

		await ask("groups/join", { token: group.inviteToken, as: { kind: "claim", memberId: beto } }, betoCookie);

		const leaving = await watch(group.id, betoCookie);
		const staying = await watch(group.id, cookie);

		expect(await leaving.next()).toBe(liveEvents.ready);
		expect(await staying.next()).toBe(liveEvents.ready);

		await ask("groups/leave", { groupId: group.id }, betoCookie);

		expect(await leaving.next()).toBe(liveEvents.gone);
		expect(await leaving.ended()).toBe(true);
		expect(await staying.next()).toBe(liveEvents.changed);

		await ask("groups/delete", { groupId: group.id }, cookie);

		expect(await staying.next()).toBe(liveEvents.gone);
		expect(await staying.ended()).toBe(true);
	});

	test("only a signed-in member may watch, and only so many times at once", async () => {
		const { cookie, group } = await trip();
		const stranger = await person("Dana");

		expect((await watch(group.id, "")).status).toBe(401);
		expect((await watch(group.id, stranger)).status).toBe(404);
		expect((await watch("no-such-group", cookie)).status).toBe(404);

		const held = await Promise.all(Array.from({ length: 12 }, () => watch(group.id, cookie)));

		expect(held.map((stream) => stream.status)).toEqual(Array.from({ length: 12 }, () => 200));
		expect((await watch(group.id, cookie)).status).toBe(429);

		// Closing one makes room for another.
		held[0]?.close();

		await expect
			.poll(async () => {
				const again = await watch(group.id, cookie);

				again.close();

				return again.status;
			})
			.toBe(200);

		for (const stream of held) {
			stream.close();
		}
	});
});

describe("who may see a group", () => {
	test("someone who is not in it gets the same answer as for a group that does not exist, and can change nothing", async () => {
		const { cookie, group, ana, beto } = await trip();

		const added = await ask(
			"expenses/add",
			{ operationId: operation(), groupId: group.id, expense: expense({ paidBy: ana, split: { kind: "equal", members: [ana, beto] } }) },
			cookie,
		);

		const outsider = await person("Mallory");

		const theirs = await ask(
			"groups/create",
			{ operationId: operation(), name: "Mine", currency: "ARS", occasion: "trip", memberName: "Mallory" },
			outsider,
		);

		const notFound = { status: 404, failure: { code: "errors.not-found", params: {} } };

		expect(await refused("groups/get", { groupId: group.id }, outsider)).toEqual(notFound);
		expect(await refused("groups/get", { groupId: "no-such-group" }, outsider)).toEqual(notFound);
		expect(await refused("groups/update", { groupId: group.id, name: "Taken", occasion: "trip", budget: null }, outsider)).toEqual(notFound);
		expect(await refused("groups/rotate-invite", { groupId: group.id }, outsider)).toEqual(notFound);
		expect(await refused("members/add", { operationId: operation(), groupId: group.id, name: "Spy" }, outsider)).toEqual(notFound);
		expect(await refused("expenses/delete", { groupId: group.id, expenseId: added.expenses[0]?.id ?? "" }, outsider)).toEqual(notFound);

		// Naming another group's expense or member from inside one's own group reaches nothing either.
		await ask("expenses/delete", { groupId: theirs.id, expenseId: added.expenses[0]?.id ?? "" }, outsider);
		await ask("members/remove", { groupId: theirs.id, memberId: beto }, outsider);
		await ask("groups/delete", { groupId: group.id }, outsider);
		await ask("groups/leave", { groupId: group.id }, outsider);

		expect(await ask("groups/get", { groupId: group.id }, cookie)).toEqual(added);
		expect((await ask("groups/list", {}, outsider)).groups.map((item) => item.name)).toEqual(["Mine"]);
	});

	test("an invitation lets someone take over a name or join as new, until the link is replaced", async () => {
		const { cookie, group, ana, beto } = await trip();

		await ask(
			"expenses/add",
			{ operationId: operation(), groupId: group.id, expense: expense({ paidBy: ana, split: { kind: "equal", members: [ana, beto] } }) },
			cookie,
		);

		const betoCookie = await person("Beto");
		const invitation = await ask("groups/open-invite", { token: group.inviteToken }, betoCookie);

		expect(invitation).toEqual({
			kind: "invited",
			groupName: "Bariloche",
			unclaimed: [
				{ id: beto, name: "Beto" },
				{ id: group.members[2]?.id, name: "Caro" },
			],
		});

		const joined = await ask("groups/join", { token: group.inviteToken, as: { kind: "claim", memberId: beto } }, betoCookie);

		// Beto takes over the name the group already kept accounts for, debt included.
		expect(joined.me).toBe(beto);
		expect(joined.members.map((member) => [member.name, member.hasAccount, member.balance])).toEqual([
			["Ana", true, "4500"],
			["Beto", true, "-4500"],
			["Caro", false, "0"],
		]);

		expect(await ask("groups/open-invite", { token: group.inviteToken }, betoCookie)).toEqual({ kind: "member", groupId: group.id });
		expect((await ask("groups/join", { token: group.inviteToken, as: { kind: "new", name: "Again" } }, betoCookie)).members).toHaveLength(3);

		const dani = await person("Dani");

		expect(await refused("groups/join", { token: group.inviteToken, as: { kind: "claim", memberId: beto } }, dani)).toMatchObject({
			status: 409,
			failure: { code: "errors.member-unavailable" },
		});

		expect(await refused("groups/join", { token: group.inviteToken, as: { kind: "new", name: " " } }, dani)).toMatchObject({
			status: 422,
			failure: { code: "errors.invalid-name" },
		});

		const withDani = await ask("groups/join", { token: group.inviteToken, as: { kind: "new", name: "Dani" } }, dani);

		expect(withDani.members.map((member) => member.name)).toEqual(["Ana", "Beto", "Caro", "Dani"]);

		const rotated = await ask("groups/rotate-invite", { groupId: group.id }, cookie);
		const late = await person("Late");

		expect(rotated.inviteToken).not.toBe(group.inviteToken);
		expect(await refused("groups/open-invite", { token: group.inviteToken }, late)).toMatchObject({
			status: 404,
			failure: { code: "errors.invalid-invite" },
		});

		expect(await refused("groups/join", { token: group.inviteToken, as: { kind: "new", name: "Late" } }, late)).toMatchObject({
			status: 404,
			failure: { code: "errors.invalid-invite" },
		});

		expect((await ask("groups/open-invite", { token: rotated.inviteToken }, late)).kind).toBe("invited");
	});

	test("leaving keeps the name and its records; the last person in deletes the group instead", async () => {
		const { cookie, group, ana, beto } = await trip();

		await ask(
			"expenses/add",
			{ operationId: operation(), groupId: group.id, expense: expense({ paidBy: ana, split: { kind: "equal", members: [ana, beto] } }) },
			cookie,
		);

		expect(await refused("groups/leave", { groupId: group.id }, cookie)).toMatchObject({ status: 409, failure: { code: "errors.last-member" } });

		const betoCookie = await person("Beto");

		await ask("groups/join", { token: group.inviteToken, as: { kind: "claim", memberId: beto } }, betoCookie);
		await ask("groups/leave", { groupId: group.id }, cookie);
		await ask("groups/leave", { groupId: group.id }, cookie);

		expect((await ask("groups/list", {}, cookie)).groups).toEqual([]);

		const left = await ask("groups/get", { groupId: group.id }, betoCookie);

		expect(left.members.map((member) => [member.name, member.hasAccount, member.balance])).toEqual([
			["Ana", false, "4500"],
			["Beto", true, "-4500"],
			["Caro", false, "0"],
		]);

		await ask("groups/delete", { groupId: group.id }, betoCookie);
		await ask("groups/delete", { groupId: group.id }, betoCookie);

		expect((await refused("groups/get", { groupId: group.id }, betoCookie)).status).toBe(404);
	});

	test("deleting an account leaves its name in shared groups and takes the groups only it could open", async () => {
		const { cookie, group, beto } = await trip();
		const betoCookie = await person("Beto");

		await ask("groups/join", { token: group.inviteToken, as: { kind: "claim", memberId: beto } }, betoCookie);

		const solo = await ask(
			"groups/create",
			{ operationId: operation(), name: "Only mine", currency: "USD", occasion: "trip", memberName: "Ana" },
			cookie,
		);

		await ask("accounts/delete", { password: "correct horse battery" }, cookie);

		const shared = await ask("groups/get", { groupId: group.id }, betoCookie);

		expect(shared.members.map((member) => [member.name, member.hasAccount])).toEqual([
			["Ana", false],
			["Beto", true],
			["Caro", false],
		]);

		// Nobody is left who could open the other one, so its invitation leads nowhere.
		expect((await refused("groups/open-invite", { token: solo.inviteToken }, betoCookie)).status).toBe(404);

		// Nothing is kept about what the deleted account once asked for.
		expect(stored("SELECT COUNT(*) AS n FROM operations WHERE account_id NOT IN (SELECT id FROM accounts)")).toBe(0);
	});

	test("the database itself refuses a record that names a member of another group", async () => {
		const here = await trip();
		const there = await trip();
		const database = new DatabaseSync(databasePath());

		database.exec("PRAGMA foreign_keys = ON");

		const pay = database.prepare(
			"INSERT INTO payments (id, group_id, from_member, to_member, amount, paid_on, created_at) VALUES (?, ?, ?, ?, 100, '2027-01-01', '2027-01-01')",
		);

		expect(() => pay.run("payment-across", here.group.id, here.ana, there.beto)).toThrow(/FOREIGN KEY/u);
		expect(() => pay.run("payment-within", here.group.id, here.ana, here.beto)).not.toThrow();

		const spend = database.prepare(
			"INSERT INTO expenses (id, group_id, description, amount, paid_by, spent_on, split_kind, created_at) " +
				"VALUES (?, ?, 'Dinner', 100, ?, '2027-01-01', 'equal', '2027-01-01')",
		);

		expect(() => spend.run("expense-across", here.group.id, there.ana)).toThrow(/FOREIGN KEY/u);
		expect(() => spend.run("expense-within", here.group.id, here.ana)).not.toThrow();

		const part = database.prepare("INSERT INTO expense_parts (expense_id, group_id, position, member_id, value) VALUES (?, ?, 0, ?, 1)");

		expect(() => part.run("expense-within", here.group.id, there.caro)).toThrow(/FOREIGN KEY/u);
		expect(() => part.run("expense-within", there.group.id, there.caro)).toThrow(/FOREIGN KEY/u);
		expect(() => part.run("expense-within", here.group.id, here.caro)).not.toThrow();

		database.close();
	});

	test("a signed-out device reaches none of it", async () => {
		expect(await refused("groups/list", {})).toEqual({ status: 401, failure: { code: "errors.not-signed-in", params: {} } });
	});
});
