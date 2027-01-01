/**
 * The Character Builder's reads and writes: the content it shows, the draft
 * saved on the character as it changes, and turning a finished draft into a
 * character (classes, hit points, features for every choice, inventory,
 * spells, slots and skills). Also builds the feature rows a choice saves,
 * which Level up uses too.
 */

import * as charDb from "../db/characterDb";
import { getAll, getByIds, getFeats } from "../db/contentDb";
import { shownRows } from "./shownContent";
import { featText } from "./addToCharacter";
import { ruleFeaturesFrom, type FeatureOwner } from "./ruleFeatures";
import type { Gear } from "./gear";
import { characterEffects } from "../engine/featureText";
import { countingItemEffects } from "../engine/itemEffects";
import { countingConditionEffects } from "../engine/conditionEffects";
import { countingSpellEffects } from "../engine/spellEffects";
import { grantedSpells } from "../engine/spellbook";
import { isRangedWeapon, isWeaponProficient } from "../engine/sheetStats";
import { abilityModifier, effectiveAbilityScores } from "../engine/abilities";
import { addItem, isPack, unpackPack } from "../engine/inventory";
import { numberKeys } from "../engine/byHand";
import { EMPTY_PURSE } from "../engine/money";
import { EMPTY_COMBAT } from "../engine/vitals";
import { jsonList } from "../engine/compendium";
import { withOpenChoices, type OpenChoice } from "../engine/openChoices";
import { choiceOptions, leftOpen, masteryOf, usablePick } from "./choiceOptions";
import { SKILL_NAMES, contentProficiencies, featureProficiency, toolKey, withoutPrice } from "../engine/skills";
import { featuresUpTo } from "../engine/features";
import { unmetPrerequisite, type PrerequisiteContext } from "../engine/prerequisites";
import {
	ABILITY_FULL,
	backgroundAbilities,
	coreTraits,
	hpTotal,
	levelChoices,
	itemStackSize,
	multiclassSkillSlot,
	spellbookGains,
	spellSlotsFor,
	startingHp,
	withBonuses,
	type ChoiceClass,
	type ChoiceSlot,
	preparedCount,
} from "../engine/builder";
import { classToolSlot, equipmentGroups, equipmentPlan, pickedItem, planPicks, toolLabel, type EquipmentPlan } from "../engine/startingEquipment";
import { DEFAULT_SCORES, abilitiesDone, baseScores, choiceDone, finalScores, parseDraft, scoresWithBackground, type ChoiceValue, type WizardState } from "../screens/wizard/WizardState";
import type { AbilityKey, AbilityScores, Character, CharacterClass, CharacterFeature, CharacterState, FeatureOverride, InventoryEntry, KnownSpellEntry, NumberOverrides, SkillEntry } from "../types/character";
import { resolveMechanicalEffects, type ResolvedEffects } from "../engine/mechanicalEffects";
import type { AbilityScoreBonusEffect, ProficiencyGrantEffect } from "../types/mechanicalEffects";
import type { ContentBackground, ContentClass, ContentFeature, ContentItem, ContentRace, ContentSpell, ContentSubclass } from "../types/content";
import { inTransaction } from "../db/transaction";

/** Everything the builder and Level up show, read once. */
export interface BuilderContent {
	classes: ContentClass[];
	subclasses: ContentSubclass[];
	races: ContentRace[];
	backgrounds: ContentBackground[];
	/** Every feat (contentFeatures rows typed FEAT…). */
	feats: ContentFeature[];
	/** The feats those backgrounds name, also from a source that is switched off; for their effects, not for picking. */
	backgroundFeats?: ContentFeature[];
	/** Class, subclass, species and background feature rows by id (progressions, tables, core traits). */
	features: Record<string, ContentFeature>;
	spells: ContentSpell[];
	/** Ids of the spells above whose source is switched off: loaded because the character has them, not for new picks. */
	ownedOnlySpells?: string[];
	/** The same for the items above. */
	ownedOnlyItems?: string[];
	items: ContentItem[];
	/** How many classes, species and backgrounds exist before the source switches (for empty messages). */
	totals: { classes: number; races: number; backgrounds: number };
}

/** Rows read in one query at most (SQLite's variable limit). */
const ID_CHUNK = 400;

/** Table and trait features every class has, by id suffix. */
const CLASS_SUFFIXES = ["_core-traits", "_cantrips", "_prepared-spells", "_weapon-mastery-count"];

/**
 * Reads content rows by id in chunks.
 *
 * Side effect: reads the database.
 *
 * @param ids - The feature ids.
 * @returns The rows found.
 * @throws When a read fails.
 */
async function featuresByIds(ids: string[]): Promise<ContentFeature[]> {
	const out: ContentFeature[] = [];
	for (let i = 0; i < ids.length; i += ID_CHUNK) out.push(...(await getByIds<ContentFeature>("contentFeatures", ids.slice(i, i + ID_CHUNK))));
	return out;
}

/**
 * The feature ids a progression lists.
 *
 * @param progression - Progression JSON.
 * @returns The ids.
 */
function progressionIds(progression: string | null): string[] {
	try {
		const rows = JSON.parse(progression ?? "[]") as { featureId?: unknown }[];
		return Array.isArray(rows) ? rows.map((r) => r.featureId).filter((id): id is string => typeof id === "string") : [];
	} catch {
		return [];
	}
}

/**
 * Reads what the builder and Level up need: classes, subclasses, species,
 * backgrounds, feats, spells and items from the sources switched on (plus any
 * the character already has), and the features they refer to.
 *
 * Side effect: reads the database.
 *
 * @param ownedIds - Content ids the character already has, kept even when their source is switched off.
 * @returns The content.
 * @throws When a read fails.
 */
export async function loadBuilderContent(ownedIds: readonly string[] = []): Promise<BuilderContent> {
	const [classes, subclasses, races, backgrounds, feats, spells, items] = await Promise.all([
		getAll<ContentClass>("contentClasses"),
		getAll<ContentSubclass>("contentSubclasses"),
		getAll<ContentRace>("contentRaces"),
		getAll<ContentBackground>("contentBackgrounds"),
		getFeats<ContentFeature>(),
		getAll<ContentSpell>("contentSpells"),
		getAll<ContentItem>("contentItems"),
	]);
	const owned = new Set(ownedIds);
	/**
	 * Rows from switched-on sources, plus ones the character has.
	 *
	 * @param rows - The rows.
	 * @returns The rows shown.
	 */
	const shown = <T extends { id: string; sourceId: string }>(rows: T[]): T[] => {
		const ids = new Set(shownRows(rows).map((r) => r.id));
		return rows.filter((r) => ids.has(r.id) || owned.has(r.id));
	};
	/**
	 * Ids of rows loaded only because the character has them.
	 *
	 * @param rows - The rows.
	 * @returns The ids.
	 */
	const ownedOnly = (rows: { id: string; sourceId: string }[]): string[] => {
		const switchedOn = new Set(shownRows(rows).map((r) => r.id));
		return rows.filter((r) => owned.has(r.id) && !switchedOn.has(r.id)).map((r) => r.id);
	};
	const shownClasses = shown(classes);
	const shownSubclasses = shown(subclasses);
	const shownRaces = shown(races);
	const shownBackgrounds = shown(backgrounds);
	const ids = new Set<string>();
	for (const c of shownClasses) {
		for (const id of progressionIds(c.progression)) ids.add(id);
		for (const s of CLASS_SUFFIXES) ids.add(`${c.id}${s}`);
	}
	for (const s of shownSubclasses) for (const id of progressionIds(s.progression)) ids.add(id);
	for (const r of shownRaces) for (const id of jsonList(r.featureIds)) ids.add(id);
	for (const b of shownBackgrounds) for (const id of jsonList(b.featureIds)) ids.add(id);
	const features: Record<string, ContentFeature> = {};
	for (const f of await featuresByIds([...ids])) features[f.id] = f;
	const named = new Set(shownBackgrounds.flatMap((b) => jsonList(b.featureIds)).map((id) => features[id]?.description?.trim().toLowerCase()));
	return {
		backgroundFeats: feats.filter((f) => named.has(f.name.trim().toLowerCase())),
		classes: shownClasses,
		subclasses: shownSubclasses,
		races: shownRaces,
		backgrounds: shownBackgrounds,
		feats: shown(feats),
		features,
		spells: shown(spells),
		ownedOnlySpells: ownedOnly(spells),
		ownedOnlyItems: ownedOnly(items),
		items: shown(items),
		totals: { classes: classes.length, races: races.length, backgrounds: backgrounds.length },
	};
}

/**
 * A class as `levelChoices` needs it.
 *
 * @param cls - The class row.
 * @param subclass - The subclass chosen, whose features can bring choices too.
 * @returns The choice class.
 */
export function choiceClass(cls: ContentClass, subclass?: ContentSubclass | null): ChoiceClass {
	return {
		classId: cls.id,
		progression: cls.progression,
		caster: !!cls.casterType && cls.casterType !== "NONE",
		casterType: cls.casterType,
		subclassProgression: subclass?.progression ?? null,
	};
}

/**
 * A class's core traits rows.
 *
 * @param cls - The class row.
 * @param features - Content features by id.
 * @returns The rows (Primary Ability, Saving Throw Proficiencies, …).
 */
export function traitsOf(cls: ContentClass, features: Record<string, ContentFeature>): Record<string, string> {
	return coreTraits(features[`${cls.id}_core-traits`]?.description);
}

/**
 * Every choice a draft's classes bring, from level 1 to each class's starting
 * level, without the subclass (picked on the Class step). A class starts with
 * the tools it lets the player pick (a Bard's instruments), and one added
 * after the first with its multiclass skill before those, when it grants one.
 *
 * @param state - The draft.
 * @param content - The builder content.
 * @returns The choices, first class first.
 */
export function draftChoices(state: WizardState, content: BuilderContent): ChoiceSlot[] {
	const out: ChoiceSlot[] = [];
	for (const [order, bc] of state.classes.entries()) {
		const cls = content.classes.find((c) => c.id === bc.classId);
		if (!cls) continue;
		const skill = order > 0 ? multiclassSkillSlot(cls, traitsOf(cls, content.features), Object.values(SKILL_NAMES)) : null;
		if (skill) out.push(skill);
		const tools = classToolSlot(cls, traitsOf(cls, content.features)["Tool Proficiencies"], content.items, order === 0);
		if (tools) out.push(tools);
		const subclass = content.subclasses.find((s) => s.id === bc.subclassId);
		out.push(...levelChoices(choiceClass(cls, subclass), content.features, 0, bc.level).filter((s) => s.kind !== "subclass"));
	}
	return out;
}

/**
 * A draft saved before spellbooks had their own choices, brought up to date.
 * It kept a Wizard's spells as one "spells" choice per level, all of them
 * prepared: each becomes that level's spellbook pick, and all of them the
 * prepared spells. Spellbook picks made since are left as they are.
 *
 * @param state - The draft.
 * @param content - The builder content (to know which classes keep a spellbook).
 * @returns The draft; the same one when there's nothing to move.
 */
export function withSpellbookChoices(state: WizardState, content: Pick<BuilderContent, "classes" | "features">): WizardState {
	const choices = { ...state.choices };
	let moved = false;
	// Every class loaded, not just the draft's: picks for a class taken out again come back with it.
	for (const cls of content.classes) {
		if (!spellbookGains(choiceClass(cls), content.features)) continue;
		const prefix = `${cls.id}:spells:`;
		const old = Object.keys(choices)
			.filter((key) => key.startsWith(prefix))
			.sort((a, b) => Number(a.slice(prefix.length)) - Number(b.slice(prefix.length)));
		if (!old.length) continue;
		const prepared = old.flatMap((key) => choices[key].ids ?? []);
		for (const key of old) {
			const bookKey = `${cls.id}:spellbook:${key.slice(prefix.length)}`;
			choices[bookKey] = choices[bookKey] ?? choices[key];
			delete choices[key];
		}
		const preparedKey = `${cls.id}:prepared:1`;
		choices[preparedKey] = choices[preparedKey] ?? { ids: prepared };
		moved = true;
	}
	return moved ? { ...state, choices } : state;
}

/** Who is making a choice: what decides which weapons, spells and feats they can pick. */
export interface Chooser {
	/** Their classes with the levels they'll have once the choice is made, first class first. */
	classes: { classId: string; level: number; subclassId: string | null }[];
	backgroundId: string | null;
	/** Proficiencies from features (weapon training), when they have any. */
	proficiencies?: ResolvedEffects["proficiencies"];
	/** Names of skills they're already proficient in (a draft's first-class picks), besides the background's. */
	skills?: string[];
	/** Ids of tools they're already proficient with. */
	tools?: string[];
}

/**
 * The names of the skills a background grants.
 *
 * @param background - The background, or undefined.
 * @returns The skill names.
 */
function backgroundSkills(background: ContentBackground | undefined): string[] {
	return contentProficiencies(null, background ?? null)
		.filter((p) => p.category === "skill")
		.map((p) => SKILL_NAMES[p.key]);
}

/**
 * The names of the skills a character is proficient in: set by hand or picked
 * (skill entries), or from features. A skill set by hand to less than full
 * proficiency can still be picked.
 *
 * @param entries - The character's skill entries.
 * @param proficiencies - Proficiencies from their features.
 * @returns The skill names, without the background's.
 */
export function proficientSkills(entries: readonly SkillEntry[], proficiencies: ResolvedEffects["proficiencies"]): string[] {
	return Object.entries(SKILL_NAMES)
		.filter(([key]) => {
			const byHand = entries.find((e) => e.kind === "skill" && e.id === key)?.proficiency;
			if (byHand) return byHand === "full" || byHand === "expertise";
			return proficiencies.some((p) => p.category === "skill" && p.level !== "half" && p.key.toLowerCase() === key.toLowerCase());
		})
		.map(([, name]) => name);
}

/**
 * Some tools' ids with those of the same tools from other sources, and with
 * the price in or out of the name: they're all one proficiency.
 *
 * @param ids - Ids of tools; ones that aren't items are left out.
 * @param items - Every item.
 * @returns The ids of every item that is one of these tools.
 */
function sameTools(ids: readonly string[], items: readonly ContentItem[]): string[] {
	const keys = new Set(items.filter((i) => ids.includes(i.id)).map(toolKey));
	return items.filter((i) => keys.has(toolKey(i))).map((i) => i.id);
}

/**
 * The ids of the tools a character is proficient with: set by hand on the
 * Stats pane, from features, or from the background. The same tool from another
 * source counts too. A tool set by hand to less than full proficiency can still
 * be picked.
 *
 * @param entries - The character's skill entries.
 * @param proficiencies - Proficiencies from their features.
 * @param background - Their background, or undefined.
 * @param items - Every item.
 * @returns The item ids.
 */
export function proficientTools(entries: readonly SkillEntry[], proficiencies: ResolvedEffects["proficiencies"], background: ContentBackground | undefined, items: readonly ContentItem[]): string[] {
	const all = { proficiencies: [...proficiencies, ...contentProficiencies(null, background ?? null)] };
	const proficient = items
		.filter((i) => {
			const level = entries.find((e) => e.kind === "tool" && e.id === i.id)?.proficiency ?? featureProficiency(all, "tool", [i.id, i.name, withoutPrice(i.name)], true);
			return level === "full" || level === "expertise";
		})
		.map((i) => i.id);
	return sameTools(proficient, items);
}

/**
 * Who a draft's choices are for: its classes and background, with the skills
 * and tools it picks outside its choices (class skills, the Equipment step's tools).
 *
 * @param state - The draft.
 * @param content - The builder content.
 * @returns The chooser {@link unavailableIds} checks.
 */
export function draftChooser(state: WizardState, content: BuilderContent): Chooser {
	const plans = draftEquipment(state, content);
	const picked = [...planPicks(plans.cls), ...planPicks(plans.background)].filter((p) => p.proficiency).flatMap((p) => pickedItem(p, state.equipmentPicks) ?? []);
	const background = content.backgrounds.find((b) => b.id === state.backgroundId);
	return {
		classes: state.classes,
		backgroundId: state.backgroundId,
		skills: pickedSkills(state, content),
		// By name, so the same tool from another source counts too.
		tools: proficientTools([], picked.map((i) => ({ key: withoutPrice(i.name), category: "tool", level: "full" })), background, content.items),
	};
}

/**
 * What a character has that feats can ask for.
 *
 * @param classes - Their classes with levels, as they are when the feat is taken.
 * @param level - Their character level then.
 * @param scores - Their ability scores before the feat.
 * @param content - The builder content.
 * @returns The context {@link featBlocks} checks against.
 */
export function prerequisiteContext(classes: Chooser["classes"], level: number, scores: AbilityScores, content: BuilderContent): PrerequisiteContext {
	const rows = classes.map((c) => ({
		// Read as plain text: the column's type leaves out the Warlock's PACT.
		casterType: (content.classes.find((x) => x.id === c.classId)?.casterType ?? null) as string | null,
		// Every class and subclass feature they have, by name.
		names: [content.classes.find((x) => x.id === c.classId)?.progression, content.subclasses.find((x) => x.id === c.subclassId)?.progression]
			.flatMap((p) => [...featuresUpTo(p ?? null, c.level).keys()])
			.map((id) => content.features[id]?.name ?? ""),
	}));
	return {
		level,
		scores,
		spellcasting: rows.some((r) => ["FULL", "HALF", "THIRD"].includes(r.casterType ?? "") || r.names.some((n) => /^spellcasting$/i.test(n))),
		pactMagic: rows.some((r) => r.casterType === "PACT" || r.names.some((n) => /^pact magic$/i.test(n))),
		fightingStyle: rows.some((r) => r.names.some((n) => /\bfighting style\b/i.test(n))),
	};
}

/**
 * The feats a choice can't take because a requirement isn't met.
 *
 * @param slot - The choice; one that doesn't pick feats has none.
 * @param ctx - What the character has ({@link prerequisiteContext}).
 * @param content - The builder content.
 * @returns "Needs Strength or Dexterity 13" by feat id.
 */
export function featBlocks(slot: ChoiceSlot, ctx: PrerequisiteContext, content: Pick<BuilderContent, "feats">): Record<string, string> {
	const out: Record<string, string> = {};
	if (slot.kind !== "asi" && slot.kind !== "epicBoon" && slot.kind !== "fightingStyle") return out;
	// The choice itself comes from a Fighting Style feature, whatever that feature is called.
	const has = slot.kind === "fightingStyle" ? { ...ctx, fightingStyle: true } : ctx;
	for (const feat of content.feats) {
		const reason = unmetPrerequisite(feat.prerequisite, has);
		if (reason) out[feat.id] = reason;
	}
	return out;
}

/**
 * The feats one of a draft's choices can't take, checked at the level it's
 * made: classes added later, and later levels, don't count yet.
 *
 * @param state - The draft.
 * @param slot - The choice.
 * @param scores - The scores before it.
 * @param content - The builder content.
 * @returns Why, by feat id.
 */
export function draftFeatBlocks(state: WizardState, slot: ChoiceSlot, scores: AbilityScores, content: BuilderContent): Record<string, string> {
	const at = state.classes.findIndex((c) => c.classId === slot.classId);
	const classes = state.classes.slice(0, at + 1).map((c, i) => (i === at ? { ...c, level: slot.level } : c));
	return featBlocks(slot, prerequisiteContext(classes, slotCharacterLevel(state, slot), scores, content), content);
}

/**
 * The spells picked for a class's spellbook among a set of choices.
 *
 * @param classId - The class.
 * @param slots - The choices.
 * @param values - The picks by slot key.
 * @returns The spell ids.
 */
export function spellbookPicks(classId: string, slots: readonly ChoiceSlot[], values: Record<string, ChoiceValue>): string[] {
	return slots.filter((s) => s.kind === "spellbook" && s.classId === classId).flatMap((s) => values[s.key]?.ids ?? []);
}

/**
 * Whether a feat can be taken more than once. The SRD says so in one of its
 * benefits ("You can take this feat more than once"); other sources write "Repeatable".
 *
 * @param feat - The feat row.
 * @returns True when it can.
 */
export function isRepeatableFeat(feat: Pick<ContentFeature, "description"> & { mechanicalEffects: unknown }): boolean {
	return /\brepeatable\b|\bmore than once\b/i.test(featText(feat) ?? "");
}

/**
 * The feats a background grants. SRD backgrounds have a "Feat" feature whose
 * text is the feat's name ("Savage Attacker").
 *
 * @param backgroundId - The background, or null.
 * @param content - The builder content.
 * @returns The feats' ids.
 */
export function backgroundFeatIds(backgroundId: string | null, content: BuilderContent): string[] {
	const background = content.backgrounds.find((b) => b.id === backgroundId);
	const names = new Set(
		jsonList(background?.featureIds)
			.map((id) => content.features[id])
			.flatMap((f) => (f ? [f.name, f.description ?? ""] : []))
			.map((n) => n.trim().toLowerCase()),
	);
	return content.feats.filter((f) => names.has(f.name.trim().toLowerCase())).map((f) => f.id);
}

/**
 * Ids a choice can't pick whatever else is picked: weapons the character isn't
 * proficient with (and Ranged ones when the feature says Melee, as the
 * Barbarian's does), spells their class or subclass already gives them,
 * skills and tools they already have, and feats their background already gives them.
 *
 * @param who - Who is choosing.
 * @param slot - The choice.
 * @param content - The builder content.
 * @returns The ids to leave out.
 */
export function unavailableIds(who: Chooser, slot: ChoiceSlot, content: BuilderContent): string[] {
	switch (slot.kind) {
		case "weaponMastery": {
			const training = who.classes.map((c, order) => ({ name: content.classes.find((x) => x.id === c.classId)?.name ?? "", order }));
			const meleeOnly = /\bMelee weapons\b/i.test((slot.featureId && content.features[slot.featureId]?.description) || "");
			return content.items
				.filter((i) => i.type === "weapon" && (!isWeaponProficient(i, training, { proficiencies: who.proficiencies ?? [] }) || (meleeOnly && isRangedWeapon(i))))
				.map((i) => i.id);
		}
		case "skills":
			// Skills are picked by name, so the names are the ids.
			return [...(who.skills ?? []), ...backgroundSkills(content.backgrounds.find((b) => b.id === who.backgroundId))];
		case "tools":
			return who.tools ?? [];
		case "cantrips":
		case "spells":
		case "spellbook":
		case "prepared":
		case "bonusSpells": {
			const own = who.classes.find((c) => c.classId === slot.classId);
			const cls = content.classes.find((c) => c.id === slot.classId);
			const sub = content.subclasses.find((s) => s.id === own?.subclassId);
			const names = new Set(grantedSpells(cls?.progression, sub?.progression, own?.level ?? 0, content.features).flatMap((g) => (g.oneOf ? [] : g.name.toLowerCase())));
			return content.spells.filter((s) => names.has(s.name.toLowerCase())).map((s) => s.id);
		}
		case "asi":
		case "epicBoon":
		case "fightingStyle": {
			const granted = new Set(backgroundFeatIds(who.backgroundId, content));
			return content.feats.filter((f) => granted.has(f.id) && !isRepeatableFeat(f)).map((f) => f.id);
		}
		default:
			return [];
	}
}

/**
 * One choice's pick without what can't be picked any more.
 *
 * @param value - The pick.
 * @param blocked - Ids it can't have ({@link unavailableIds}).
 * @returns The pick, or null when nothing of it is left.
 */
export function withoutIds(value: ChoiceValue, blocked: readonly string[]): ChoiceValue | null {
	if (value.featId && blocked.includes(value.featId)) return null;
	if (!value.ids?.some((id) => blocked.includes(id))) return value;
	const ids = value.ids.filter((id) => !blocked.includes(id));
	return ids.length ? { ...value, ids } : null;
}

/**
 * Ids a character's lists leave out because they have them already: the
 * class's spells, weapons mastered, and feats (unless the feat is repeatable);
 * and spells loaded only because the character has them (their source is
 * switched off).
 *
 * @param features - The character's feature rows.
 * @param known - Their spells.
 * @param classId - The class choosing, or undefined.
 * @param content - The builder content.
 * @returns The ids.
 */
export function alreadyTaken(features: readonly CharacterFeature[], known: readonly KnownSpellEntry[], classId: string | undefined, content: Pick<BuilderContent, "feats" | "ownedOnlySpells"> | null): string[] {
	const out = known.filter((k) => k.sourceClassId === classId).map((k) => k.contentId);
	out.push(...(content?.ownedOnlySpells ?? []));
	for (const f of features) {
		const weapons = (f.chosenOptions as { weaponIds?: unknown } | null)?.weaponIds;
		if (Array.isArray(weapons)) out.push(...weapons.filter((w): w is string => typeof w === "string"));
		if (f.grantSource === "feat" && f.sourceContentId) {
			const feat = content?.feats.find((x) => x.id === f.sourceContentId);
			if (!feat || !isRepeatableFeat(feat)) out.push(f.sourceContentId);
		}
	}
	return out;
}

/**
 * The spells in a class's spellbook that aren't prepared; ones always prepared don't need it.
 *
 * @param known - The character's spells.
 * @param classId - The class, or null.
 * @returns The spell ids.
 */
export function unpreparedSpells(known: readonly KnownSpellEntry[], classId: string | null): string[] {
	return known.filter((k) => k.source === "class" && k.sourceClassId === classId && !k.isPrepared && !k.alwaysPrepared).map((k) => k.contentId);
}

/**
 * How many more spells a class can prepare: its limit (the class table's, or
 * the one set by hand) less the ones prepared now, counted as the Spells pane
 * does. Cantrips, always prepared spells and ones a feature gives don't count.
 *
 * @param who - Who is choosing, with the class at the level that decides the limit.
 * @param slot - The prepared spells choice.
 * @param state - The character's spells and numbers set by hand.
 * @param content - The builder content.
 * @returns The number, 0 or more; Infinity when the class's table isn't there to say.
 */
export function preparedRoom(who: Chooser, slot: ChoiceSlot, state: Pick<CharacterState, "knownSpells" | "numberOverrides">, content: BuilderContent): number {
	const cls = content.classes.find((c) => c.id === slot.classId);
	const level = who.classes.find((c) => c.classId === slot.classId)?.level ?? 0;
	const limit = state.numberOverrides[numberKeys.prepared(slot.classId)] ?? ((cls && preparedCount(choiceClass(cls), content.features, level)) || null);
	if (limit === null) return Infinity;
	const granted = new Set(unavailableIds(who, slot, content));
	const used = state.knownSpells.filter((k) => k.source === "class" && k.sourceClassId === slot.classId && k.isPrepared && k.usesSlot && !k.alwaysPrepared && !k.pickedFor && !granted.has(k.contentId));
	return Math.max(0, limit - used.length);
}

/**
 * Content ids a finished character's choices depend on, so they load even
 * when their source is switched off.
 *
 * @param character - The character.
 * @param classes - Their classes.
 * @param state - Their play state, or null.
 * @returns The ids.
 */
export function ownedContentIds(character: Pick<Character, "raceId" | "subraceId" | "backgroundId">, classes: readonly CharacterClass[], state: CharacterState | null): string[] {
	const owned = [...classes.map((c) => c.classId), ...classes.map((c) => c.subclassId).filter((id): id is string => !!id)];
	// Their features count toward the hit points, even from a source that is switched off now.
	for (const id of [character.raceId, character.subraceId, character.backgroundId]) if (id) owned.push(id);
	// So do spells in a spellbook: they can still be prepared.
	for (const k of state?.knownSpells ?? []) if (k.source === "class" && !k.isPrepared && !k.alwaysPrepared) owned.push(k.contentId);
	// And tools set by hand on the Stats pane: the same tool from another source would be a wasted pick.
	for (const e of state?.skillEntries ?? []) if (e.kind === "tool") owned.push(e.baseKey ?? e.id);
	return owned;
}

/**
 * Ids a draft's other choices already use: the same class's cantrips and
 * spells, any class's mastered weapons, skills and tools (the same tool from
 * another source too), and any feat that can't be repeated. Prepared spells are picked from the spellbook's, so those two
 * don't rule each other out.
 *
 * @param state - The draft.
 * @param slot - The choice being made.
 * @param content - The builder content.
 * @param slots - The draft's choices, when the caller has them already.
 * @returns The ids to leave out.
 */
export function pickedElsewhere(state: WizardState, slot: ChoiceSlot, content: BuilderContent, slots: readonly ChoiceSlot[] = draftChoices(state, content)): string[] {
	const out: string[] = [];
	if (slot.kind === "prepared") return out;
	for (const other of slots) {
		const value = state.choices[other.key];
		if (other.key === slot.key || other.kind === "prepared" || !value) continue;
		if (other.classId === slot.classId || other.kind === "weaponMastery" || other.kind === "skills" || other.kind === "tools") out.push(...(value.ids ?? []));
		if (other.kind === "tools") out.push(...sameTools(value.ids ?? [], content.items));
		const feat = value.featId ? content.feats.find((f) => f.id === value.featId) : undefined;
		if (feat && !isRepeatableFeat(feat)) out.push(feat.id);
	}
	return out;
}

/**
 * The draft's picks for the choices its classes and levels still bring. A pick
 * for a slot that's gone (the level was lowered, or the class removed) is
 * dropped, so it can't count toward scores or hit points; so is a weapon,
 * spell, skill, tool or feat a later class, subclass, background or score change
 * rules out, a prepared spell taken out of the spellbook, a second copy of
 * something an earlier choice has, and any pick past the number a lower level
 * allows.
 *
 * @param state - The draft.
 * @param content - The builder content.
 * @returns The picks still in use.
 */
export function activeChoices(state: WizardState, content: BuilderContent): WizardState["choices"] {
	const out: WizardState["choices"] = {};
	const slots = draftChoices(state, content);
	const who = draftChooser(state, content);
	// Scores before each choice, for feats that need a 13: earlier choices can raise them.
	let scores = scoresWithBackground(state);
	for (const slot of slots) {
		const value = state.choices[slot.key];
		if (!value) continue;
		const blocked = [...unavailableIds(who, slot, content), ...(value.featId ? Object.keys(draftFeatBlocks(state, slot, scores, content)) : [])];
		// A pick that stopped counting can be made again elsewhere, and then count once more: the earlier choice keeps it.
		blocked.push(...pickedElsewhere({ ...state, choices: out }, slot, content, slots));
		if (slot.kind === "prepared") {
			const book = spellbookPicks(slot.classId, slots, out);
			blocked.push(...(value.ids ?? []).filter((id) => !book.includes(id)));
		}
		if (slot.skillOptions) blocked.push(...(value.ids ?? []).filter((id) => !slot.skillOptions!.includes(id)));
		if (slot.toolOptions) blocked.push(...(value.ids ?? []).filter((id) => !slot.toolOptions!.includes(id)));
		const kept = withoutIds(value, blocked);
		if (!kept) continue;
		out[slot.key] = (kept.ids?.length ?? 0) > slot.count ? { ...kept, ids: kept.ids!.slice(0, slot.count) } : kept;
		if (kept.scores) scores = withBonuses(scores, kept.scores);
	}
	return out;
}

/**
 * What a draft leaves to choose later: class skills, subclasses and every
 * other choice not made, or only made in part.
 *
 * @param state - The draft, with only its active choices ({@link activeChoices}).
 * @param content - The builder content.
 * @returns The open choices, by the level they come at.
 */
export function draftOpenChoices(state: WizardState, content: BuilderContent): OpenChoice[] {
	const out: OpenChoice[] = [];
	const skills = skillChoice(state, content);
	if (skills) {
		const picked = pickedSkills(state, content);
		const left = leftOpen(skills.slot, { ids: picked }, DEFAULT_SCORES, skills.options.length);
		if (left) out.push({ slot: { ...left, skillOptions: skills.options.filter((s) => !picked.includes(s)) }, characterLevel: 1 });
	}
	for (const bc of state.classes) {
		const cls = content.classes.find((c) => c.id === bc.classId);
		// The builder picks the subclass on its Class step, so it isn't among the draft's choices.
		const slot = cls && !bc.subclassId ? levelChoices(choiceClass(cls), content.features, 0, bc.level).find((s) => s.kind === "subclass") : undefined;
		if (slot) out.push({ slot, characterLevel: slotCharacterLevel(state, slot) });
	}
	const slots = draftChoices(state, content);
	const who = draftChooser(state, content);
	let scores = scoresWithBackground(state);
	for (const slot of slots) {
		const value = state.choices[slot.key];
		const cls = content.classes.find((c) => c.id === slot.classId);
		const taken = [...unavailableIds(who, slot, content), ...pickedElsewhere(state, slot, content, slots)];
		const available = choiceOptions(slot, content, { casterType: cls?.casterType, classLevel: slot.level, taken, picked: value?.ids }).length;
		const left = leftOpen(slot, usablePick(slot, value, scores), scores, available);
		if (left) out.push({ slot: left, characterLevel: slotCharacterLevel(state, slot) });
		if (value?.scores) scores = withBonuses(scores, value.scores);
	}
	return withOpenChoices([], out);
}

/**
 * The first builder step whose picks don't make a playable character: a
 * missing class, background or species, unfinished scores or background bonus,
 * or an Ability Score Improvement that's part placed or goes past 20. Choices
 * not made at all are fine; they can wait. So is a multiclass without its 13s,
 * which Review only warns about.
 *
 * @param state - The draft (with only its active choices).
 * @param content - The builder content.
 * @returns The step's index in WIZARD_STEPS, or null when it can be created.
 */
export function draftProblemStep(state: WizardState, content: BuilderContent): number | null {
	if (!state.classes.length) return 0;
	if (!state.backgroundId) return 1;
	if (!state.raceId) return 2;
	const background = content.backgrounds.find((b) => b.id === state.backgroundId);
	const features = jsonList(background?.featureIds)
		.map((id) => content.features[id])
		.filter((f): f is ContentFeature => !!f);
	if (!abilitiesDone(state, backgroundAbilities(features))) return 3;
	let scores = scoresWithBackground(state);
	for (const slot of draftChoices(state, content)) {
		const value = state.choices[slot.key];
		if (!value?.scores || !Object.values(value.scores).some((v) => (v ?? 0) > 0)) continue;
		if (!choiceDone(slot, value, scores)) return 5;
		scores = withBonuses(scores, value.scores);
	}
	return null;
}

/**
 * Content ids a draft refers to (classes, subclasses, species, background,
 * picked feats, spells, weapons and starting items), so the builder still loads them when
 * their source has been switched off since.
 *
 * @param state - The draft.
 * @returns The ids.
 */
export function draftContentIds(state: WizardState): string[] {
	const out: string[] = [];
	for (const c of state.classes) {
		out.push(c.classId);
		if (c.subclassId) out.push(c.subclassId);
	}
	if (state.raceId) out.push(state.raceId);
	if (state.backgroundId) out.push(state.backgroundId);
	for (const v of Object.values(state.choices)) {
		if (v.featId) out.push(v.featId);
		if (v.subclassId) out.push(v.subclassId);
		out.push(...(v.ids ?? []));
	}
	out.push(...Object.values(state.equipmentPicks));
	return out;
}

/**
 * The class skill picks a draft needs, as a choice slot (from the first class's core traits),
 * leaving out skills the background already grants.
 *
 * @param state - The draft.
 * @param content - The builder content.
 * @returns The slot and the skills to pick from, or null when the class has none.
 */
export function skillChoice(state: WizardState, content: BuilderContent): { slot: ChoiceSlot; options: string[] } | null {
	const first = state.classes[0];
	const cls = first && content.classes.find((c) => c.id === first.classId);
	if (!cls) return null;
	const traits = traitsOf(cls, content.features);
	const text = traits["Skill Proficiencies"] ?? "";
	const m = text.match(/choose\s+(?:any\s+)?(\d+)/i);
	if (!m) return null;
	const all = Object.values(SKILL_NAMES);
	const list = text.split(":")[1] ?? "";
	// Skills the background already grants aren't offered: picking one would add nothing.
	const fromBackground = backgroundSkills(content.backgrounds.find((b) => b.id === state.backgroundId));
	const options = (
		/\bany\b/i.test(text) || !list.trim() ? all : all.filter((name) => list.replace(/\s+/g, "").toLowerCase().includes(name.replace(/\s+/g, "").toLowerCase()))
	).filter((name) => !fromBackground.includes(name));
	return { slot: { key: `${cls.id}:skills:1`, kind: "skills", classId: cls.id, level: 1, count: Math.min(parseInt(m[1], 10), options.length), featureId: null, title: `${cls.name} skills` }, options };
}

/**
 * The class skills a draft has picked that still count: ones the class offers
 * and the background doesn't already grant (a background picked later can make
 * an earlier pick redundant).
 *
 * @param state - The draft.
 * @param content - The builder content.
 * @returns The skill names.
 */
export function pickedSkills(state: WizardState, content: BuilderContent): string[] {
	const options = skillChoice(state, content)?.options ?? [];
	return state.skills.filter((s) => options.includes(s));
}

/**
 * The short text saved with a choice ("+2 Strength", "Grappler", "Longsword, Javelin").
 *
 * @param value - What was picked.
 * @param names - Names by content id (feats, items, spells).
 * @returns The text.
 */
export function choiceSummary(value: ChoiceValue, names: Record<string, string>): string {
	if (value.featId) return names[value.featId] ?? value.featId;
	if (value.scores) {
		return (Object.entries(value.scores) as [AbilityKey, number][])
			.filter(([, v]) => v > 0)
			.map(([a, v]) => `+${v} ${ABILITY_FULL[a]}`)
			.join(", ");
	}
	return (value.ids ?? []).map((id) => names[id] ?? id).join(", ");
}

/** What a choice's feature rows record in chosenOptions. */
export interface ChoiceOptions {
	/** The content feature the choice belongs to (the ASI, Fighting Style, …); Notes adds the summary to it. */
	via: string | null;
	/** The choice slot's key. */
	slotKey: string;
	/** "+2 Strength", "Defense", "Longsword (Sap), Javelin (Slow)". */
	summary: string;
	/** The weapons mastered (Weapon Mastery). */
	weaponIds?: string[];
}

/**
 * Ability bonus effects from scores by ability.
 *
 * @param scores - Increases by ability.
 * @param idPrefix - Effect id prefix.
 * @returns One effect per ability raised.
 */
function bonusEffects(scores: Partial<Record<AbilityKey, number>>, idPrefix: string): AbilityScoreBonusEffect[] {
	return (Object.entries(scores) as [AbilityKey, number][])
		.filter(([, v]) => v > 0)
		.map(([ability, amount]) => ({ type: "AbilityScoreBonus" as const, id: `${idPrefix}:${ability}`, ability, amount }));
}

/**
 * The feature rows one choice saves on the character: an ASI's score bonus,
 * a feat (taken at an ASI, as a Fighting Style or as an Epic Boon), the
 * weapons mastered, the skills a subclass or added class gives, or the tools a
 * class lets the player pick. Cantrips
 * and spells save no rows (they go in the spell list, see {@link withChosenSpells}).
 *
 * @param characterId - The character.
 * @param slot - The choice slot.
 * @param value - What was picked.
 * @param content - Feats and items, for names and text.
 * @param characterLevel - The character level the choice is made at.
 * @returns The rows to insert.
 */
export function choiceFeatureRows(
	characterId: string,
	slot: ChoiceSlot,
	value: ChoiceValue,
	content: Pick<BuilderContent, "feats" | "items">,
	characterLevel: number,
): Omit<CharacterFeature, "id">[] {
	const names: Record<string, string> = {};
	for (const f of content.feats) names[f.id] = f.name;
	for (const i of content.items) names[i.id] = i.name;
	if (value.featId) {
		const feat = content.feats.find((f) => f.id === value.featId);
		if (!feat) return [];
		const text = featText(feat as ContentFeature & { mechanicalEffects: unknown });
		const options: ChoiceOptions = { via: slot.featureId, slotKey: slot.key, summary: feat.name };
		return [
			{
				characterId,
				grantSource: "feat",
				sourceContentId: feat.id,
				grantedById: null,
				grantedAtLevel: characterLevel,
				isAutomatic: true,
				chosenOptions: options,
				mechanicalEffectsOverride: null,
				snapshot: { name: feat.name, text, mechanicalEffects: null },
				name: feat.name,
				description: text,
			},
		];
	}
	// Scores with no points placed is a choice left for later, not a row.
	if (value.scores && Object.values(value.scores).some((v) => (v ?? 0) > 0) && (slot.kind === "asi" || slot.kind === "epicBoon")) {
		const summary = choiceSummary(value, names);
		const options: ChoiceOptions = { via: slot.featureId, slotKey: slot.key, summary };
		return [
			{
				characterId,
				grantSource: "class",
				sourceContentId: slot.featureId,
				grantedById: slot.featureId,
				grantedAtLevel: characterLevel,
				isAutomatic: true,
				chosenOptions: options,
				mechanicalEffectsOverride: bonusEffects(value.scores, slot.key),
				snapshot: null,
				name: "Ability Score Improvement",
				description: summary,
			},
		];
	}
	if (slot.kind === "weaponMastery" && value.ids?.length) {
		const summary = value.ids
			.map((id) => {
				const item = content.items.find((i) => i.id === id);
				const mastery = item ? masteryOf(item) : null;
				return `${names[id] ?? id}${mastery ? ` (${mastery})` : ""}`;
			})
			.join(", ");
		const options: ChoiceOptions = { via: slot.featureId, slotKey: slot.key, summary, weaponIds: value.ids };
		return [
			{
				characterId,
				grantSource: "class",
				sourceContentId: slot.featureId,
				grantedById: slot.featureId,
				grantedAtLevel: characterLevel,
				isAutomatic: true,
				chosenOptions: options,
				mechanicalEffectsOverride: null,
				snapshot: null,
				name: "Weapon Mastery",
				description: summary,
			},
		];
	}
	if (slot.kind === "skills" && value.ids?.length) {
		const summary = value.ids.join(", ");
		const options: ChoiceOptions = { via: slot.featureId, slotKey: slot.key, summary };
		const keys = Object.entries(SKILL_NAMES).filter(([, name]) => value.ids!.includes(name)).map(([key]) => key);
		const effects: ProficiencyGrantEffect[] = keys.map((key) => ({ type: "ProficiencyGrant", id: `${slot.key}:${key}`, category: "skill", options: [key] }));
		return [
			{
				characterId,
				grantSource: "class",
				sourceContentId: slot.featureId,
				grantedById: slot.featureId,
				grantedAtLevel: characterLevel,
				isAutomatic: true,
				chosenOptions: options,
				mechanicalEffectsOverride: effects,
				snapshot: null,
				name: slot.title ?? "Skills",
				description: summary,
			},
		];
	}
	if (slot.kind === "tools" && value.ids?.length) {
		const tools = content.items.filter((i) => value.ids!.includes(i.id));
		const summary = tools.map((i) => toolLabel(i.name)).join(", ");
		return [
			{
				characterId,
				grantSource: "class",
				sourceContentId: slot.featureId,
				grantedById: slot.featureId,
				grantedAtLevel: characterLevel,
				isAutomatic: true,
				chosenOptions: { via: slot.featureId, slotKey: slot.key, summary } satisfies ChoiceOptions,
				// The Stats pane finds a tool's proficiency by its name, so the name keeps its family ("Musical Instrument, Lute").
				mechanicalEffectsOverride: tools.map((i): ProficiencyGrantEffect => ({ type: "ProficiencyGrant", id: `${slot.key}:${i.id}`, category: "tool", options: [withoutPrice(i.name)] })),
				snapshot: null,
				name: slot.title ?? "Tool Proficiency",
				description: summary,
			},
		];
	}
	return [];
}

/**
 * The spell list with one choice's spells added. Learned cantrips and spells
 * are ready to cast; spells for a spellbook go in unprepared, and a
 * "prepared" choice then prepares some of them. Spells a feature always keeps
 * prepared are marked so with the feature's name, and don't count toward the limit.
 * A spell the class already has isn't added twice.
 *
 * @param known - The spells so far.
 * @param slot - The choice.
 * @param value - What was picked.
 * @param content - The spells.
 * @returns The new list; the same one when the choice isn't about spells.
 */
export function withChosenSpells(known: KnownSpellEntry[], slot: ChoiceSlot, value: ChoiceValue, content: Pick<BuilderContent, "spells">): KnownSpellEntry[] {
	const ids = value.ids ?? [];
	if (slot.kind === "prepared") return known.map((k) => (k.source === "class" && k.sourceClassId === slot.classId && ids.includes(k.contentId) ? { ...k, isPrepared: true } : k));
	if (slot.kind !== "cantrips" && slot.kind !== "spells" && slot.kind !== "spellbook" && slot.kind !== "bonusSpells") return known;
	const out = [...known];
	for (const id of ids) {
		const spell = content.spells.find((s) => s.id === id);
		if (!spell || out.some((k) => k.contentId === id && k.sourceClassId === slot.classId)) continue;
		// Cantrips are always ready; only leveled spells can be always prepared.
		const always = slot.kind === "bonusSpells" && spell.level > 0;
		out.push({
			contentId: id,
			isPrepared: slot.kind !== "spellbook" && !always,
			source: "class",
			sourceClassId: slot.classId,
			usesSlot: spell.level > 0,
			...(always ? { alwaysPrepared: true } : {}),
			...(slot.kind === "bonusSpells" && slot.featureId ? { pickedFor: { featureId: slot.featureId, name: slot.title ?? "Extra spells" } } : {}),
		});
	}
	return out;
}

/**
 * The skill entries with one choice's skills or tools no longer set by hand to
 * less than proficient. A proficiency set by hand hides what features give, so the
 * one just picked wouldn't count; the rest of the entry (its ability) stays.
 *
 * @param entries - The character's skill entries.
 * @param slot - The choice.
 * @param value - What was picked.
 * @param items - Every item, for the names of the tools picked.
 * @returns The new entries; the same ones when none of them changes.
 */
export function withChosenSkills(entries: SkillEntry[], slot: ChoiceSlot, value: ChoiceValue, items: readonly ContentItem[]): SkillEntry[] {
	if (slot.kind !== "skills" && slot.kind !== "tools") return entries;
	// By name: the character can carry the same tool from another source than the one picked.
	const tools = new Set(slot.kind === "tools" ? sameTools(value.ids ?? [], items) : []);
	/**
	 * Whether an entry holds back a skill or tool just picked. Skills are picked by name, tools by item id.
	 * A copy made to use another ability has an id of its own, so what the player set on it stays.
	 *
	 * @param e - The entry.
	 * @returns True when it does.
	 */
	const lowered = (e: SkillEntry) =>
		(e.proficiency === "none" || e.proficiency === "half") && (slot.kind === "tools" ? e.kind === "tool" && tools.has(e.id) : e.kind === "skill" && !!value.ids?.includes(SKILL_NAMES[e.id]));
	return entries.some(lowered) ? entries.map((e) => (lowered(e) ? { ...e, proficiency: null } : e)) : entries;
}

/**
 * Everything a draft's choices and its species, class and background features do to the sheet's numbers.
 *
 * @param draft - The draft.
 * @param content - The builder content.
 * @returns The resolved effects, without the background's ability bonus.
 */
function draftEffects(draft: WizardState, content: BuilderContent): ResolvedEffects {
	const choices = activeChoices(draft, content);
	const state = { ...draft, choices };
	const rows = draftChoices(state, content).flatMap((slot) => {
		const value = choices[slot.key];
		return value ? choiceFeatureRows("", slot, value, content, slotCharacterLevel(state, slot)) : [];
	});
	const rules = ruleFeaturesFrom({ raceId: state.raceId, subraceId: null, backgroundId: state.backgroundId }, state.classes, content);
	return resolveMechanicalEffects(characterEffects(rows.map((r) => ({ ...r, id: "" })), rules, state.classes), state.classes.reduce((sum, c) => sum + c.level, 0));
}

/**
 * What a draft's species, classes and feats add to its maximum HP (Dwarven
 * Toughness), which the hit dice don't include.
 *
 * @param draft - The draft.
 * @param content - The builder content.
 * @returns The hit points.
 */
export function draftFeatureHp(draft: WizardState, content: BuilderContent): number {
	return draftEffects(draft, content).flatBonuses.maxHp;
}

/**
 * The scores a draft's character will have on the sheet: with the background
 * bonus, its choices, and what its features add (Primal Champion at level 20).
 *
 * @param draft - The draft.
 * @param content - The builder content.
 * @returns The scores.
 */
export function draftScores(draft: WizardState, content: BuilderContent): AbilityScores {
	return effectiveAbilityScores(scoresWithBackground(draft), draftEffects(draft, content));
}

/**
 * What decides a character's numbers after one level-up.
 *
 * @param owner - The character's species, lineage and background.
 * @param features - Their feature rows before it.
 * @param classes - Their classes before it.
 * @param classId - The class gaining the level.
 * @param choices - What was picked for the level.
 * @param content - The builder content.
 * @param overrides - The player's changes to features, for the effects switched off.
 * @returns The rows, rules features, classes and changes after it.
 */
function afterLevelUp(
	owner: FeatureOwner,
	features: CharacterFeature[],
	classes: Pick<CharacterClass, "classId" | "subclassId" | "level">[],
	classId: string,
	choices: { slot: ChoiceSlot; value: ChoiceValue }[],
	content: BuilderContent,
	overrides?: Record<string, FeatureOverride>,
): Parameters<typeof characterEffects> {
	const subclass = choices.find((c) => c.slot.kind === "subclass")?.value.subclassId;
	const after = classes.some((c) => c.classId === classId)
		? classes.map((c) => (c.classId === classId ? { ...c, level: c.level + 1, subclassId: subclass ?? c.subclassId } : c))
		: [...classes, { classId, subclassId: subclass ?? null, level: 1 }];
	const level = after.reduce((sum, c) => sum + c.level, 0);
	const added = choices.flatMap(({ slot, value }) => choiceFeatureRows("", slot, value, content, level)).map((r) => ({ ...r, id: "" }));
	return [[...features, ...added], ruleFeaturesFrom(owner, after, content), after, overrides];
}

/**
 * What a character's features, items, active spells and conditions come to.
 *
 * @param gear - What they carry and the spells active on them.
 * @param byHand - The numbers set by hand.
 * @param args - Their features, rules features, classes and changes, as characterEffects takes them.
 * @returns The resolved effects.
 */
function effectsWithGear(gear: Gear, byHand: NumberOverrides, ...args: Parameters<typeof characterEffects>): ResolvedEffects {
	const [, , classes, overrides] = args;
	const items = countingItemEffects(gear.inventory, gear.items, classes, overrides).map((e) => e.effect);
	const spells = countingSpellEffects(gear.activeSpells, gear.spells, classes, overrides).map((e) => e.effect);
	const conditions = countingConditionEffects(gear.conditions, gear.conditionRows, classes, overrides).map((e) => e.effect);
	return resolveMechanicalEffects([...characterEffects(...args), ...items, ...spells, ...conditions], classes.reduce((sum, c) => sum + c.level, 0), byHand);
}

/**
 * What features and items add to maximum HP because of one level-up: more from
 * the ones the character has, and all of what the new level brings.
 *
 * @param gear - What the character carries and the spells active on them.
 * @param args - The character and the level-up, as {@link afterLevelUp} takes them.
 * @returns The hit points gained.
 */
export function levelUpFeatureHp(gear: Gear, ...args: Parameters<typeof afterLevelUp>): number {
	const [owner, features, classes, , , content, overrides] = args;
	const after = effectsWithGear(gear, {}, ...afterLevelUp(...args));
	const before = effectsWithGear(gear, {}, features, ruleFeaturesFrom(owner, classes, content), classes, overrides);
	return after.flatBonuses.maxHp - before.flatBonuses.maxHp;
}

/**
 * The scores a character will have on the sheet after one level-up: with the
 * scores picked and what the new level's features add (Primal Champion at
 * level 20). Worked out from the base scores, since an increase the character
 * already has can stop at its maximum before a pick counts.
 *
 * @param base - The character's base scores.
 * @param byHand - The numbers set by hand; a score set by hand doesn't change.
 * @param gear - What the character carries and the spells active on them (Gauntlets of Ogre Power can hide a pick).
 * @param args - The character and the level-up, as {@link afterLevelUp} takes them.
 * @returns The scores.
 */
export function levelUpScores(base: AbilityScores, byHand: NumberOverrides, gear: Gear, ...args: Parameters<typeof afterLevelUp>): AbilityScores {
	return effectiveAbilityScores(base, effectsWithGear(gear, byHand, ...afterLevelUp(...args)));
}

/**
 * Inventory and gold from the starting equipment options picked. Packs are
 * unpacked into their contents; names that match no item, and choices of an
 * item not made, become custom items named as the text writes them.
 *
 * @param plans - What the class and the background give.
 * @param picked - Items picked, by pick key.
 * @param items - The items packs unpack into: those from sources switched on.
 * @returns The inventory and gold pieces.
 */
export function startingInventory(plans: readonly EquipmentPlan[], picked: Record<string, string>, items: ContentItem[]): { inventory: InventoryEntry[]; gp: number } {
	let inventory: InventoryEntry[] = [];
	for (const { quantity, name, item: named, pick } of plans.flatMap((p) => p.lines.flat())) {
		const item = pick ? pickedItem(pick, picked) : named;
		if (item && isPack(item)) {
			for (let i = 0; i < quantity; i++) inventory = unpackPack(inventory, item, items, null).inventory;
		} else if (item) {
			// "20 Arrows" is one "Arrows (20)": count stacks, not pieces, unless the line named the stack itself.
			// Part of a stack is a whole one, as in Import.
			const stack = itemStackSize(item.name);
			const stacks = stack > 1 && itemStackSize(name) === 1 ? Math.ceil(quantity / stack) : quantity;
			inventory = addItem(inventory, item.id, stacks, null);
		} else {
			inventory = [
				...inventory,
				{
					id: `custom-${inventory.length}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
					itemContentId: "custom",
					quantity,
					equipped: false,
					attuned: false,
					customName: pick ? pick.label : name,
					custom: { type: "Gear", weight: 0, costCp: 0, description: null },
				},
			];
		}
	}
	return { inventory, gp: plans.reduce((sum, p) => sum + p.gp, 0) };
}

/**
 * What a draft's first class and its background give as starting equipment.
 *
 * @param state - The draft.
 * @param content - The builder content.
 * @returns The two plans; empty ones for a class or background not picked or without equipment.
 */
export function draftEquipment(
	state: Pick<WizardState, "classes" | "backgroundId" | "classEquipment" | "backgroundEquipment" | "equipmentPicks">,
	content: Pick<BuilderContent, "classes" | "backgrounds" | "features" | "items" | "ownedOnlyItems">,
): { cls: EquipmentPlan; background: EquipmentPlan } {
	const cls = content.classes.find((c) => c.id === state.classes[0]?.classId);
	const background = content.backgrounds.find((b) => b.id === state.backgroundId);
	const context = { picked: state.equipmentPicks, hidden: content.ownedOnlyItems };
	return {
		cls: equipmentPlan(
			{ id: cls?.id ?? "", text: classEquipmentText(cls, content.features), chosen: state.classEquipment, tools: cls ? [traitsOf(cls, content.features)["Tool Proficiencies"] ?? ""] : [] },
			content.items,
			context,
		),
		background: equipmentPlan(
			{ id: background?.id ?? "", text: background?.equipment, chosen: state.backgroundEquipment, tools: jsonList(background?.toolProficiencies) },
			content.items,
			context,
		),
	};
}

/**
 * The feature rows for tools picked with a proficiency (the Monk's tool, the Soldier's Gaming Set).
 *
 * @param characterId - The character.
 * @param plans - What the class and the background give.
 * @param picked - Items picked, by pick key.
 * @returns A row per tool picked.
 */
function toolProficiencyRows(characterId: string, plans: { cls: EquipmentPlan; background: EquipmentPlan }, picked: Record<string, string>): Omit<CharacterFeature, "id">[] {
	return (["cls", "background"] as const).flatMap((from) => {
		// The same tool can be on two lines of the text; it's one proficiency.
		const picks = new Map(planPicks(plans[from]).filter((p) => p.proficiency).map((p) => [p.key, p]));
		return [...picks.values()].flatMap((pick) => {
			const item = pickedItem(pick, picked);
			if (!item) return [];
			// The Stats pane finds a tool's proficiency by its name, so the name keeps its family ("Musical Instrument, Lute").
			const name = withoutPrice(item.name);
			const effect: ProficiencyGrantEffect = { type: "ProficiencyGrant", id: pick.key, category: "tool", options: [name] };
			return [
				{
					characterId,
					grantSource: from === "cls" ? ("class" as const) : ("background" as const),
					sourceContentId: null,
					grantedById: null,
					grantedAtLevel: 1,
					isAutomatic: true,
					chosenOptions: { via: null, slotKey: pick.key, summary: name } satisfies ChoiceOptions,
					mechanicalEffectsOverride: [effect],
					snapshot: null,
					name: "Tool Proficiency",
					description: name,
				},
			];
		});
	});
}

/**
 * The class's starting equipment line (from its core traits).
 *
 * @param cls - The class row, or undefined.
 * @param features - Content features by id.
 * @returns The line, or null.
 */
export function classEquipmentText(cls: ContentClass | undefined, features: Record<string, ContentFeature>): string | null {
	return cls ? traitsOf(cls, features)["Starting Equipment"] ?? null : null;
}

/**
 * Picks the first package for a class or background with starting equipment and no
 * package picked yet ("A" stands for the first option of every choice), so changing either never leaves its equipment and gold out.
 *
 * @param state - The draft.
 * @param content - The builder content.
 * @returns The packages picked.
 */
export function defaultPackages(state: WizardState, content: BuilderContent): Pick<WizardState, "classEquipment" | "backgroundEquipment"> {
	const cls = content.classes.find((c) => c.id === state.classes[0]?.classId);
	const background = content.backgrounds.find((b) => b.id === state.backgroundId);
	return {
		classEquipment: state.classEquipment ?? (equipmentGroups(classEquipmentText(cls, content.features)).length ? "A" : null),
		backgroundEquipment: state.backgroundEquipment ?? (equipmentGroups(background?.equipment).length ? "A" : null),
	};
}

/**
 * Creates the draft character the builder saves into.
 *
 * Side effect: inserts the character (isDraft = 1) with its picks, and its state and settings rows, in one transaction.
 *
 * @param state - The draft so far.
 * @returns The new character's id.
 * @throws When an insert fails.
 */
export async function createDraft(state: WizardState): Promise<string> {
	const character = await charDb.createCharacter(
		{ name: draftName(state), raceId: state.raceId ?? undefined, backgroundId: state.backgroundId ?? undefined, baseAbilityScores: baseScores(state) },
		JSON.stringify(state),
	);
	return character.id;
}

/**
 * The name a draft shows on Home.
 *
 * @param state - The draft.
 * @returns Its name, or "New character".
 */
export function draftName(state: WizardState): string {
	return state.name.trim() || "New character";
}

/**
 * Saves a draft's picks on its character.
 *
 * Side effect: writes the characters row.
 *
 * @param id - The draft character.
 * @param state - The draft.
 * @returns Resolves when saved.
 * @throws When the write fails.
 */
export async function saveDraft(id: string, state: WizardState): Promise<void> {
	await charDb.saveDraftState(id, JSON.stringify(state), { name: draftName(state), raceId: state.raceId, backgroundId: state.backgroundId });
}

/**
 * Reads a draft's picks.
 *
 * Side effect: reads the database.
 *
 * @param id - The draft character.
 * @returns The draft (an empty one when none was saved).
 * @throws When the read fails.
 */
export async function loadDraft(id: string): Promise<WizardState> {
	return parseDraft(await charDb.getDraftState(id));
}

/** finishDraft found the character already created, so there's nothing to finish. */
export class DraftAlreadyFinished extends Error {
	/**
	 * @param id - The character.
	 */
	constructor(id: string) {
		super(`Character ${id} isn't a draft`);
		this.name = "DraftAlreadyFinished";
	}
}

/** finishDraft found a step whose picks don't make a playable character. */
export class DraftIncomplete extends Error {
	/** The step to go back to (its index in WIZARD_STEPS). */
	readonly step: number;

	/**
	 * @param step - The step's index.
	 */
	constructor(step: number) {
		super(`Draft step ${step} isn't finished`);
		this.name = "DraftIncomplete";
		this.step = step;
	}
}

/** finishDraft found content the draft uses missing (its source was switched off or removed). */
export class DraftContentMissing extends Error {
	/** The content ids that didn't load. */
	readonly ids: string[];

	/**
	 * @param ids - The content ids that didn't load.
	 */
	constructor(ids: string[]) {
		super(`Draft content missing: ${ids.join(", ")}`);
		this.name = "DraftContentMissing";
		this.ids = ids;
	}
}

/**
 * Turns a finished draft into a character: classes and subclasses, hit
 * points for every level, a feature row for the background bonus and each
 * choice, starting equipment and gold, the tool proficiencies picked with it, cantrips and spells, spell slots and
 * class skills, and the spell lists switched to; then clears the draft flag. Missing choices are kept as open choices, to make later on the sheet.
 *
 * Side effects: writes the characters row, characterClasses, characterHpRolls,
 * characterFeatures, characterState and characterSettings, in one transaction.
 *
 * Picks for choices the draft no longer has (a lowered level) are left out.
 *
 * @param id - The draft character.
 * @param draft - The draft.
 * @param content - The builder content.
 * @returns Resolves when saved.
 * @throws DraftAlreadyFinished when the character isn't a draft any more (it was already created).
 * @throws DraftIncomplete when a required step isn't finished or an Ability Score Improvement isn't valid.
 * @throws DraftContentMissing when a class, subclass, species or background it uses isn't loaded.
 * @throws When a read or write fails (nothing is saved).
 */
export async function finishDraft(id: string, draft: WizardState, content: BuilderContent): Promise<void> {
	const existing = await charDb.getCharacter(id);
	if (!existing.isDraft) throw new DraftAlreadyFinished(id);
	const missing = draftContentIds({ ...draft, choices: {}, equipmentPicks: {} }).filter(
		(cid) => ![content.classes, content.subclasses, content.races, content.backgrounds].some((rows) => rows.some((r) => r.id === cid)),
	);
	if (missing.length) throw new DraftContentMissing(missing);
	const state: WizardState = { ...draft, choices: activeChoices(draft, content) };
	// A multiclass short of its 13s is allowed: Review warns about it and the player decides.
	const problem = draftProblemStep(state, content);
	if (problem !== null) throw new DraftIncomplete(problem);
	const conMod = abilityModifier(draftScores(state, content).CON);
	const classRows = state.classes
		.map((bc) => ({ bc, cls: content.classes.find((c) => c.id === bc.classId) }))
		.filter((x): x is { bc: WizardState["classes"][number]; cls: ContentClass } => !!x.cls);
	const hp = startingHp(classRows.map(({ bc, cls }) => ({ classId: cls.id, hitDie: cls.hitDie, level: bc.level })), state.hpRolls);
	const background = content.backgrounds.find((b) => b.id === state.backgroundId);
	const equipment = draftEquipment(state, content);
	// A pack's contents are found by name, so items kept from a switched-off source stay out.
	const switchedOff = new Set(content.ownedOnlyItems);
	const { inventory, gp } = startingInventory([equipment.cls, equipment.background], state.equipmentPicks, content.items.filter((i) => !switchedOff.has(i.id)));
	let known: KnownSpellEntry[] = [];
	const rows: Omit<CharacterFeature, "id">[] = [];
	if (background && Object.values(state.bonus).some((v) => (v ?? 0) > 0)) {
		const bgAsi = jsonList(background.featureIds).find((fid) => content.features[fid]?.featureType === "BACKGROUND_ASI") ?? null;
		const summary = choiceSummary({ scores: state.bonus }, {});
		rows.push({
			characterId: id,
			grantSource: "background",
			sourceContentId: bgAsi,
			grantedById: bgAsi,
			grantedAtLevel: 1,
			isAutomatic: true,
			chosenOptions: { via: bgAsi, slotKey: "background:bonus", summary } satisfies ChoiceOptions,
			mechanicalEffectsOverride: bonusEffects(state.bonus, "background"),
			snapshot: null,
			name: "Ability Score Increases",
			description: summary,
		});
	}
	rows.push(...toolProficiencyRows(id, equipment, state.equipmentPicks));
	for (const slot of draftChoices(state, content)) {
		const value = state.choices[slot.key];
		if (!value) continue;
		known = withChosenSpells(known, slot, value, content);
		rows.push(...choiceFeatureRows(id, slot, value, content, slotCharacterLevel(state, slot)));
	}
	// Class skills are a feature row like every other pick, so the sheet can say the class gave them.
	const skills = skillChoice(state, content);
	if (skills) rows.push(...choiceFeatureRows(id, skills.slot, { ids: pickedSkills(state, content) }, content, 1));
	const maxHp = hpTotal(hp, conMod) + draftFeatureHp(state, content);
	const charState: CharacterState = {
		currentHp: maxHp,
		tempHp: 0,
		exhaustionLevel: 0,
		inventory,
		spellSlots: spellSlotsFor(classRows.map(({ bc, cls }) => ({ casterType: cls.casterType, level: bc.level })), {}),
		knownSpells: known,
		classResources: {},
		conditions: [],
		loadouts: [],
		deathSaveSuccesses: 0,
		deathSaveFailures: 0,
		inCombat: false,
		activeTransformId: null,
		transformTempHp: null,
		skillEntries: [],
		quickAccessPins: [],
		hitDiceUsed: {},
		inspiration: false,
		maxHpOverride: null,
		numberOverrides: {},
		activeSpells: [],
		money: { ...EMPTY_PURSE, gp },
		combat: EMPTY_COMBAT,
	};
	// Level up starts on the spell lists picked here. Classes since removed from the draft are left out.
	const spellLists = Object.fromEntries(Object.entries(state.spellLists).filter(([classId]) => state.classes.some((c) => c.classId === classId)));
	const openChoices = draftOpenChoices(state, content);
	const settings =
		Object.keys(spellLists).length || openChoices.length
			? { ...(await charDb.getCharacterSettings(id)), ...(Object.keys(spellLists).length ? { spellLists } : {}), ...(openChoices.length ? { openChoices } : {}) }
			: null;
	await inTransaction(async (tx) => {
		for (const [order, { bc, cls }] of classRows.entries()) await charDb.upsertCharacterClass(id, cls.id, bc.level, order, bc.subclassId, tx);
		for (const h of hp) {
			await charDb.addHpRoll({ characterId: id, classId: h.classId, characterLevel: h.characterLevel, method: h.method, rollValue: h.rollValue, conModifierSnapshot: conMod }, tx);
		}
		for (const row of rows) await charDb.addCharacterFeature(row, tx);
		await charDb.saveCharacterState(id, charState, tx);
		if (settings) await charDb.saveCharacterSettings(id, settings, tx);
		await charDb.updateCharacterIdentity(id, {
			name: state.name.trim(),
			raceId: state.raceId,
			backgroundId: state.backgroundId,
			baseAbilityScores: baseScores(state),
			isDraft: false,
			details: { ...existing.details, ...cleanDetails(state.details) },
		}, tx);
		await charDb.saveDraftState(id, null, { name: state.name.trim(), raceId: state.raceId, backgroundId: state.backgroundId }, tx);
	});
}

/**
 * The character level a draft's choice slot is made at (its class's levels come after the earlier classes').
 *
 * @param state - The draft.
 * @param slot - The slot.
 * @returns The character level.
 */
function slotCharacterLevel(state: WizardState, slot: ChoiceSlot): number {
	let before = 0;
	for (const c of state.classes) {
		if (c.classId === slot.classId) return before + slot.level;
		before += c.level;
	}
	return slot.level;
}

/**
 * Drops empty detail fields.
 *
 * @param details - The draft's details.
 * @returns Only the fields with text.
 */
function cleanDetails(details: WizardState["details"]): WizardState["details"] {
	const out: WizardState["details"] = {};
	for (const [k, v] of Object.entries(details) as [keyof WizardState["details"], string | undefined][]) if (v && v.trim()) out[k] = v.trim();
	return out;
}

