import type { z } from "zod";

import { type AccessOf, type InputOf, type OutputOf, type ProcedureName, procedures } from "#contracts/api";
import type { Failure } from "#contracts/system";
import type { Authenticated, SessionToken } from "#core/accounts/index";
import type { Lookup } from "#core/shared/domain/lookup";
import { fail, type Result, succeed } from "#core/shared/domain/result";

/**
 * What an answer does to the session of the device that asked: nothing, start one with a new token, or end it.
 */
export type SessionEffect = { readonly kind: "keep" } | { readonly kind: "start"; readonly token: SessionToken } | { readonly kind: "end" };

/**
 * What a procedure answers on success, with its effect on the caller's session stated, never implied.
 */
export interface Answer<Name extends ProcedureName> {
	readonly value: OutputOf<Name>;
	readonly session: SessionEffect;
}

/**
 * An answer that leaves the caller's session as it is.
 *
 * @param value - The procedure's output.
 * @returns The successful result.
 */
export function answer<Name extends ProcedureName>(value: OutputOf<Name>): Result<Answer<Name>, never> {
	return succeed({ value, session: { kind: "keep" } });
}

/**
 * What a procedure returns, now or later.
 */
export type Reply<Name extends ProcedureName> = Result<Answer<Name>, Failure> | Promise<Result<Answer<Name>, Failure>>;

/**
 * Names of the procedures anyone may call.
 */
export type PublicName = { [Name in ProcedureName]: AccessOf<Name> extends "public" ? Name : never }[ProcedureName];

/**
 * Names of the procedures only a signed-in device may call.
 */
export type AccountName = Exclude<ProcedureName, PublicName>;

/**
 * A procedure anyone may call. It is told who is calling, when they are signed in.
 */
export type PublicHandler<Name extends PublicName> = (input: InputOf<Name>, caller: Lookup<Authenticated>) => Reply<Name>;

/**
 * A procedure only a signed-in device may call. It always knows who is calling.
 */
export type AccountHandler<Name extends AccountName> = (input: InputOf<Name>, caller: Authenticated) => Reply<Name>;

/**
 * What running a procedure on an unparsed request gives: its answer as it goes on the wire, or the failure.
 */
export type Ran = Result<{ readonly value: unknown; readonly session: SessionEffect }, Failure>;

/**
 * A procedure ready to run on an unparsed request: it checks the body against the contract, enforces access, and checks
 * its own answer against the contract before it leaves. It carries the name it was bound to, so one procedure's runner
 * cannot be registered as another's.
 */
export interface Runner<Name extends ProcedureName = ProcedureName> {
	readonly procedure: Name;
	run(body: unknown, caller: Lookup<Authenticated>): Promise<Ran>;
}

/**
 * One runner per procedure of the contract: adding a procedure there breaks the build here until it is handled.
 */
export type Runners = { readonly [Name in ProcedureName]: Runner<Name> };

// The contract seen as one schema pair per name, which lets a procedure picked by name keep its own input and output
// types.
const schemas: { readonly [Name in ProcedureName]: { readonly input: z.ZodType<InputOf<Name>>; readonly output: z.ZodType<OutputOf<Name>> } } =
	procedures;

const badRequest: Failure = { code: "errors.bad-request", params: {} };
const notSignedIn: Failure = { code: "errors.not-signed-in", params: {} };

/**
 * Check a procedure's reply against its contract on the way out.
 *
 * @param name - The procedure.
 * @param reply - What its handler returned.
 * @returns The answer as it goes on the wire, or the failure.
 */
async function conclude<Name extends ProcedureName>(name: Name, reply: Reply<Name>): Promise<Ran> {
	const replied = await reply;

	return replied.ok ? succeed({ value: schemas[name].output.parse(replied.value.value), session: replied.value.session }) : replied;
}

/**
 * Bind a handler to a procedure anyone may call.
 *
 * @param name - The procedure.
 * @param handler - What it does.
 * @returns The runner.
 */
export function publicProcedure<Name extends PublicName>(name: Name, handler: PublicHandler<Name>): Runner<Name> {
	return {
		procedure: name,
		async run(body, caller) {
			const input = schemas[name].input.safeParse(body);

			return input.success ? conclude(name, handler(input.data, caller)) : fail(badRequest);
		},
	};
}

/**
 * Bind a handler to a procedure only a signed-in device may call. A caller that is not signed in never reaches it.
 *
 * @param name - The procedure.
 * @param handler - What it does.
 * @returns The runner.
 */
export function accountProcedure<Name extends AccountName>(name: Name, handler: AccountHandler<Name>): Runner<Name> {
	return {
		procedure: name,
		async run(body, caller) {
			const input = schemas[name].input.safeParse(body);

			if (!input.success) {
				return fail(badRequest);
			}

			return caller.found ? conclude(name, handler(input.data, caller.value)) : fail(notSignedIn);
		},
	};
}

/**
 * The runners by the name a request asks for.
 *
 * @param runners - One runner per procedure.
 * @returns The index.
 */
export function indexRunners(runners: Runners): ReadonlyMap<string, Runner> {
	return new Map(
		Object.values(runners).map(function toEntry(runner): [string, Runner] {
			return [runner.procedure, runner];
		}),
	);
}
