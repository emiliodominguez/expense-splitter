import type { z } from "zod";

import { apiPrefix, type InputOf, type OutputOf, type ProcedureName, procedures } from "#contracts/api";
import { type Failure, failureSchema } from "#contracts/system";
import type { Translator } from "#locales/translator";

/**
 * How a call to the server ended: with the procedure's answer, with a failure the server explained, or without reaching
 * a server that speaks this version of the contract (no network, no answer in time, or an answer the app cannot read).
 */
export type Outcome<Value> =
	{ readonly kind: "ok"; readonly value: Value } | { readonly kind: "failed"; readonly failure: Failure } | { readonly kind: "unreachable" };

/**
 * A call that did not end with an answer.
 */
export type Trouble = Exclude<Outcome<never>, { readonly kind: "ok" }>;

const callTimeoutMs = 15_000;

/**
 * The event the window hears when the server says this device is not signed in. A session can end while the app is
 * open (it expired, or the password changed elsewhere), and whichever call finds out, the whole app must know.
 */
export const signedOutEvent = "amigastos:signed-out";

// The contract seen as one output schema per name, so an answer is checked as the output of the procedure called.
const outputs: { readonly [Name in ProcedureName]: { readonly output: z.ZodType<OutputOf<Name>> } } = procedures;

/**
 * Call a procedure of the API. Whatever comes back is checked against the contract before the app uses it.
 *
 * @param name - The procedure.
 * @param input - Its input.
 * @returns How the call ended.
 */
export async function call<Name extends ProcedureName>(name: Name, input: InputOf<Name>): Promise<Outcome<OutputOf<Name>>> {
	try {
		const response = await fetch(apiPrefix + name, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(input),
			signal: AbortSignal.timeout(callTimeoutMs),
		});

		const body: unknown = await response.json();

		if (response.ok) {
			const value = outputs[name].output.safeParse(body);

			return value.success ? { kind: "ok", value: value.data } : { kind: "unreachable" };
		}

		const failure = failureSchema.safeParse(body);

		if (!failure.success) {
			return { kind: "unreachable" };
		}

		if (failure.data.code === "errors.not-signed-in") {
			dispatchEvent(new Event(signedOutEvent));
		}

		return { kind: "failed", failure: failure.data };
	} catch {
		return { kind: "unreachable" };
	}
}

/**
 * What to tell a person about a call that did not end with an answer.
 *
 * @param t - The reader's translator.
 * @param trouble - How the call ended.
 * @returns The message, in their language.
 */
export function troubleMessage(t: Translator, trouble: Trouble): string {
	if (trouble.kind === "unreachable") {
		return t("status.offline");
	}

	const { failure } = trouble;

	// The wait is also the count that picks the message's plural form.
	return failure.code === "errors.too-many-requests"
		? t(failure.code, { ...failure.params, count: failure.params.seconds })
		: t(failure.code, failure.params);
}
