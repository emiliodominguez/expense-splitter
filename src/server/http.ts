import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { apiPrefix, avatarPrefix, liveGroupPrefix } from "#contracts/api";
import type { Health } from "#contracts/system";
import { fail, type Result, succeed } from "#core/shared/domain/result";
import type { Log } from "#platform/log";

import { sendFailure, sendJson } from "./api/router";
import { findStaticFile } from "./static-files";

/**
 * What the HTTP server is assembled from.
 */
export interface HttpOptions {
	/**
	 * Folder holding the built web app.
	 */
	readonly webRoot: string;
	/**
	 * Version the health check reports.
	 */
	readonly version: string;
	/**
	 * Answers every request under the API's prefix other than the health check.
	 */
	readonly api: (pathname: string, request: IncomingMessage, response: ServerResponse) => Promise<void>;
	/**
	 * Answers every request under the live prefix with a stream of events.
	 */
	readonly live: (pathname: string, request: IncomingMessage, response: ServerResponse) => void;
	/**
	 * Answers every request under the avatar prefix with a picture.
	 */
	readonly avatars: (pathname: string, request: IncomingMessage, response: ServerResponse) => void;
	readonly log: Log;
}

// The page loads only its own files: no inline script or style, no third-party origin, and it cannot be framed.
const securityHeaders: Readonly<Record<string, string>> = {
	"Content-Security-Policy":
		"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; " +
		"object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
	"X-Content-Type-Options": "nosniff",
	"Referrer-Policy": "same-origin",
	"Cross-Origin-Opener-Policy": "same-origin",
	"Permissions-Policy": "geolocation=(), microphone=(), payment=()",
};

/**
 * The decoded path of a request.
 *
 * @param request - Incoming request.
 * @returns The path, or the failure when it cannot be decoded or holds a character no file path may.
 */
function pathOf(request: IncomingMessage): Result<string, { readonly kind: "malformed-path" }> {
	try {
		const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);

		return pathname.includes("\0") ? fail({ kind: "malformed-path" }) : succeed(pathname);
	} catch {
		return fail({ kind: "malformed-path" });
	}
}

/**
 * Answer one request: the API under `/api/`, the web app everywhere else.
 *
 * @param options - What the server is assembled from.
 * @param request - Incoming request.
 * @param response - Response to write.
 */
async function handle(options: HttpOptions, request: IncomingMessage, response: ServerResponse): Promise<void> {
	for (const [name, value] of Object.entries(securityHeaders)) {
		response.setHeader(name, value);
	}

	const path = pathOf(request);

	if (!path.ok) {
		sendFailure(response, { code: "errors.bad-request", params: {} });

		return;
	}

	const pathname = path.value;

	if (pathname === "/api/health" && request.method === "GET") {
		sendJson(response, 200, { status: "ok", version: options.version } satisfies Health);

		return;
	}

	if (pathname.startsWith(liveGroupPrefix)) {
		options.live(pathname, request, response);

		return;
	}

	if (pathname.startsWith(avatarPrefix)) {
		options.avatars(pathname, request, response);

		return;
	}

	if (pathname === apiPrefix.slice(0, -1) || pathname.startsWith(apiPrefix)) {
		await options.api(pathname, request, response);

		return;
	}

	if (request.method !== "GET" && request.method !== "HEAD") {
		response.writeHead(405, { Allow: "GET, HEAD" }).end();

		return;
	}

	const file = await findStaticFile(options.webRoot, pathname);

	if (file.kind === "missing") {
		response.writeHead(404).end();

		return;
	}

	response.writeHead(200, { "Content-Type": file.contentType, "Cache-Control": file.cacheControl, "Content-Length": file.body.length });
	response.end(request.method === "HEAD" ? undefined : file.body);
}

/**
 * Build the HTTP server. It is not listening yet: the caller picks the port.
 *
 * @param options - What the server is assembled from.
 * @returns The server.
 */
export function createHttpServer(options: HttpOptions): Server {
	return createServer(function onRequest(request, response) {
		handle(options, request, response).catch(function onFailure(error: unknown) {
			options.log.error("http.request-failed", { error: error instanceof Error ? error.name : "unknown" });

			if (response.headersSent) {
				response.destroy();
			} else {
				sendFailure(response, { code: "errors.unexpected", params: {} });
			}
		});
	});
}
