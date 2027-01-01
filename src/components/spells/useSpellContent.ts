/**
 * Loads the content rows the Spells pane reads: every spell, the active
 * character's subclasses, and the class and subclass features that can
 * grant spells or hold the Prepared Spells column.
 */

import { useEffect, useState } from "react";
import { getAll, getById } from "../../db/contentDb";
import { useCharacterStore } from "../../store/characterStore";
import { useContentStore } from "../../store/contentStore";
import type { ContentClass, ContentFeature, ContentSpell, ContentSubclass } from "../../types/content";

/** Content rows for the Spells pane. */
export interface SpellContent {
	spells: ContentSpell[];
	subclasses: Record<string, ContentSubclass>;
	features: Record<string, ContentFeature>;
	loaded: boolean;
}

const EMPTY: SpellContent = { spells: [], subclasses: {}, features: {}, loaded: false };

/**
 * Feature ids in a progression JSON ([{level, featureId}]).
 *
 * @param progression - The progression text.
 * @returns The ids (empty on bad input).
 */
function progressionIds(progression: string | null | undefined): string[] {
	try {
		return (JSON.parse(progression ?? "[]") as { featureId: string }[]).map((r) => r.featureId);
	} catch {
		return [];
	}
}

/**
 * Loads spells, subclasses and spell-related features for the active
 * character, reloading when its classes or subclasses change and after each
 * content import.
 *
 * Side effect: reads the content tables.
 *
 * @param classRows - Class rows by id (from useCharacterContent).
 * @returns The rows; `loaded` is false until the ones for these classes are read. Missing rows are left out.
 */
export function useSpellContent(classRows: Record<string, ContentClass>): SpellContent {
	const classKey = useCharacterStore((s) => s.activeClasses.map((c) => `${c.classId}:${c.subclassId ?? ""}`).join("|"));
	const revision = useContentStore((s) => s.revision);
	const rowsKey = Object.keys(classRows).sort().join("|");
	const [content, setContent] = useState<SpellContent & { key: string }>({ ...EMPTY, key: "" });
	/** What the features depend on. */
	const key = `${classKey}/${rowsKey}`;

	useEffect(() => {
		let cancelled = false;
		const pairs = classKey ? classKey.split("|").map((p) => p.split(":")) : [];
		const safe = <T,>(p: Promise<T | null>) => p.catch(() => null);
		(async () => {
			const spells = await getAll<ContentSpell>("contentSpells").catch(() => [] as ContentSpell[]);
			const subRows = await Promise.all(pairs.map(([, sub]) => (sub ? safe(getById<ContentSubclass>("contentSubclasses", sub)) : null)));
			const ids = new Set<string>();
			for (const [classId] of pairs) {
				ids.add(`${classId}_prepared-spells`);
				for (const id of progressionIds(classRows[classId]?.progression)) ids.add(id);
			}
			for (const sub of subRows) for (const id of progressionIds(sub?.progression)) ids.add(id);
			const featureRows = await Promise.all([...ids].map((id) => safe(getById<ContentFeature>("contentFeatures", id))));
			if (cancelled) return;
			const subclasses: Record<string, ContentSubclass> = {};
			for (const s of subRows) if (s) subclasses[s.id] = s;
			const features: Record<string, ContentFeature> = {};
			for (const f of featureRows) if (f) features[f.id] = f;
			setContent({ spells, subclasses, features, loaded: true, key });
		})();
		return () => {
			cancelled = true;
		};
		// classRows is keyed by rowsKey so a new object with the same rows doesn't reload.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [classKey, rowsKey, revision]);

	// Rows read before the class rows were there miss the features that give spells, which Add spell would then offer again.
	return content.key === key ? content : { ...content, loaded: false };
}
