import type { IncomingMessage, ServerResponse } from "node:http";

import { avatarPrefix } from "#contracts/paths";
import type { AccountService, AvatarKey, SessionToken } from "#core/accounts/index";
import { opaqueText } from "#core/shared/domain/opaque";

import { readCookie, sessionCookieName } from "./cookies";
import { sendFailure } from "./router";

/**
 * Build the handler that serves the pictures accounts wear, to signed-in devices only. A picture's address names one
 * picture for good: a new picture gets a new address, so a device may keep what it fetched.
 *
 * @param accounts - The account service.
 * @returns The handler: it always answers, with the picture or a failure.
 */
export function createAvatars(accounts: AccountService): (pathname: string, request: IncomingMessage, response: ServerResponse) => void {
	return function handleAvatar(pathname, request, response) {
		const key = pathname.slice(avatarPrefix.length);

		// A key is whatever follows the prefix: one that names no picture, such as one holding a path, is simply not found.
		if (request.method !== "GET" && request.method !== "HEAD") {
			sendFailure(response, { code: "errors.not-found", params: {} });

			return;
		}

		const token = readCookie(request.headers.cookie, sessionCookieName);

		if (token === undefined || !accounts.authenticate(opaqueText<SessionToken>(token)).ok) {
			sendFailure(response, { code: "errors.not-signed-in", params: {} });

			return;
		}

		const avatar = accounts.avatar(opaqueText<AvatarKey>(key));

		if (!avatar.found) {
			sendFailure(response, { code: "errors.not-found", params: {} });

			return;
		}

		response.writeHead(200, {
			"Content-Type": avatar.value.type,
			"Content-Length": avatar.value.bytes.length,
			"Cache-Control": "private, max-age=31536000, immutable",
		});

		// Node sends no body in answer to a HEAD, whatever is written here.
		response.end(avatar.value.bytes);
	};
}
