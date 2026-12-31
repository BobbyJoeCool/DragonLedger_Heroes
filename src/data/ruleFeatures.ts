/**
 * Finds the rules features a character has through their class, subclass,
 * species and background, so the engine can read what they do to the sheet's
 * numbers (engine/featureText.ts).
 */

import { getByIds, getFeats } from "../db/contentDb";
import { jsonList } from "../engine/compendium";
import { ruleFeaturesOf, type RuleFeature } from "../engine/featureText";
import { featuresUpTo } from "../engine/features";
import type { Character, CharacterClass } from "../types/character";
import type { ContentBackground, ContentClass, ContentFeature, ContentRace, ContentSubclass } from "../types/content";
import type { BuilderContent } from "./builder";

/** What decides which features a character has. */
export type FeatureOwner = Pick<Character, "raceId" | "subraceId" | "backgroundId">;

/** A class row with what its features need. */
type OwnedClass = Pick<CharacterClass, "classId" | "subclassId" | "level">;

/**
 * Rows by id.
 *
 * @param rows - The rows.
 * @returns The rows keyed by id.
 */
function byId<T extends { id: string }>(rows: T[]): Record<string, T> {
	return Object.fromEntries(rows.map((r) => [r.id, r]));
}

/**
 * Reads the rules features a character has.
 *
 * Side effect: reads the content tables.
 *
 * @param owner - The character's species, lineage and background.
 * @param classes - Their classes.
 * @param strict - For a save that uses the numbers: a failed read stops it, instead of saving hit points without Dwarven Toughness.
 * @returns The features; none when the content can't be read, so the sheet still opens with the numbers it has.
 * @throws When the content can't be read and strict is set.
 */
export async function loadRuleFeatures(owner: FeatureOwner, classes: OwnedClass[], strict = false): Promise<RuleFeature[]> {
	try {
		const [classRows, subclassRows, races, backgrounds] = await Promise.all([
			getByIds<ContentClass>("contentClasses", classes.map((c) => c.classId)),
			getByIds<ContentSubclass>("contentSubclasses", classes.flatMap((c) => c.subclassId ?? [])),
			getByIds<ContentRace>("contentRaces", [owner.raceId, owner.subraceId].flatMap((id) => id ?? [])),
			getByIds<ContentBackground>("contentBackgrounds", owner.backgroundId ? [owner.backgroundId] : []),
		]);
		const progressions = byId<{ id: string; progression: string | null }>([...classRows, ...subclassRows]);
		const otherIds = [...races, ...backgrounds].flatMap((r) => jsonList(r.featureIds));
		const ids = new Set(otherIds);
		for (const c of classes) for (const source of [c.classId, c.subclassId]) for (const id of featuresUpTo((source && progressions[source]?.progression) || null, c.level).keys()) ids.add(id);
		const [rows, feats] = await Promise.all([getByIds<ContentFeature>("contentFeatures", [...ids]), backgrounds.length ? getFeats<ContentFeature>() : []]);
		return ruleFeaturesOf({ classes, progressions, otherIds, features: byId(rows), feats });
	} catch (e) {
		if (strict) throw e;
		return [];
	}
}

/**
 * The same features from content the builder or Level up already holds, for their previews.
 *
 * @param owner - The character's or draft's species, lineage and background.
 * @param classes - The classes, at the levels to preview.
 * @param content - The builder content.
 * @returns The features.
 */
export function ruleFeaturesFrom(owner: FeatureOwner, classes: OwnedClass[], content: Pick<BuilderContent, "classes" | "subclasses" | "races" | "backgrounds" | "features" | "feats" | "backgroundFeats">): RuleFeature[] {
	const others = [content.races.find((r) => r.id === owner.raceId), content.races.find((r) => r.id === owner.subraceId), content.backgrounds.find((b) => b.id === owner.backgroundId)];
	return ruleFeaturesOf({
		classes,
		progressions: byId<{ id: string; progression: string | null }>([...content.classes, ...content.subclasses]),
		otherIds: others.flatMap((r) => jsonList(r?.featureIds)),
		features: content.features,
		feats: content.backgroundFeats ?? content.feats,
	});
}
