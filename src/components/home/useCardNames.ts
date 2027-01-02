/** Hook that loads the class, subclass and species names Home's cards show. */

import { useEffect, useState } from "react";
import { getAll } from "../../db/contentDb";
import { useContentStore } from "../../store/contentStore";
import type { CardNames } from "../../engine/home";

/** No names yet: cards fall back to readable ids. */
const EMPTY: CardNames = { classes: {}, subclasses: {}, races: {} };

/**
 * Indexes content rows' names by id.
 *
 * @param rows - Rows with an id and a name.
 * @returns Names keyed by id.
 */
function namesById(rows: { id: string; name: string }[]): Record<string, string> {
	const out: Record<string, string> = {};
	for (const r of rows) out[r.id] = r.name;
	return out;
}

/**
 * Loads class, subclass and species names, and loads them again after a content import.
 *
 * Side effect: reads the content tables.
 *
 * @returns The names (empty until the first load; a failed table read gives no names for it).
 */
export function useCardNames(): CardNames {
	const revision = useContentStore((s) => s.revision);
	const [names, setNames] = useState<CardNames>(EMPTY);

	useEffect(() => {
		let cancelled = false;
		/**
		 * Reads one table's id and name columns, giving none if the read fails.
		 *
		 * @param table - The content table.
		 * @returns The rows.
		 */
		const read = (table: "contentClasses" | "contentSubclasses" | "contentRaces") =>
			getAll<{ id: string; name: string }>(table, { withDeleted: true }).catch(() => [] as { id: string; name: string }[]);
		Promise.all([read("contentClasses"), read("contentSubclasses"), read("contentRaces")]).then(([classes, subclasses, races]) => {
			if (cancelled) return;
			setNames({ classes: namesById(classes), subclasses: namesById(subclasses), races: namesById(races) });
		});
		return () => {
			cancelled = true;
		};
	}, [revision]);

	return names;
}
