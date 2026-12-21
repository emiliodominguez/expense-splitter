import { useEffect } from "react";

import { liveEvents, liveGroupPrefix } from "#contracts/api";

/**
 * Follow a group's live stream while a screen shows it: whenever anyone changes the group, the screen is told to ask
 * for it again. The stream only says that something changed, so nothing shown ever comes from it.
 *
 * @param groupId - The group on screen.
 * @param onChange - Asks for the group again. It must keep its identity between renders.
 */
export function useGroupFeed(groupId: string, onChange: () => void): void {
	useEffect(
		function follow() {
			const source = new EventSource(liveGroupPrefix + encodeURIComponent(groupId));

			/**
			 * The group is no longer this person's to watch: asking for it again shows why, and the stream is over.
			 */
			function onGone(): void {
				source.close();
				onChange();
			}

			// Until the stream is connected, and whenever it drops, changes are missed: each time it connects the group is
			// asked for again, so nothing that happened in between stays unseen.
			source.addEventListener(liveEvents.ready, onChange);
			source.addEventListener(liveEvents.changed, onChange);
			source.addEventListener(liveEvents.gone, onGone);

			return function stop() {
				source.close();
			};
		},
		[groupId, onChange],
	);
}
