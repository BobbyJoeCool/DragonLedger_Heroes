/**
 * The text a character builder step shows when its list is empty: still
 * loading, or nothing to show because the content sources are switched off.
 */

/**
 * What an empty builder list says.
 *
 * @param loaded - The list has finished loading.
 * @param noun - What the list holds, plural ("species", "classes").
 * @returns "Loading species..." while loading; after that, a pointer to Settings → Content sources.
 */
export function stepEmptyText(loaded: boolean, noun: string): string {
	if (!loaded) return `Loading ${noun}...`;
	return `No ${noun} to show. The content sources that have them are switched off: turn one on in Settings → Content sources.`;
}
