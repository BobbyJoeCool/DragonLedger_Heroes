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
import { abilityModifier, SKILLS } from "../engine/abilities";
import { addItem, isPack, unpackPack } from "../engine/inventory";
import { EMPTY_PURSE } from "../engine/money";
import { EMPTY_COMBAT } from "../engine/vitals";
import { jsonList } from "../engine/compendium";
import { SKILL_NAMES } from "../engine/skills";
import {
	ABILITY_FULL,
	coreTraits,
	equipmentOptions,
	hpTotal,
	levelChoices,
	itemStackSize,
	matchItem,
	spellSlotsFor,
	startingHp,
	type ChoiceClass,
	type ChoiceSlot,
} from "../engine/builder";
import { baseScores, finalScores, parseDraft, type ChoiceValue, type WizardState } from "../screens/wizard/WizardState";
import type { AbilityKey, CharacterFeature, CharacterState, InventoryEntry, KnownSpellEntry, SkillEntry } from "../types/character";
import type { AbilityScoreBonusEffect } from "../types/mechanicalEffects";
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
	/** Class, subclass, species and background feature rows by id (progressions, tables, core traits). */
	features: Record<string, ContentFeature>;
	spells: ContentSpell[];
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
	return {
		classes: shownClasses,
		subclasses: shownSubclasses,
		races: shownRaces,
		backgrounds: shownBackgrounds,
		feats: shown(feats),
		features,
		spells: shown(spells),
		items: shown(items),
		totals: { classes: classes.length, races: races.length, backgrounds: backgrounds.length },
	};
}

/**
 * A class as `levelChoices` needs it.
 *
 * @param cls - The class row.
 * @returns The choice class.
 */
export function choiceClass(cls: ContentClass): ChoiceClass {
	return { classId: cls.id, progression: cls.progression, caster: !!cls.casterType && cls.casterType !== "NONE" };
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
 * level, without the subclass (picked on the Class step).
 *
 * @param state - The draft.
 * @param content - The builder content.
 * @returns The choices, first class first.
 */
export function draftChoices(state: WizardState, content: BuilderContent): ChoiceSlot[] {
	const out: ChoiceSlot[] = [];
	for (const bc of state.classes) {
		const cls = content.classes.find((c) => c.id === bc.classId);
		if (!cls) continue;
		out.push(...levelChoices(choiceClass(cls), content.features, 0, bc.level).filter((s) => s.kind !== "subclass"));
	}
	return out;
}

/**
 * The draft's picks for the choices its classes and levels still bring. A pick
 * for a slot that's gone (the level was lowered, or the class removed) is
 * dropped, so it can't count toward scores or hit points.
 *
 * @param state - The draft.
 * @param content - The builder content.
 * @returns The picks still in use.
 */
export function activeChoices(state: WizardState, content: BuilderContent): WizardState["choices"] {
	const keys = new Set(draftChoices(state, content).map((s) => s.key));
	return Object.fromEntries(Object.entries(state.choices).filter(([k]) => keys.has(k)));
}

/**
 * Content ids a draft refers to (classes, subclasses, species, background,
 * picked feats, spells and weapons), so the builder still loads them when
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
	const background = content.backgrounds.find((b) => b.id === state.backgroundId);
	const fromBackground = jsonList(background?.skillProficiencies).join(" ").toLowerCase();
	const options = (
		/\bany\b/i.test(text) || !list.trim() ? all : all.filter((name) => list.replace(/\s+/g, "").toLowerCase().includes(name.replace(/\s+/g, "").toLowerCase()))
	).filter((name) => !fromBackground.includes(name.toLowerCase()));
	return { slot: { key: `${cls.id}:skills:1`, kind: "skills", classId: cls.id, level: 1, count: Math.min(parseInt(m[1], 10), options.length), featureId: null }, options };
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
 * a feat (taken at an ASI, as a Fighting Style or as an Epic Boon), or the
 * weapons mastered. Cantrips and spells save no rows (they go in the spell list).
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
	if (value.scores && (slot.kind === "asi" || slot.kind === "epicBoon")) {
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
	return [];
}

/**
 * A weapon's mastery property name ("Sap"), from its properties.
 *
 * @param item - The item.
 * @returns The name, or null when it has none.
 */
export function masteryOf(item: Pick<ContentItem, "weaponProperties">): string | null {
	try {
		const props = JSON.parse(item.weaponProperties ?? "[]") as { property?: { name?: string; type?: string | null } }[];
		return props.find((p) => p.property?.type === "Mastery")?.property?.name ?? null;
	} catch {
		return null;
	}
}

/**
 * Inventory and gold from the starting equipment options picked. Packs are
 * unpacked into their contents; names that match no item become custom items.
 *
 * @param lines - The equipment lines (class, background) with the option picked in each.
 * @param items - Every item.
 * @returns The inventory and gold pieces.
 */
export function startingInventory(lines: { text: string | null | undefined; option: string | null }[], items: ContentItem[]): { inventory: InventoryEntry[]; gp: number } {
	let inventory: InventoryEntry[] = [];
	let gp = 0;
	for (const line of lines) {
		const option = equipmentOptions(line.text).find((o) => o.key === line.option);
		if (!option) continue;
		gp += option.gp;
		for (const { quantity, name } of option.items) {
			const item = matchItem(name, items);
			if (item && isPack(item)) {
				for (let i = 0; i < quantity; i++) inventory = unpackPack(inventory, item, items, null).inventory;
			} else if (item) {
				// "20 Arrows" is one "Arrows (20)": count stacks, not pieces, unless the line named the stack itself.
				const stack = itemStackSize(item.name);
				const stacks = stack > 1 && itemStackSize(name) === 1 ? Math.max(1, Math.round(quantity / stack)) : quantity;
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
						customName: name,
						custom: { type: "Gear", weight: 0, costCp: 0, description: null },
					},
				];
			}
		}
	}
	return { inventory, gp };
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
 * Creates the draft character the builder saves into.
 *
 * Side effect: inserts the character (isDraft = 1) and its state and settings rows.
 *
 * @param state - The draft so far.
 * @returns The new character's id.
 * @throws When an insert fails.
 */
export async function createDraft(state: WizardState): Promise<string> {
	const character = await charDb.createCharacter({ name: draftName(state), baseAbilityScores: baseScores(state) });
	await saveDraft(character.id, state);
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
 * choice, starting equipment and gold, cantrips and spells, spell slots and
 * class skills; then clears the draft flag. Missing choices are left for later.
 *
 * Side effects: writes the characters row, characterClasses, characterHpRolls,
 * characterFeatures and characterState, in one transaction.
 *
 * Picks for choices the draft no longer has (a lowered level) are left out.
 *
 * @param id - The draft character.
 * @param draft - The draft.
 * @param content - The builder content.
 * @returns Resolves when saved.
 * @throws DraftAlreadyFinished when the character isn't a draft any more (it was already created).
 * @throws DraftContentMissing when a class, subclass, species or background it uses isn't loaded.
 * @throws When a read or write fails (nothing is saved).
 */
export async function finishDraft(id: string, draft: WizardState, content: BuilderContent): Promise<void> {
	const existing = await charDb.getCharacter(id);
	if (!existing.isDraft) throw new DraftAlreadyFinished(id);
	const missing = draftContentIds({ ...draft, choices: {} }).filter(
		(cid) => ![content.classes, content.subclasses, content.races, content.backgrounds].some((rows) => rows.some((r) => r.id === cid)),
	);
	if (missing.length) throw new DraftContentMissing(missing);
	const state: WizardState = { ...draft, choices: activeChoices(draft, content) };
	const scores = finalScores(state);
	const conMod = abilityModifier(scores.CON);
	const classRows = state.classes
		.map((bc) => ({ bc, cls: content.classes.find((c) => c.id === bc.classId) }))
		.filter((x): x is { bc: WizardState["classes"][number]; cls: ContentClass } => !!x.cls);
	const hp = startingHp(classRows.map(({ bc, cls }) => ({ classId: cls.id, hitDie: cls.hitDie, level: bc.level })), state.hpRolls);
	const background = content.backgrounds.find((b) => b.id === state.backgroundId);
	const firstClass = classRows[0]?.cls;
	const { inventory, gp } = startingInventory(
		[
			{ text: classEquipmentText(firstClass, content.features), option: state.classEquipment },
			{ text: background?.equipment, option: state.backgroundEquipment },
		],
		content.items,
	);
	const known: KnownSpellEntry[] = [];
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
	for (const slot of draftChoices(state, content)) {
		const value = state.choices[slot.key];
		if (!value) continue;
		if (slot.kind === "cantrips" || slot.kind === "spells") {
			for (const spellId of value.ids ?? []) {
				const spell = content.spells.find((s) => s.id === spellId);
				if (!spell || known.some((k) => k.contentId === spellId && k.sourceClassId === slot.classId)) continue;
				known.push({ contentId: spellId, isPrepared: true, source: "class", sourceClassId: slot.classId, usesSlot: spell.level > 0 });
			}
			continue;
		}
		rows.push(...choiceFeatureRows(id, slot, value, content, slotCharacterLevel(state, slot)));
	}
	const skillEntries: SkillEntry[] = pickedSkills(state, content)
		.map((name) => Object.entries(SKILL_NAMES).find(([, n]) => n === name)?.[0])
		.filter((key): key is string => !!key)
		.map((key) => ({ id: key, kind: "skill", baseKey: key, name: null, ability: SKILLS[key] ?? "STR", proficiency: "full", description: null }));
	const maxHp = hpTotal(hp, conMod);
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
		skillEntries,
		quickAccessPins: [],
		hitDiceUsed: {},
		inspiration: false,
		maxHpOverride: null,
		money: { ...EMPTY_PURSE, gp },
		combat: EMPTY_COMBAT,
	};
	await inTransaction(async () => {
		for (const [order, { bc, cls }] of classRows.entries()) await charDb.upsertCharacterClass(id, cls.id, bc.level, order, bc.subclassId);
		for (const h of hp) {
			await charDb.addHpRoll({ characterId: id, classId: h.classId, characterLevel: h.characterLevel, method: h.method, rollValue: h.rollValue, conModifierSnapshot: conMod });
		}
		for (const row of rows) await charDb.addCharacterFeature(row);
		await charDb.saveCharacterState(id, charState);
		await charDb.updateCharacterIdentity(id, {
			name: state.name.trim(),
			raceId: state.raceId,
			backgroundId: state.backgroundId,
			baseAbilityScores: baseScores(state),
			isDraft: false,
			details: { ...existing.details, ...cleanDetails(state.details) },
		});
		await charDb.saveDraftState(id, null, { name: state.name.trim(), raceId: state.raceId, backgroundId: state.backgroundId });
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

