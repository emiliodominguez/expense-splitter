import type { IncomingMessage, ServerResponse } from "node:http";

import { apiPrefix } from "#contracts/api";
import type { Failure, FailureCode } from "#contracts/system";
import { type AccountService, type Authenticated, sessionLifetimeMs } from "#core/accounts/index";
import { absent, found, type Lookup } from "#core/shared/domain/lookup";
import { opaqueText } from "#core/shared/domain/opaque";
import { fail, type Result, succeed } from "#core/shared/domain/result";

import { readCookie, type SessionCookie, sessionCookieName, writeSessionCookie } from "./cookies";
import type { Runner, SessionEffect } from "./procedure";
import type { RateLimiter } from "./rate-limiter";

/**
 * What the API is assembled from.
 */
export interface ApiOptions {
	readonly runners: ReadonlyMap<string, Runner>;
	readonly accounts: AccountService;
	/**
	 * Origins the web app is served from. A browser's request from anywhere else is refused, so another site cannot act
	 * with a visitor's session.
	 */
	readonly origins: readonly string[];
	/**
	 * Whether the address of the client is the one the proxy in front reports, instead of the proxy's own.
	 */
	readonly trustProxy: boolean;
	/**
	 * Limits how often one client may call the procedures that check a password.
	 */
	readonly passwordAttempts: RateLimiter;
}

/**
 * The status each failure travels with.
 */
export const failureStatus: Readonly<Record<FailureCode, number>> = {
	"errors.bad-request": 400,
	"errors.not-found": 404,
	"errors.unexpected": 500,
	"errors.forbidden-origin": 403,
	"errors.not-signed-in": 401,
	"errors.too-many-requests": 429,
	"errors.invalid-email": 422,
	"errors.invalid-name": 422,
	"errors.invalid-payment-alias": 422,
	"errors.password-too-short": 422,
	"errors.password-too-long": 422,
	"errors.invalid-avatar": 422,
	"errors.email-taken": 409,
	"errors.invalid-credentials": 401,
	"errors.wrong-password": 403,
	"errors.reset-unavailable": 503,
	"errors.invalid-reset": 410,
	"errors.invalid-subscription": 422,
	"errors.invalid-passkey": 422,
	"errors.invalid-passkey-name": 422,
	"errors.too-many-passkeys": 409,
	"errors.passkey-refused": 401,
	"errors.invalid-group-name": 422,
	"errors.invalid-description": 422,
	"errors.invalid-note": 422,
	"errors.invalid-amount": 422,
	"errors.invalid-date": 422,
	"errors.original-in-group-currency": 422,
	"errors.repeat-off-schedule": 422,
	"errors.repeat-too-far-back": 422,
	"errors.unknown-member": 422,
	"errors.same-member": 422,
	"errors.too-many-items": 422,
	"errors.split-empty": 422,
	"errors.split-duplicate-member": 422,
	"errors.split-invalid-value": 422,
	"errors.split-total-mismatch": 422,
	"errors.split-percent-mismatch": 422,
	"errors.group-full": 409,
	"errors.invalid-invite": 404,
	"errors.member-unavailable": 409,
	"errors.member-has-account": 409,
	"errors.member-in-use": 409,
	"errors.last-member": 409,
};

// Procedures that check a password or a passkey: the ones worth guessing at, so the ones a client may only try so
// often. Starting a sign-in with a passkey is one of them, since each start is kept until it is answered or runs out.
const passwordProcedures = new Set([
	"accounts/sign-in",
	"accounts/sign-up",
	"accounts/change-password",
	"accounts/delete",
	"accounts/request-reset",
	"accounts/reset-password",
	"passkeys/begin-add",
	"passkeys/begin-sign-in",
	"passkeys/sign-in",
]);

/**
 * The most a request's body may weigh: no procedure needs more.
 */
export const maxBodyBytes = 64 * 1024;

/**
 * Send a JSON answer.
 *
 * @param response - Response to write.
 * @param status - HTTP status.
 * @param body - Value to serialize.
 */
export function sendJson(response: ServerResponse, status: number, body: unknown): void {
	response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
	response.end(JSON.stringify(body));
}

/**
 * Answer with a failure: its body, and the status its code always travels with.
 *
 * @param response - Response to write.
 * @param failure - Which failure happened.
 */
export function sendFailure(response: ServerResponse, failure: Failure): void {
	if (failure.code === "errors.too-many-requests") {
		response.setHeader("Retry-After", String(failure.params.seconds));
	}

	sendJson(response, failureStatus[failure.code], failure);
}

/**
 * Read a request's JSON body, up to a size no procedure needs more than.
 *
 * @param request - Incoming request.
 * @returns The parsed body, or the failure when it is too large or not JSON.
 */
async function readBody(request: IncomingMessage): Promise<Result<unknown, Failure>> {
	const chunks: Buffer[] = [];
	let size = 0;

	for await (const chunk of request) {
		const bytes: unknown = chunk;

		if (!(bytes instanceof Buffer)) {
			throw new TypeError("A request body arrived as something other than bytes.");
		}

		size += bytes.length;

		if (size > maxBodyBytes) {
			return fail({ code: "errors.bad-request", params: {} });
		}

		chunks.push(bytes);
	}

	try {
		return succeed(JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown);
	} catch {
		return fail({ code: "errors.bad-request", params: {} });
	}
}

/**
 * What to do with the session cookie after a call.
 *
 * @param effect - What the procedure did to the session.
 * @param presentedDeadSession - Whether the request carried a cookie no live session stands behind.
 * @returns The cookie to write, or that there is none to write.
 */
function cookieFor(effect: SessionEffect, presentedDeadSession: boolean): Lookup<SessionCookie> {
	switch (effect.kind) {
		case "start": {
			return found({ kind: "set", token: effect.token, maxAgeSeconds: sessionLifetimeMs / 1000 });
		}

		case "end": {
			return found({ kind: "clear" });
		}

		case "keep": {
			// A cookie of an ended session is of no use to the device: take it away so it stops sending it.
			return presentedDeadSession ? found({ kind: "clear" }) : absent;
		}

		default: {
			return effect satisfies never;
		}
	}
}

/**
 * Build the handler of every request under the API's prefix other than the health check.
 *
 * @param options - What the API is assembled from.
 * @returns The handler: it always answers, with the procedure's output or a failure.
 */
export function createApi(options: ApiOptions): (pathname: string, request: IncomingMessage, response: ServerResponse) => Promise<void> {
	const secure = options.origins.every(function isHttps(origin) {
		return origin.startsWith("https://");
	});

	return async function handleApi(pathname, request, response) {
		const name = pathname.slice(apiPrefix.length);
		const runner = options.runners.get(name);

		if (!runner) {
			sendFailure(response, { code: "errors.not-found", params: {} });

			return;
		}

		if (request.method !== "POST" || !(request.headers["content-type"] ?? "").startsWith("application/json")) {
			sendFailure(response, { code: "errors.bad-request", params: {} });

			return;
		}

		// A browser names the page a request comes from. Only the app's own pages may call the API.
		if (!options.origins.includes(request.headers.origin ?? "")) {
			sendFailure(response, { code: "errors.forbidden-origin", params: {} });

			return;
		}

		if (passwordProcedures.has(name)) {
			const forwarded = request.headers["x-real-ip"];
			const client = (options.trustProxy && typeof forwarded === "string" ? forwarded : request.socket.remoteAddress) ?? "unknown";
			const decision = options.passwordAttempts.take(client);

			if (decision.kind === "limited") {
				sendFailure(response, { code: "errors.too-many-requests", params: { seconds: decision.retryAfterSeconds } });

				return;
			}
		}

		const body = await readBody(request);

		if (!body.ok) {
			sendFailure(response, body.error);

			return;
		}

		const token = readCookie(request.headers.cookie, sessionCookieName);
		const authenticated = token === undefined ? undefined : options.accounts.authenticate(opaqueText(token));
		const caller: Lookup<Authenticated> = authenticated?.ok ? found(authenticated.value) : absent;
		const result = await runner.run(body.value, caller);
		const cookie = cookieFor(result.ok ? result.value.session : { kind: "keep" }, token !== undefined && !caller.found);

		if (cookie.found) {
			response.setHeader("Set-Cookie", writeSessionCookie(cookie.value, secure));
		}

		if (result.ok) {
			sendJson(response, 200, result.value.value);
		} else {
			sendFailure(response, result.error);
		}
	};
}
