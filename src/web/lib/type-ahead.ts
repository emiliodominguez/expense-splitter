/**
 * The option a typed letter jumps to: the next one after the current that starts with it, going round the list.
 *
 * @param options - The options, in order.
 * @param current - Index of the option the list is on.
 * @param key - The key pressed, with the modifiers held.
 * @param key.key - What the key types.
 * @param key.ctrlKey - Whether Control is held.
 * @param key.metaKey - Whether Command or Windows is held.
 * @param key.altKey - Whether Alt is held.
 * @returns Its index, or nothing when the key is not a letter or no option starts with it.
 */
export function nextStartingWith(
	options: readonly { readonly text: string }[],
	current: number,
	key: { readonly key: string; readonly ctrlKey: boolean; readonly metaKey: boolean; readonly altKey: boolean },
): number | undefined {
	if (key.key.length !== 1 || key.key === " " || key.ctrlKey || key.metaKey || key.altKey) {
		return undefined;
	}

	const letter = key.key.toLocaleLowerCase();

	for (let step = 1; step <= options.length; step += 1) {
		const index = (current + step) % options.length;

		if (options[index]?.text.toLocaleLowerCase().startsWith(letter) === true) {
			return index;
		}
	}

	return undefined;
}
