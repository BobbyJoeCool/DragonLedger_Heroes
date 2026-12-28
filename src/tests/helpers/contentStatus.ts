/** Test helper: sets how the rules content's downloads stand. */

import { UNCHECKED, useContentStore, type ContentStatus } from "../../store/contentStore";

/**
 * Marks every content type ready, apart from the given ones.
 *
 * Side effect: changes the content store.
 *
 * @param changes - The types that aren't ready.
 */
export function setDownloads(changes: Partial<ContentStatus> = {}): void {
	const ready = Object.fromEntries(Object.keys(UNCHECKED).map((k) => [k, "ready"])) as ContentStatus;
	useContentStore.setState({ status: { ...ready, ...changes } });
}
