/**
 * The Notes pane's Features & Traits list (docs/UI_DESIGN.md, "Notes pane"):
 * built from content each time (class and subclass features up to the class's
 * level, species traits, background features and feats) plus the character's
 * custom features, with the player's changes applied (pin, hide, own text,
 * tracked uses). Pure functions, no side effects.
 */

import type { CharacterFeature, FeatureOverride } from "../types/character";
import type { ResourceGrantEffect } from "../types/mechanicalEffects";

/** One feature as the content gives it. */
export interface FeatureText {
	name: string;
	description: string | null;
}

/** One of the character's classes with what its features need. */
export interface FeatureClassSource {
	/** Class content id. */
	classId: string;
	name: string;
	level: number;
	/** Multiclass order (0 = first). */
	order: number;
	/** The class's progression JSON ([{level, featureId}]). */
	progression: string;
	/** The subclass's name, or null when none is chosen. */
	subclassName: string | null;
	/** The subclass's progression JSON, or null. */
	subclassProgression: string | null;
}

/** Everything the list is built from. */
export interface FeatureSources {
	classes: FeatureClassSource[];
	/** The species name and its trait feature ids, or null. */
	species: { name: string; featureIds: string[] } | null;
	/** The background name and its feature ids (feat, ability scores), or null. */
	background: { name: string; featureIds: string[] } | null;
	/** Content feature rows by id. */
	features: Record<string, FeatureText>;
	/** The character's custom features ("manual" rows). */
	custom: CharacterFeature[];
	/**
	 * Feature rows saved on the character from other sources (feats taken at
	 * level up, and the like). Rows matching a feature already listed from
	 * content are left out; the rest join the background & feats group.
	 */
	saved?: CharacterFeature[];
}

/** One row of the list. */
export interface FeatureRow {
	/** Stable key for overrides: the content feature id, or "custom:<row id>". */
	key: string;
	name: string;
	/** The text shown: the player's own wording, or the rules text. */
	text: string;
	/** The one-line summary under the name. */
	summary: string;
	/** Level gained, or null (species, background, custom). */
	level: number | null;
	/** "Oath" and the like for subclass features, or null. */
	badge: string | null;
	/** The text is the player's own wording. */
	edited: boolean;
	pinned: boolean;
	hidden: boolean;
	/** Tracked uses, or null. */
	uses: FeatureOverride["uses"] | null;
	/** The characterFeatures row id, for custom features. */
	customId: string | null;
	/** The characterFeatures row id of a feat the player added (from the Compendium), so it can be removed. */
	removableId?: string | null;
}

/** A group of rows under one header. */
export interface FeatureGroup {
	id: string;
	/** "Paladin · Oath of Devotion", "Mountain Dwarf", … */
	title: string;
	/** The header chip: "CLASS 6", "SPECIES", "BACKGROUND & FEATS", "CUSTOM", "PINNED". */
	kind: string;
	rows: FeatureRow[];
}

/** Custom features keep the source the player typed here (characterFeatures.chosenOptions). */
export interface CustomFeatureOptions {
	customSource?: string;
}

/** Species traits that are stats rather than features (shown elsewhere on the sheet). */
const STAT_TRAITS = /^(size|speed|creature type)$/i;

/**
 * The resource key of a feature's tracked uses.
 *
 * @param key - The feature's key.
 * @returns The key of its pool in classResources.
 */
export function featureResourceKey(key: string): string {
	return `feature:${key}`;
}

/**
 * Resource effects for every feature with tracked uses, so the pools show in
 * Resources and come back on rests like any other resource.
 *
 * @param overrides - The character's feature overrides.
 * @returns One ResourceGrant effect per tracked feature.
 */
export function trackedUseEffects(overrides: Record<string, FeatureOverride> | undefined): ResourceGrantEffect[] {
	return Object.entries(overrides ?? {})
		.filter(([, o]) => o.uses && o.uses.max > 0)
		.map(([key, o]) => ({
			type: "ResourceGrant" as const,
			id: featureResourceKey(key),
			resourceKey: featureResourceKey(key),
			displayName: o.uses!.name,
			maxFormula: String(o.uses!.max),
			resetOn: o.uses!.resetOn,
		}));
}

/**
 * The first sentence of a text, for a row's summary line.
 *
 * @param text - The text.
 * @param max - The most characters to keep.
 * @returns The sentence, cut with "…" when longer than max; "" for no text.
 */
export function firstSentence(text: string | null | undefined, max = 80): string {
	const clean = (text ?? "").replace(/[#*_]/g, "").replace(/\s+/g, " ").trim();
	const sentence = clean.match(/^.*?[.!?](\s|$)/)?.[0].trim() ?? clean;
	return sentence.length > max ? `${sentence.slice(0, max - 1).trimEnd()}…` : sentence;
}

/**
 * The badge for a subclass's features: the first word of its name ("Oath of
 * Devotion" gives "Oath", "Champion" gives "Champion").
 *
 * @param subclassName - The subclass name.
 * @returns The badge text.
 */
export function subclassBadge(subclassName: string): string {
	return subclassName.trim().split(/\s+/)[0] ?? subclassName;
}

/**
 * The features a progression grants up to a level, each at the first level it's gained.
 *
 * @param progression - Progression JSON ([{level, featureId}]); invalid text gives none.
 * @param level - The class level.
 * @returns Feature id → level gained.
 */
export function featuresUpTo(progression: string | null, level: number): Map<string, number> {
	const out = new Map<string, number>();
	let entries: unknown;
	try {
		entries = progression ? JSON.parse(progression) : [];
	} catch {
		return out;
	}
	if (!Array.isArray(entries)) return out;
	for (const e of entries as { level?: unknown; featureId?: unknown }[]) {
		if (typeof e?.level !== "number" || typeof e?.featureId !== "string" || e.level > level) continue;
		const seen = out.get(e.featureId);
		if (seen === undefined || e.level < seen) out.set(e.featureId, e.level);
	}
	return out;
}

/**
 * The species traits that belong in Features & Traits: every trait except
 * size, speed and creature type, which are stats.
 *
 * @param featureIds - The species row's featureIds JSON.
 * @param features - Content feature rows by id.
 * @returns The trait ids, in content order.
 */
export function speciesTraitIds(featureIds: string | null, features: Record<string, FeatureText>): string[] {
	let ids: unknown;
	try {
		ids = featureIds ? JSON.parse(featureIds) : [];
	} catch {
		return [];
	}
	if (!Array.isArray(ids)) return [];
	return ids.filter((id): id is string => typeof id === "string" && !STAT_TRAITS.test(features[id]?.name ?? ""));
}

/**
 * What was picked for each content feature (an Ability Score Improvement's
 * scores, the Fighting Style feat, the weapons mastered, the background bonus),
 * from saved rows whose chosenOptions name the feature (`via`) and a summary.
 *
 * @param saved - Feature rows saved on the character.
 * @returns Content feature id → "Level 4: +2 Strength" lines, in level order.
 */
export function choiceNotes(saved: CharacterFeature[]): Map<string, string[]> {
	const out = new Map<string, { level: number; text: string }[]>();
	for (const f of saved) {
		const options = f.chosenOptions as { via?: unknown; summary?: unknown } | null;
		if (!options || typeof options.via !== "string" || typeof options.summary !== "string" || !options.summary) continue;
		const list = out.get(options.via) ?? [];
		list.push({ level: f.grantedAtLevel ?? 0, text: f.grantedAtLevel && f.grantSource !== "background" ? `Level ${f.grantedAtLevel}: ${options.summary}` : options.summary });
		out.set(options.via, list);
	}
	return new Map([...out].map(([id, list]) => [id, list.sort((a, b) => a.level - b.level).map((l) => l.text)]));
}

/**
 * Builds the Features & Traits groups: a Pinned group first (when anything is
 * pinned), then one group per class (subclass merged in, newest level first),
 * the species, the background and feats (with feature rows saved on the
 * character that content doesn't already list), then custom features. Hidden rows are
 * left out unless asked for.
 *
 * @param sources - What the list is built from.
 * @param overrides - The character's feature overrides.
 * @param showHidden - Include hidden rows (marked hidden) instead of leaving them out.
 * @returns The groups (empty ones dropped) and how many rows are hidden.
 */
export function buildFeatureGroups(
	sources: FeatureSources,
	overrides: Record<string, FeatureOverride> | undefined,
	showHidden = false,
): { groups: FeatureGroup[]; hiddenCount: number } {
	const all = overrides ?? {};
	const chosen = choiceNotes(sources.saved ?? []);
	/**
	 * Makes a row with its override applied.
	 *
	 * @param key - The feature key.
	 * @param name - Its name.
	 * @param rules - Its rules text.
	 * @param level - Level gained, or null.
	 * @param badge - Its badge, or null.
	 * @param customId - The custom row id, or null.
	 * @param summaryPrefix - Text put before the summary (a custom feature's source), or null.
	 * @returns The row.
	 */
	const row = (
		key: string,
		name: string,
		rules: string | null,
		level: number | null,
		badge: string | null,
		customId: string | null = null,
		summaryPrefix: string | null = null,
	): FeatureRow => {
		const o = all[key] ?? {};
		const edited = typeof o.text === "string";
		const picks = chosen.get(key);
		const pickText = picks ? `Chosen: ${picks.join("; ")}` : null;
		const text = edited ? o.text! : [rules ?? "", pickText].filter(Boolean).join("\n\n");
		const sentence = firstSentence(edited ? text : rules ?? "");
		return {
			key,
			name,
			text,
			summary: [summaryPrefix, pickText, sentence].filter(Boolean).join(" · "),
			level,
			badge,
			edited,
			pinned: !!o.pinned,
			hidden: !!o.hidden,
			uses: o.uses && o.uses.max > 0 ? o.uses : null,
			customId,
		};
	};

	const groups: FeatureGroup[] = [];
	/** The rows of each class's group, for the picks added to them below. */
	const classGroups = new Map<string, FeatureRow[]>();
	for (const c of [...sources.classes].sort((a, b) => a.order - b.order)) {
		const rows: FeatureRow[] = [];
		for (const [id, level] of featuresUpTo(c.progression, c.level)) {
			const f = sources.features[id];
			if (f) rows.push(row(id, f.name, f.description, level, null));
		}
		if (c.subclassName) {
			const badge = subclassBadge(c.subclassName);
			for (const [id, level] of featuresUpTo(c.subclassProgression, c.level)) {
				const f = sources.features[id];
				if (f) rows.push(row(id, f.name, f.description, level, badge));
			}
		}
		classGroups.set(c.classId, rows);
		groups.push({
			id: `class-${c.classId}`,
			title: c.subclassName ? `${c.name} · ${c.subclassName}` : c.name,
			kind: `CLASS ${c.level}`,
			rows,
		});
	}
	if (sources.species) {
		const rows = sources.species.featureIds
			.filter((id) => sources.features[id])
			.map((id) => row(id, sources.features[id].name, sources.features[id].description, null, null));
		groups.push({ id: "species", title: sources.species.name, kind: "SPECIES", rows });
	}
	const listed = new Set(groups.flatMap((g) => g.rows.map((r) => r.key)));
	if (sources.background) for (const id of sources.background.featureIds) listed.add(id);
	const own = (sources.saved ?? [])
		.filter((f) => f.grantSource !== "manual" && !listed.has(f.grantedById ?? f.sourceContentId ?? ""))
		.map((f) => ({
			// What was picked for a class's level ("Fighter skills") belongs with that class: the choice's key starts with its id.
			// A picked feat stays with the feats.
			classId: f.grantSource === "feat" ? undefined : [...classGroups.keys()].find((id) => String((f.chosenOptions as { slotKey?: unknown } | null)?.slotKey ?? "").startsWith(`${id}:`)),
			...row(`saved:${f.id}`, f.snapshot?.name ?? f.name, f.description ?? f.snapshot?.text ?? null, f.grantedAtLevel, null),
			// Feats the player added can be removed; class and background grants can only be hidden.
			removableId: f.grantSource === "feat" && !f.isAutomatic ? f.id : null,
		}));
	const saved = own.flatMap(({ classId, ...r }) => {
		if (classId === undefined) return [r];
		classGroups.get(classId)!.push(r);
		return [];
	});
	for (const rows of classGroups.values()) rows.sort((a, b) => (b.level ?? 0) - (a.level ?? 0) || a.name.localeCompare(b.name));
	if (sources.background || saved.length) {
		const rows = (sources.background?.featureIds ?? [])
			.filter((id) => sources.features[id])
			.map((id) => row(id, sources.features[id].name, sources.features[id].description, null, null));
		const feat = rows.find((r) => !/ability scores?/i.test(r.name));
		const name = sources.background?.name ?? "Feats";
		groups.push({
			id: "background",
			title: feat ? `${name} · ${feat.name}` : name,
			kind: "BACKGROUND & FEATS",
			rows: [...rows, ...saved],
		});
	}
	groups.push({
		id: "custom",
		title: "Custom",
		kind: "CUSTOM",
		rows: sources.custom.map((f) =>
			row(`custom:${f.id}`, f.name, f.description, null, null, f.id, (f.chosenOptions as CustomFeatureOptions | null)?.customSource?.trim() || null),
		),
	});

	let hiddenCount = 0;
	const pinned: FeatureRow[] = [];
	const visible = groups.map((g) => ({
		...g,
		rows: g.rows.filter((r) => {
			if (r.hidden) {
				hiddenCount += 1;
				if (!showHidden) return false;
			}
			if (r.pinned) {
				pinned.push(r);
				return false;
			}
			return true;
		}),
	}));
	const out = [...(pinned.length ? [{ id: "pinned", title: "Pinned", kind: "PINNED", rows: pinned }] : []), ...visible];
	return { groups: out.filter((g) => g.rows.length > 0), hiddenCount };
}

/**
 * Changes one feature's override, dropping it when nothing is left.
 *
 * @param overrides - The current overrides.
 * @param key - The feature key.
 * @param change - Fields to set; undefined clears a field.
 * @returns The new overrides.
 */
export function setFeatureOverride(
	overrides: Record<string, FeatureOverride> | undefined,
	key: string,
	change: Partial<Record<keyof FeatureOverride, FeatureOverride[keyof FeatureOverride] | undefined>>,
): Record<string, FeatureOverride> {
	const merged: Record<string, unknown> = { ...(overrides?.[key] ?? {}), ...change };
	for (const k of Object.keys(merged)) if (merged[k] === undefined || merged[k] === false) delete merged[k];
	const next = { ...(overrides ?? {}) };
	if (Object.keys(merged).length) next[key] = merged as FeatureOverride;
	else delete next[key];
	return next;
}
