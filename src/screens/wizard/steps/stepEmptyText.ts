/**
 * The text a character builder step shows when its list is empty: still
 * loading, nothing downloaded yet, or nothing to show because the content
 * sources are switched off.
 */

/**
 * What an empty builder list says.
 *
 * @param loaded - The list has finished loading.
 * @param noun - What the list holds, plural ("species", "classes").
 * @param total - Rows in the content table before the source filter; 0 means none have downloaded yet.
 * @returns "Loading species..." while loading; then a note that they haven't downloaded, or a pointer to Settings → Content sources.
 */
export function stepEmptyText(loaded: boolean, noun: string, total: number): string {
	if (!loaded) return `Loading ${noun}...`;
	if (total === 0) return `No ${noun} have downloaded yet. They download from Open5e while the app is online; go back and try again in a moment.`;
	return `No ${noun} to show. The content sources that have them are switched off: turn one on in Settings → Content sources.`;
}
