/**
 * Loads what the Notes pane's Features & Traits list is built from: the
 * character's subclass rows and every content feature its classes, subclasses,
 * species and background name, plus its custom features.
 */

import { useEffect, useMemo, useState } from "react";
import { getById } from "../../db/contentDb";
import { useCharacterStore } from "../../store/characterStore";
import { useContentStore } from "../../store/contentStore";
import { featuresUpTo, speciesTraitIds, type FeatureSources, type FeatureText } from "../../engine/features";
import type { CharacterContent } from "../character/useCharacterContent";
import type { ContentFeature, ContentSubclass } from "../../types/content";

/**
 * Reads a JSON list of ids.
 *
 * @param raw - The JSON text, or null.
 * @returns The ids; empty when the text is missing or invalid.
 */
function idList(raw: string | null | undefined): string[] {
	try {
		const parsed: unknown = raw ? JSON.parse(raw) : [];
		return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
	} catch {
		return [];
	}
}

/**
 * Builds the feature sources for the active character, reloading when its
 * classes, subclasses, species or background change and after each import.
 *
 * Side effect: reads the content tables (subclasses and features).
 *
 * @param content - The character's content rows (from useCharacterContent).
 * @returns The sources, or null until they load.
 */
export function useFeatureSources(content: CharacterContent): FeatureSources | null {
	const classes = useCharacterStore((s) => s.activeClasses);
	const features = useCharacterStore((s) => s.activeFeatures);
	const revision = useContentStore((s) => s.revision);
	const [loaded, setLoaded] = useState<{ subclasses: Record<string, ContentSubclass>; features: Record<string, FeatureText> } | null>(null);

	const subclassKey = classes.map((c) => c.subclassId ?? "").join("|");
	const classKey = classes.map((c) => `${c.classId}:${c.level}`).join("|");
	const { race, background } = content;
	const classRows = content.classes;

	useEffect(() => {
		if (!content.loaded) return;
		let cancelled = false;
		const safe = <T,>(p: Promise<T | null>) => p.catch(() => null);
		const subclassIds = classes.map((c) => c.subclassId).filter((id): id is string => !!id);
		void Promise.all(subclassIds.map((id) => safe(getById<ContentSubclass>("contentSubclasses", id)))).then(async (subRows) => {
			const subclasses: Record<string, ContentSubclass> = {};
			for (const s of subRows) if (s) subclasses[s.id] = s;
			const ids = new Set<string>();
			for (const c of classes) {
				for (const id of featuresUpTo(classRows[c.classId]?.progression ?? null, c.level).keys()) ids.add(id);
				const sub = c.subclassId ? subclasses[c.subclassId] : undefined;
				for (const id of featuresUpTo(sub?.progression ?? null, c.level).keys()) ids.add(id);
			}
			for (const id of idList(race?.featureIds)) ids.add(id);
			for (const id of idList(background?.featureIds)) ids.add(id);
			const rows = await Promise.all([...ids].map((id) => safe(getById<ContentFeature>("contentFeatures", id))));
			const byId: Record<string, FeatureText> = {};
			for (const f of rows) if (f) byId[f.id] = { name: f.name, description: f.description };
			if (!cancelled) setLoaded({ subclasses, features: byId });
		});
		return () => {
			cancelled = true;
		};
		// classKey and subclassKey stand for the class list.
	}, [content.loaded, classKey, subclassKey, classRows, race, background, revision]);

	return useMemo(() => {
		if (!loaded) return null;
		return {
			classes: classes.map((c) => {
				const sub = c.subclassId ? loaded.subclasses[c.subclassId] : undefined;
				return {
					classId: c.classId,
					name: classRows[c.classId]?.name ?? c.classId,
					level: c.level,
					order: c.order,
					progression: classRows[c.classId]?.progression ?? "[]",
					subclassName: sub?.name ?? null,
					subclassProgression: sub?.progression ?? null,
				};
			}),
			species: race ? { name: race.name, featureIds: speciesTraitIds(race.featureIds, loaded.features) } : null,
			background: background ? { name: background.name, featureIds: idList(background.featureIds) } : null,
			features: loaded.features,
			custom: features.filter((f) => f.grantSource === "manual"),
			saved: features.filter((f) => f.grantSource !== "manual"),
		};
	}, [loaded, classes, classRows, race, background, features]);
}
