/**
 * The Stats pane's numbers (docs/UI_DESIGN.md, "Stats pane"): proficiency
 * bonus, ability checks and saves, and the skill, tool and custom skill rows
 * with their breakdowns, order and settings.
 *
 * A skill row starts from the standard skill (its usual ability, proficiency
 * from features) and a {@link SkillEntry} can change it: a changed-in-place
 * skill, a copy that uses another ability, a tool, or a custom skill.
 *
 * Pure functions over the character's data and the content rows it uses.
 */

import type { AbilityScores, NumberOverrides, ProficiencyChoice, SkillEntry, SkillOrder } from "../types/character";
import { ABILITY_KEYS } from "../types/character";
import type { ContentBackground, ContentClass, ContentItem } from "../types/content";
import type { AbilityKey } from "../types/mechanicalEffects";
import { SKILLS, abilityModifier, characterProficiency, proficiencyBonus } from "./abilities";
import { numberKeys, withHandSet } from "./byHand";
import type { ResolvedEffects, ResolvedProficiency } from "./mechanicalEffects";
import { sumParts, type BonusPart } from "./rolls";
import { ABILITY_NAMES, featureParts, sourceLabel, type Breakdown } from "./sheetStats";

/** Display names of the 18 standard skills, by skill key. */
export const SKILL_NAMES: Record<string, string> = {
	acrobatics: "Acrobatics",
	animalHandling: "Animal Handling",
	arcana: "Arcana",
	athletics: "Athletics",
	deception: "Deception",
	history: "History",
	insight: "Insight",
	intimidation: "Intimidation",
	investigation: "Investigation",
	medicine: "Medicine",
	nature: "Nature",
	perception: "Perception",
	performance: "Performance",
	persuasion: "Persuasion",
	religion: "Religion",
	sleightOfHand: "Sleight of Hand",
	stealth: "Stealth",
	survival: "Survival",
};

/** Item types (contentItems.type) that make a row in the Tools section. */
const TOOL_TYPES = new Set(["tools", "tool", "gaming-set", "musical-instrument", "artisans-tools"]);

/** One row in the Skills, Tools or Custom skills section. */
export interface SkillRow {
	/** Entry id for copies, tools and custom skills; the skill key for a standard skill. */
	id: string;
	kind: SkillEntry["kind"];
	/** Standard skill key or tool item id; null for a custom skill. */
	baseKey: string | null;
	name: string;
	ability: AbilityKey;
	/** The usual ability (a skill's standard one, a tool's from its rules text). */
	defaultAbility: AbilityKey;
	/** A filled badge: the ability differs from the usual one. */
	abilityChanged: boolean;
	/** The proficiency in effect. */
	proficiency: ProficiencyChoice;
	/** What the character's features give, before any hand-set value. */
	featureProficiency: ProficiencyChoice;
	/** A copy of another row that uses a different ability. */
	isCopy: boolean;
	/** What it's used for: a custom skill's own text, else null (the content row has it). */
	description: string | null;
	breakdown: Breakdown;
}

/**
 * Turns a skill key into its contentSkills id ("animalHandling" → "animal-handling").
 *
 * @param skill - Skill key.
 * @returns The Open5e skill key.
 */
export function contentSkillId(skill: string): string {
	return skill.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

/**
 * The proficiency bonus with how it's figured: +2, plus 1 at levels 5, 9, 13 and 17.
 *
 * @param level - Character level.
 * @param byHand - The numbers set by hand.
 * @returns The bonus and one part naming the level.
 */
export function proficiencyBreakdown(level: number, byHand: NumberOverrides): Breakdown {
	const total = proficiencyBonus(level);
	return withHandSet({ total, parts: [{ label: `Character level ${level}`, amount: total }] }, numberKeys.proficiencyBonus, byHand);
}

/**
 * The proficiency a feature list gives for a key.
 *
 * @param resolved - Resolved feature effects.
 * @param category - "skill", "tool" or "savingThrow".
 * @param keys - Keys to match (compared case-insensitively).
 * @param inText - Also match a proficiency whose key is text containing one of the keys
 *   (a background's tool line, "Calligrapher's Supplies").
 * @returns The best level found, or "none".
 */
export function featureProficiency(resolved: Pick<ResolvedEffects, "proficiencies">, category: string, keys: string[], inText = false): ProficiencyChoice {
	return bestProficiency(resolved, category, keys, inText)?.level ?? "none";
}

/**
 * The best proficiency for a key, with what gives it. Takes the same values as {@link featureProficiency}.
 *
 * @param resolved - Resolved feature effects.
 * @param category - "skill", "tool" or "savingThrow".
 * @param keys - Keys to match (compared case-insensitively).
 * @param inText - Also match a proficiency whose key is text containing one of the keys.
 * @returns The proficiency, or null when nothing gives one.
 */
function bestProficiency(resolved: Pick<ResolvedEffects, "proficiencies">, category: string, keys: string[], inText = false): ResolvedProficiency | null {
	const wanted = keys.map((k) => k.toLowerCase());
	const rank: Record<ProficiencyChoice, number> = { none: 0, half: 1, full: 2, expertise: 3 };
	let best: ResolvedProficiency | null = null;
	for (const p of resolved.proficiencies) {
		if (p.category !== category) continue;
		const key = p.key.toLowerCase();
		const hit = wanted.includes(key) || (inText && wanted.some((w) => w.length > 2 && key.includes(w)));
		if (hit && rank[p.level] > rank[best?.level ?? "none"]) best = p;
	}
	return best;
}

/**
 * Reads a JSON list of strings from a content column.
 *
 * @param raw - The column's text.
 * @returns The strings; empty when missing or not a list.
 */
function stringList(raw: string | null | undefined): string[] {
	try {
		const parsed: unknown = raw ? JSON.parse(raw) : [];
		return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
	} catch {
		return [];
	}
}

/**
 * The proficiencies a character's content gives before any feature: the first
 * class's saving throws (2024 multiclassing grants saves only from the first
 * class) and the background's skills and tool. Class skill choices
 * are feature rows, or skill settings on characters made before those rows existed.
 *
 * @param firstClass - The character's first class row, or null.
 * @param background - The background row, or null.
 * @returns Full proficiencies: saves by ability key, skills by skill key, the tool line as written.
 */
export function contentProficiencies(firstClass: ContentClass | null, background: ContentBackground | null): ResolvedProficiency[] {
	const out: ResolvedProficiency[] = [];
	const byClass = firstClass?.name ? { from: firstClass.name } : {};
	const byBackground = background?.name ? { from: background.name } : {};
	for (const name of stringList(firstClass?.savingThrowProficiencies)) {
		const ability = ABILITY_KEYS.find((k) => ABILITY_NAMES[k].toLowerCase() === name.toLowerCase() || k === name.toUpperCase());
		if (ability) out.push({ key: ability, category: "savingThrow", level: "full", ...byClass });
	}
	const skillText = stringList(background?.skillProficiencies).join(" ").toLowerCase();
	for (const [key, name] of Object.entries(SKILL_NAMES)) {
		if (skillText.includes(name.toLowerCase())) out.push({ key, category: "skill", level: "full", ...byBackground });
	}
	for (const line of stringList(background?.toolProficiencies)) {
		if (!/^choose/i.test(line.trim())) out.push({ key: line.trim(), category: "tool", level: "full", ...byBackground });
	}
	return out;
}

/**
 * Feature effects with the content proficiencies added (see {@link contentProficiencies}).
 *
 * @param resolved - Resolved feature effects.
 * @param firstClass - The character's first class row, or null.
 * @param background - The background row, or null.
 * @returns A copy of the effects with the extra proficiencies.
 */
export function withContentProficiencies(
	resolved: ResolvedEffects,
	firstClass: ContentClass | null,
	background: ContentBackground | null,
): ResolvedEffects {
	const extra = contentProficiencies(firstClass, background);
	return extra.length ? { ...resolved, proficiencies: [...resolved.proficiencies, ...extra] } : resolved;
}

/** The proficiency bonus multiplier for each level. */
const MULTIPLIER: Record<ProficiencyChoice, number> = { none: 0, half: 0.5, full: 1, expertise: 2 };

/** The breakdown label for each proficiency level. */
const PROF_LABEL: Record<ProficiencyChoice, string> = {
	none: "Not proficient",
	half: "Half proficiency",
	full: "Proficiency",
	expertise: "Expertise",
};

/**
 * A check bonus: ability modifier, proficiency part (rounded down) and flat bonuses.
 *
 * @param ability - Ability used.
 * @param prof - Proficiency level.
 * @param scores - Effective ability scores.
 * @param proficiency - The proficiency bonus.
 * @param flat - Lines for the feature bonuses to add.
 * @param giver - What gives the proficiency: a feature, class or background, "hand" for the player, or null when unknown.
 * @returns The bonus and its parts.
 */
function checkWith(ability: AbilityKey, prof: ProficiencyChoice, scores: AbilityScores, proficiency: number, flat: BonusPart[] = [], giver: ResolvedProficiency | "hand" | null = null): Breakdown {
	const parts: BonusPart[] = [{ label: `${ABILITY_NAMES[ability]} modifier`, amount: abilityModifier(scores[ability]) }];
	if (prof !== "none") {
		const source = giver === "hand" ? undefined : giver?.source;
		const by = giver === "hand" ? "set by hand" : source ? sourceLabel(source) : giver?.from;
		parts.push({ label: by ? `${PROF_LABEL[prof]}: ${by}` : PROF_LABEL[prof], amount: Math.floor(proficiency * MULTIPLIER[prof]), ...(source ? { source } : {}) });
	}
	parts.push(...flat);
	return { total: sumParts(parts), parts };
}

/**
 * An ability check bonus (the MOD half of an ability's capsule). Set by hand it
 * changes this check only; skills follow the ability score.
 *
 * @param ability - The ability.
 * @param scores - Effective ability scores.
 * @param resolved - Resolved effects (bonuses to every ability check, numbers set by hand).
 * @returns The bonus and its parts.
 */
export function abilityCheckBreakdown(ability: AbilityKey, scores: AbilityScores, resolved: ResolvedEffects): Breakdown {
	return withHandSet(checkWith(ability, "none", scores, 0, checkBonuses(resolved)), numberKeys.check(ability), resolved.byHand);
}

/**
 * The lines for what adds to every ability check, such as a Luckstone.
 *
 * @param resolved - Resolved effects.
 * @returns The lines; none when nothing does.
 */
function checkBonuses(resolved: ResolvedEffects): BonusPart[] {
	return featureParts(resolved, ["flat:abilityCheck"], resolved.flatBonuses.abilityCheck);
}

/**
 * A saving throw bonus (the SAV half of an ability's capsule).
 *
 * @param ability - The ability.
 * @param scores - Effective ability scores.
 * @param level - Character level.
 * @param resolved - Resolved feature effects (save proficiencies, bonuses to all saves).
 * @returns The bonus, its parts, and whether the save is proficient.
 */
export function saveBreakdown(
	ability: AbilityKey,
	scores: AbilityScores,
	level: number,
	resolved: ResolvedEffects,
): Breakdown & { proficient: boolean } {
	const giver = bestProficiency(resolved, "savingThrow", [ability]);
	const prof = giver?.level ?? "none";
	const all = featureParts(resolved, ["flat:savingThrowAll", `save:${ability}`], resolved.flatBonuses.savingThrowAll + (resolved.flatBonuses.perSave[ability] ?? 0));
	const save = checkWith(ability, prof, scores, characterProficiency(level, resolved.byHand), all, giver);
	return { ...withHandSet(save, numberKeys.save(ability), resolved.byHand), proficient: prof !== "none" };
}

/**
 * A standard skill's bonus as the Character pane uses it (passive scores):
 * its changed-in-place entry applies, copies don't.
 *
 * @param skill - Skill key ("perception").
 * @param scores - Effective ability scores.
 * @param level - Character level.
 * @param resolved - Resolved feature effects.
 * @param entries - The character's skill entries.
 * @returns The bonus and its parts.
 */
export function skillBreakdown(
	skill: string,
	scores: AbilityScores,
	level: number,
	resolved: ResolvedEffects,
	entries: readonly SkillEntry[],
): Breakdown {
	const row = standardRow(skill, entries.find((e) => e.kind === "skill" && e.id === skill), scores, level, resolved);
	return row.breakdown;
}

/**
 * Builds one standard skill row, or a copy of one.
 *
 * @param skill - Skill key.
 * @param entry - The changed-in-place entry or the copy's entry, if any.
 * @param scores - Effective ability scores.
 * @param level - Character level.
 * @param resolved - Resolved feature effects.
 * @returns The row.
 */
function standardRow(
	skill: string,
	entry: SkillEntry | undefined,
	scores: AbilityScores,
	level: number,
	resolved: ResolvedEffects,
): SkillRow {
	const defaultAbility = SKILLS[skill] ?? "STR";
	const ability = entry?.ability ?? defaultAbility;
	const giver = bestProficiency(resolved, "skill", [skill]);
	const featureProf = giver?.level ?? "none";
	const proficiency = entry?.proficiency ?? featureProf;
	const flat = featureParts(resolved, ["flat:abilityCheck", "flat:skillCheck", `skill:${skill}`], resolved.flatBonuses.abilityCheck + resolved.flatBonuses.skillCheck + (resolved.flatBonuses.perSkill[skill] ?? 0));
	return {
		id: entry?.id ?? skill,
		kind: "skill",
		baseKey: skill,
		name: SKILL_NAMES[skill] ?? skill,
		ability,
		defaultAbility,
		abilityChanged: ability !== defaultAbility,
		proficiency,
		featureProficiency: featureProf,
		isCopy: !!entry && entry.id !== skill,
		description: null,
		breakdown: withHandSet(checkWith(ability, proficiency, scores, characterProficiency(level, resolved.byHand), flat, entry?.proficiency ? "hand" : giver), numberKeys.skill(entry?.id ?? skill), resolved.byHand),
	};
}

/**
 * Reads a tool's usual ability from its rules text ("Ability: Strength.").
 *
 * @param description - The tool's rules text, or null.
 * @returns The ability, or INT when the text names none.
 */
export function toolAbility(description: string | null): AbilityKey {
	const match = description?.match(/Ability:\s*(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)/i);
	if (!match) return "INT";
	const name = match[1].toLowerCase();
	return ABILITY_KEYS.find((k) => ABILITY_NAMES[k].toLowerCase() === name) ?? "INT";
}

/**
 * Tells whether an item makes a Tools row.
 *
 * @param item - The item.
 * @returns True for tools, gaming sets and instruments.
 */
export function isTool(item: ContentItem): boolean {
	return TOOL_TYPES.has((item.type ?? "").toLowerCase());
}

/** Everything the row builders need about the character. */
export interface SkillContext {
	scores: AbilityScores;
	level: number;
	resolved: ResolvedEffects;
	entries: readonly SkillEntry[];
}

/**
 * The 18 standard skills plus any copies, each row with its breakdown.
 *
 * @param ctx - The character's scores, level, effects and skill entries.
 * @returns The rows, standard skills first then copies, unsorted.
 */
export function skillRows(ctx: SkillContext): SkillRow[] {
	const { scores, level, resolved, entries } = ctx;
	const rows = Object.keys(SKILLS).map((skill) =>
		standardRow(skill, entries.find((e) => e.kind === "skill" && e.id === skill), scores, level, resolved),
	);
	for (const e of entries) {
		if (e.kind === "skill" && e.baseKey && e.id !== e.baseKey && SKILLS[e.baseKey]) {
			rows.push(standardRow(e.baseKey, e, scores, level, resolved));
		}
	}
	return rows;
}

/**
 * An item's name without the price some tools have in it ("Smith's Tools (20 GP)" → "Smith's Tools").
 *
 * @param name - The item's name.
 * @returns The name.
 */
export function withoutPrice(name: string): string {
	return name.replace(/\s*\(\d+ [CSEGP]P\)$/i, "");
}

/**
 * What tells tools apart: the name a proficiency is saved under, so the same tool from two sources is one.
 *
 * @param tool - The tool's item.
 * @returns The name without its price, in lower case.
 */
export function toolKey(tool: { name: string }): string {
	return withoutPrice(tool.name).toLowerCase();
}

/**
 * One row per distinct tool the character carries, plus copies of tool rows.
 *
 * @param ctx - The character's scores, level, effects and skill entries.
 * @param tools - Tool item rows in the inventory (duplicates are fine).
 * @returns The rows, unsorted.
 */
export function toolRows(ctx: SkillContext, tools: ContentItem[]): SkillRow[] {
	const { scores, level, resolved, entries } = ctx;
	const seen = new Set<string>();
	const rows: SkillRow[] = [];
	/**
	 * One tool's row.
	 *
	 * @param item - The tool.
	 * @param entry - The player's settings for it, if any.
	 * @returns The row.
	 */
	const build = (item: ContentItem, entry: SkillEntry | undefined): SkillRow => {
		const defaultAbility = toolAbility(item.description);
		const ability = entry?.ability ?? defaultAbility;
		const giver = bestProficiency(resolved, "tool", [item.id, item.name, withoutPrice(item.name)], true);
		const featureProf = giver?.level ?? "none";
		const proficiency = entry?.proficiency ?? featureProf;
		return {
			id: entry?.id ?? item.id,
			kind: "tool",
			baseKey: item.id,
			name: item.name,
			ability,
			defaultAbility,
			abilityChanged: ability !== defaultAbility,
			proficiency,
			featureProficiency: featureProf,
			isCopy: !!entry && entry.id !== item.id,
			description: null,
			breakdown: withHandSet(checkWith(ability, proficiency, scores, characterProficiency(level, resolved.byHand), checkBonuses(resolved), entry?.proficiency ? "hand" : giver), numberKeys.skill(entry?.id ?? item.id), resolved.byHand),
		};
	};
	for (const item of tools) {
		if (seen.has(item.id)) continue;
		seen.add(item.id);
		rows.push(build(item, entries.find((e) => e.kind === "tool" && e.id === item.id)));
		for (const e of entries) {
			if (e.kind === "tool" && e.baseKey === item.id && e.id !== item.id) rows.push(build(item, e));
		}
	}
	return rows;
}

/**
 * The character's custom skills.
 *
 * @param ctx - The character's scores, level, effects and skill entries.
 * @returns The rows, unsorted.
 */
export function customRows(ctx: SkillContext): SkillRow[] {
	const { scores, level, resolved, entries } = ctx;
	return entries
		.filter((e) => e.kind === "custom")
		.map((e) => {
			const proficiency = e.proficiency ?? "none";
			return {
				id: e.id,
				kind: "custom" as const,
				baseKey: null,
				name: e.name ?? "Custom skill",
				ability: e.ability,
				defaultAbility: e.ability,
				abilityChanged: false,
				proficiency,
				featureProficiency: "none" as const,
				isCopy: false,
				description: e.description,
				breakdown: withHandSet(checkWith(e.ability, proficiency, scores, characterProficiency(level, resolved.byHand), checkBonuses(resolved), "hand"), numberKeys.skill(e.id), resolved.byHand),
			};
		});
}

/** A group of rows under one ability (By ability order). */
export interface SkillGroup {
	/** The ability, or null for the single A–Z group. */
	ability: AbilityKey | null;
	rows: SkillRow[];
}

/**
 * Sorts rows A–Z (copies next to their original, ordered by ability), or
 * groups them by ability (STR first), each group A–Z.
 *
 * @param rows - Rows to order.
 * @param order - "alphabetical" or "byAbility".
 * @returns One group with ability null (A–Z), or one group per ability that has rows.
 */
export function orderSkillRows(rows: SkillRow[], order: SkillOrder): SkillGroup[] {
	/**
	 * Puts rows in order of their names.
	 *
	 * @param a - A row.
	 * @param b - Another row.
	 * @returns Below 0 when a comes first.
	 */
	const byName = (a: SkillRow, b: SkillRow) =>
		a.name.localeCompare(b.name) || Number(a.isCopy) - Number(b.isCopy) || ABILITY_KEYS.indexOf(a.ability) - ABILITY_KEYS.indexOf(b.ability);
	if (order === "alphabetical") return [{ ability: null, rows: [...rows].sort(byName) }];
	return ABILITY_KEYS.map((ability) => ({ ability, rows: rows.filter((r) => r.ability === ability).sort(byName) })).filter(
		(g) => g.rows.length > 0,
	);
}

/** What the skill settings popup saves. */
export interface SkillSettingsChange {
	proficiency: ProficiencyChoice;
	ability: AbilityKey;
	/** When the ability changes on a skill or tool: keep the row and add a copy, or move the row. */
	mode: "copy" | "move";
}

/**
 * Applies the skill settings popup to the entries.
 *
 * - Same ability, or "move": the row itself changes. A standard skill or tool
 *   that ends up with its usual ability and its features' proficiency loses
 *   its entry (back to defaults). A copy moved onto the original's ability
 *   merges into the original, which takes the chosen proficiency; one moved
 *   onto another copy's ability replaces it.
 * - "copy" with a new ability: the row stays as it was and a copy with the new
 *   ability and proficiency is added (or replaces a copy with that ability).
 *   Copying onto the original's own ability does nothing.
 * - Custom skills always change in place.
 *
 * A hand-set proficiency equal to the features' one is stored as null, so it
 * follows the features if they change.
 *
 * @param entries - Current entries.
 * @param row - The row being changed.
 * @param change - The new proficiency, ability and mode.
 * @returns The new entries.
 */
export function applySkillSettings(entries: readonly SkillEntry[], row: SkillRow, change: SkillSettingsChange): SkillEntry[] {
	if (row.kind === "custom") {
		return entries.map((e) => (e.id === row.id ? { ...e, ability: change.ability, proficiency: change.proficiency } : e));
	}
	const kind = row.kind;
	const base = row.baseKey ?? row.id;
	const proficiency = change.proficiency === row.featureProficiency ? null : change.proficiency;
	const baseAbility = entries.find((e) => e.id === base)?.ability ?? row.defaultAbility;
	const copyId = `${base}@${change.ability}`;
	const copy: SkillEntry = { id: copyId, kind, baseKey: base, name: null, ability: change.ability, proficiency, description: null };

	if (change.ability !== row.ability && change.mode === "copy") {
		// The original already uses that ability: nothing to copy.
		if (change.ability === baseAbility) return [...entries];
		return [...entries.filter((e) => e.id !== copyId), copy];
	}
	if (row.isCopy) {
		const rest = entries.filter((e) => e.id !== row.id && e.id !== copyId);
		if (change.ability !== baseAbility) return [...rest, copy];
		// A copy moved onto the original's ability merges into the original, which takes the chosen proficiency.
		const others = rest.filter((e) => e.id !== base);
		if (baseAbility === row.defaultAbility && proficiency === null) return others;
		return [...others, { id: base, kind, baseKey: base, name: null, ability: baseAbility, proficiency, description: null }];
	}
	const rest = entries.filter((e) => e.id !== base && e.id !== copyId);
	if (change.ability === row.defaultAbility && proficiency === null) return rest;
	return [...rest, { id: base, kind, baseKey: base, name: null, ability: change.ability, proficiency, description: null }];
}

/** What the Add custom skill popup saves. */
export interface NewCustomSkill {
	name: string;
	ability: AbilityKey;
	proficiency: ProficiencyChoice;
	description: string;
}

/**
 * Adds a custom skill.
 *
 * @param entries - Current entries.
 * @param skill - Name, ability, proficiency and description.
 * @param id - The new entry's id.
 * @returns The new entries, or the same list when the name is blank.
 */
export function addCustomSkill(entries: readonly SkillEntry[], skill: NewCustomSkill, id: string): SkillEntry[] {
	const name = skill.name.trim();
	if (!name) return [...entries];
	return [
		...entries,
		{
			id,
			kind: "custom",
			baseKey: null,
			name,
			ability: skill.ability,
			proficiency: skill.proficiency,
			description: skill.description.trim() || null,
		},
	];
}

/**
 * Removes a copy or custom skill (standard skills and tools can't be deleted, only reset).
 *
 * @param entries - Current entries.
 * @param id - The entry id.
 * @returns The new entries.
 */
export function removeSkillEntry(entries: readonly SkillEntry[], id: string): SkillEntry[] {
	return entries.filter((e) => e.id !== id);
}
