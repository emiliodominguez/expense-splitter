import { type MouseEvent, type ReactNode, useSyncExternalStore } from "react";

import { resetPath } from "#contracts/paths";

/**
 * Where in the app a path leads.
 */
export type Route =
	| { readonly kind: "home" }
	| { readonly kind: "group"; readonly groupId: string }
	| { readonly kind: "join"; readonly token: string }
	| { readonly kind: "account" }
	| { readonly kind: "reset" }
	| { readonly kind: "not-found" };

/**
 * Read a path as a place in the app.
 *
 * @param pathname - The path of an address, starting with `/`.
 * @returns The place, or that the path leads nowhere.
 */
export function toRoute(pathname: string): Route {
	const [first, second, ...rest] = pathname.split("/").filter(function isSegment(segment) {
		return segment !== "";
	});

	if (first === undefined) {
		return { kind: "home" };
	}

	if (first === "account" && second === undefined) {
		return { kind: "account" };
	}

	if (`/${first}` === resetPath && second === undefined) {
		return { kind: "reset" };
	}

	if (second !== undefined && rest.length === 0) {
		if (first === "groups") {
			return { kind: "group", groupId: decodeSegment(second) };
		}

		if (first === "join") {
			return { kind: "join", token: decodeSegment(second) };
		}
	}

	return { kind: "not-found" };
}

/**
 * Decode one segment of a path, leaving it as written when it is not validly encoded.
 *
 * @param segment - The segment.
 * @returns Its text.
 */
function decodeSegment(segment: string): string {
	try {
		return decodeURIComponent(segment);
	} catch {
		return segment;
	}
}

/**
 * The path of a group's screen.
 *
 * @param groupId - The group.
 * @returns The path.
 */
export function groupPath(groupId: string): string {
	return `/groups/${encodeURIComponent(groupId)}`;
}

/**
 * The path an invitation link leads to.
 *
 * @param token - The invitation's secret.
 * @returns The path.
 */
export function joinPath(token: string): string {
	return `/join/${encodeURIComponent(token)}`;
}

const navigated = "amigastos:navigated";

/**
 * Go to another place in the app without loading the page again.
 *
 * @param path - Where to go.
 * @param mode - Whether the place being left stays in the browser's history.
 */
export function navigate(path: string, mode: "push" | "replace" = "push"): void {
	if (mode === "replace") {
		history.replaceState(undefined, "", path);
	} else {
		history.pushState(undefined, "", path);
	}

	dispatchEvent(new Event(navigated));
	scrollTo(0, 0);
}

/**
 * Listen for the address changing, by the app or by the browser's back and forward.
 *
 * @param onChange - Called on every change.
 * @returns Stops listening.
 */
function subscribe(onChange: () => void): () => void {
	addEventListener("popstate", onChange);
	addEventListener(navigated, onChange);

	return function unsubscribe() {
		removeEventListener("popstate", onChange);
		removeEventListener(navigated, onChange);
	};
}

/**
 * The path the browser is at.
 *
 * @returns The path.
 */
function currentPath(): string {
	return location.pathname;
}

/**
 * The path the browser is at, kept current as it changes.
 *
 * @returns The path.
 */
export function usePath(): string {
	return useSyncExternalStore(subscribe, currentPath);
}

/**
 * The place in the app the browser is at, kept current as it changes.
 *
 * @returns The place.
 */
export function useRoute(): Route {
	return toRoute(usePath());
}

/**
 * A link to another place in the app. It is a real link, so it opens in a new tab when asked to; a plain click moves
 * within the app.
 *
 * @param props - Component props.
 * @param props.to - Where it leads.
 * @param props.className - Its style.
 * @param props.label - What a screen reader calls it, when its content is not text.
 * @param props.current - Whether it leads to where the person already is.
 * @param props.children - Its content.
 * @returns The link.
 */
export function Link({
	to,
	className,
	label,
	current = false,
	children,
}: {
	readonly to: string;
	readonly className?: string;
	readonly label?: string;
	readonly current?: boolean;
	readonly children: ReactNode;
}): ReactNode {
	return (
		<a
			href={to}
			className={className}
			aria-label={label}
			aria-current={current ? "page" : undefined}
			onClick={function follow(event: MouseEvent) {
				if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
					event.preventDefault();
					navigate(to);
				}
			}}
		>
			{children}
		</a>
	);
}
