import { absent, found, type Lookup } from "./lookup";

/**
 * Read what a person typed as one line of text: the space around it removed, runs of space inside it made one, and
 * between one and a maximum of characters long. Characters are counted as a person sees them, so an emoji or an accented
 * letter is one.
 *
 * @param text - What a person typed.
 * @param maxLength - Most characters the line may have.
 * @returns The normalized line, or that the text cannot be one.
 */
export function toLine(text: string, maxLength: number): Lookup<string> {
	const normalized = text.trim().replaceAll(/\s+/gu, " ");
	const length = [...new Intl.Segmenter().segment(normalized)].length;

	return length >= 1 && length <= maxLength ? found(normalized) : absent;
}
