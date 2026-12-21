/**
 * What the worker shows when the server notifies this device: the same fields the server writes, as the contract of
 * notices sets them out.
 */
export interface Notice {
	readonly title: string;
	readonly body: string;
	/**
	 * Where in the app pressing the notice leads.
	 */
	readonly path: string;
	readonly tag: string;
}

/**
 * The picture a notice wears: the app's own.
 */
export const noticeIcon = "/icon-192.png";

/**
 * Read a field that must hold some text.
 *
 * @param value - What was sent.
 * @param field - The field's name.
 * @returns The text, or undefined when there is none.
 */
function textOf(value: object, field: string): string | undefined {
	const text: unknown = Object.entries(value).find(([name]) => name === field)?.[1];

	return typeof text === "string" && text !== "" ? text : undefined;
}

/**
 * Read what the server sent as a notice. A path is one of the app's own: it starts with one `/`, so pressing a notice
 * never opens another site.
 *
 * @param text - The message as it arrived, if it carried any.
 * @returns The notice, or undefined when the message is not one.
 */
export function noticeFrom(text: string | undefined): Notice | undefined {
	let sent: unknown;

	try {
		sent = JSON.parse(text ?? "");
	} catch {
		return undefined;
	}

	if (typeof sent !== "object" || sent === null) {
		return undefined;
	}

	const title = textOf(sent, "title");
	const body = textOf(sent, "body");
	const path = textOf(sent, "path");
	const tag = textOf(sent, "tag");

	if (title === undefined || body === undefined || path === undefined || tag === undefined || !/^\/(?![/\\])/u.test(path)) {
		return undefined;
	}

	return { title, body, path, tag };
}
