/**
 * The Zustand store with the character list and the open character: their
 * rows, what their features, items, active spells and conditions add up to, and the actions that save
 * changes. Actions write to the database and then update the store.
 */

import { create } from "zustand";
import { newId } from "../utils/uuid";
import type {
	MoneyLogEntry,
	Character,
	CharacterClass,
	CharacterCompanion,
	CharacterDetails,
	CharacterFeature,
	CharacterHpRoll,
	CharacterNote,
	CharacterSettings,
	CharacterState,
	CharacterTransform,
	ConditionEntry,
	InventoryEntry,
	KnownSpellEntry,
	ClassResourcePool,
	SpellSlotLevel,
	NewCharacterInput,
	NumberOverrides,
	AbilityScores,
	RollHistoryEntry,
} from "../types/character";
import { deletePortrait } from "../data/portraits";
import * as charDb from "../db/characterDb";
import { inTransaction, type Writer } from "../db/transaction";
import {
	resolveSourcedEffects,
	type ResolvedEffects,
} from "../engine/mechanicalEffects";
import { abilityModifier, effectiveAbilityScores } from "../engine/abilities";
import { effectiveMaxHp, maxHp } from "../engine/hp";
import { trackedUseEffects } from "../engine/features";
import { characterEffectList, withEditedText, type RuleFeature } from "../engine/featureText";
import { countingItemEffects } from "../engine/itemEffects";
import { activeSpellsOf } from "../engine/activeSpells";
import { conditionsWithin, countingConditionEffects, type ConditionRows } from "../engine/conditionEffects";
import { countingSpellEffects } from "../engine/spellEffects";
import type { ContentItem, ContentSpell } from "../types/content";
import { loadGear, loadItemRows, loadSpellRows, type Gear } from "../data/gear";
import { loadRuleFeatures } from "../data/ruleFeatures";
import { useContentStore } from "./contentStore";
import { normalizeVitals } from "../engine/vitals";
import { queueSettled } from "../data/characterQueue";

interface CharacterStore {
	characters: Character[];
	/** Whether the list was read. The first characters in it aren't new ones, so Home doesn't light up their cards. */
	listLoaded: boolean;
	/** The sample characters being added on a new install. They aren't the player's new characters either. */
	sampleIds: string[];
	activeCharacterId: string | null;
	activeCharacter: Character | null;
	activeState: CharacterState | null;
	activeClasses: CharacterClass[];
	activeFeatures: CharacterFeature[];
	/** The features the active character's class, subclass, species and background give, read for the numbers in their text. */
	activeRules: RuleFeature[];
	/** Item rows by content id for everything in the active character's inventory, for what the items do to its numbers. */
	activeItems: Record<string, ContentItem>;
	/** Rows of the spells active on the open character, by content id. */
	activeSpellRows: Record<string, ContentSpell>;
	/** Every condition row by content id, for what the character's conditions do. */
	activeConditionRows: ConditionRows;
	activeHpRolls: CharacterHpRoll[];
	activeCompanions: CharacterCompanion[];
	activeTransforms: CharacterTransform[];
	activeNotes: CharacterNote[];
	activeSettings: CharacterSettings;
	resolvedEffects: ResolvedEffects | null;
	effectiveScores: AbilityScores | null;
	computedMaxHp: number;
	characterLevel: number;

	/**
	 * Reads every character from the database into `characters`.
	 *
	 * @returns Resolves when the list is in the store.
	 * @throws When the database can't be read.
	 */
	loadCharacterList: () => Promise<void>;
	loadCharacter: (id: string) => Promise<void>;
	/**
	 * Reads the active character's rules features and items again and works its
	 * numbers out from them, after the rules content changed. Its state isn't touched.
	 *
	 * Side effect: reads the content tables.
	 */
	refreshRules: () => Promise<void>;
	clearActiveCharacter: () => void;
	createCharacter: (input: NewCharacterInput) => Promise<Character>;
	/**
	 * Deletes a character and reloads Home's list. With `onlyDraft`, one that's no longer a draft is left alone.
	 * Side effect: deletes its rows.
	 */
	deleteCharacter: (id: string, options?: { onlyDraft?: boolean }) => Promise<void>;
	/**
	 * Changes a listed character's name or details from Home (any character,
	 * not only the open one). The list and, when it is open, the active
	 * character change at once; the old values come back if the write fails.
	 *
	 * Side effect: writes the characters row.
	 *
	 * @throws When the write fails (after putting the old values back).
	 */
	updateListedCharacter: (id: string, fields: { name?: string; details?: CharacterDetails }) => Promise<void>;
	/**
	 * Saves Home's My order. The list is reordered at once; it is reloaded from
	 * the database if the write fails.
	 *
	 * Side effect: writes characters.sortOrder.
	 *
	 * @throws When the write fails.
	 */
	reorderCharacters: (ids: string[]) => Promise<void>;
	/**
	 * Saves identity fields of the open character, reloads it, and puts the
	 * saved character in the Home list.
	 *
	 * Side effect: writes the characters row.
	 *
	 * @throws When the write or the reload fails.
	 */
	updateIdentity: (
		fields: Parameters<typeof charDb.updateCharacterIdentity>[1],
	) => Promise<void>;

	/**
	 * Saves the character's state, made consistent first (normalizeVitals: Unconscious at 0 HP,
	 * death saves cleared above 0, concentration ended when incapacitated). When the numbers set by
	 * hand or the inventory changed, the ability scores and maximum HP follow, and current HP stays within the maximum.
	 * Side effects: writes characterState; reads the rows of items that are new to the character. Does nothing with no active character.
	 */
	/**
	 * Saves the play state and updates the numbers that follow it.
	 * Side effects: writes characterState, and a rollHistory row in the same transaction when `log` gives one, so a
	 * change that has to be undoable is never saved without its entry. Does nothing with no active character.
	 */
	saveState: (state: CharacterState, log?: (saved: CharacterState, computedMaxHp: number) => Omit<RollHistoryEntry, "id" | "createdAt" | "characterId">) => Promise<void>;
	updateHp: (currentHp: number, tempHp?: number) => Promise<void>;
	updateInventory: (inventory: InventoryEntry[]) => Promise<void>;
	updateSpellSlots: (slots: Record<string, SpellSlotLevel>) => Promise<void>;
	updateKnownSpells: (spells: KnownSpellEntry[]) => Promise<void>;
	updateConditions: (conditions: ConditionEntry[]) => Promise<void>;
	updateResources: (
		resources: Record<string, ClassResourcePool>,
	) => Promise<void>;
	updateExhaustion: (level: number) => Promise<void>;
	updateDeathSaves: (successes: number, failures: number) => Promise<void>;
	toggleCombat: () => Promise<void>;

	upsertClass: (
		classId: string,
		level: number,
		order: number,
		subclassId?: string | null,
	) => Promise<void>;
	removeClass: (classId: string) => Promise<void>;
	/**
	 * Adds a feature row (custom features from the Notes pane) and reloads the character.
	 * Side effect: inserts a characterFeatures row.
	 */
	addFeature: (feature: Omit<CharacterFeature, "id">) => Promise<string>;
	/**
	 * Removes a feature row and reloads the character, lowering current HP to the maximum when the feature had raised it.
	 * Side effects: deletes a characterFeatures row; may write characterState.
	 */
	removeFeature: (id: string) => Promise<void>;
	addHpRoll: (roll: Omit<CharacterHpRoll, "id">) => Promise<void>;
	upsertNote: (note: Omit<CharacterNote, "updatedAt">) => Promise<void>;
	removeNote: (id: string) => Promise<void>;
	/**
	 * Saves the character's settings and re-resolves its effects (tracked feature uses are resources).
	 * The store updates before the write, so other settings changes build on these.
	 * Side effect: writes characterSettings. Does nothing with no active character.
	 */
	saveSettings: (settings: CharacterSettings) => Promise<void>;
	/**
	 * Saves the Notes pane's character details and cards for a character (the
	 * active one when no id is given), updating the store when it's still active.
	 * Side effect: writes characters.details. Does nothing with no character.
	 */
	saveDetails: (details: CharacterDetails, characterId?: string) => Promise<void>;
	updateCompanionHp: (companionId: string, currentHp: number) => Promise<void>;
	addQuickAccessPin: (pin: Omit<import("../types/character").QuickAccessPin, "id">) => Promise<void>;
	removeQuickAccessPin: (pinId: string) => Promise<void>;
	/**
	 * Adds a roll (or HP change) to the active character's Roll history.
	 * Side effect: inserts a rollHistory row. Does nothing with no active character.
	 *
	 * @returns The new row's id, or undefined with no active character.
	 */
	recordRoll: (entry: Omit<RollHistoryEntry, "id" | "createdAt" | "characterId">) => Promise<string | undefined>;
	/**
	 * Saves a state whose money changed (with any inventory change, e.g. a
	 * purchase) and adds the change to the money log, with the new purse as `after`.
	 * Side effects: writes characterState and inserts a moneyLog row. Does nothing with no active character.
	 */
	saveMoneyChange: (state: CharacterState, log: Pick<MoneyLogEntry, "kind" | "coins" | "note">) => Promise<void>;
}

/**
 * The character's total level across its classes.
 *
 * @param classes - The character's classes.
 * @returns The sum of their levels.
 */
function computeLevel(classes: CharacterClass[]): number {
	return classes.reduce((sum, c) => sum + c.level, 0);
}

/**
 * Resolves the mechanical effects of a character's features (saved ones and
 * the ones their rules text gives), of the items they wear, hold or are
 * attuned to, of the spells active on them and of their conditions, plus the uses tracked on features in the Notes pane, which become resources.
 *
 * @param features - The character's features.
 * @param rules - The features their class, subclass, species and background give.
 * @param classes - The character's classes (for scaling).
 * @param settings - The character's settings (feature overrides).
 * @param byHand - The numbers the player set by hand.
 * @param gear - What the character carries, the spells active on them and their conditions.
 * @returns The resolved effects.
 */
function resolveAllEffects(
	features: CharacterFeature[],
	rules: RuleFeature[],
	classes: CharacterClass[],
	settings: CharacterSettings,
	byHand: NumberOverrides,
	gear: Gear,
): ResolvedEffects {
	const overrides = settings.featureOverrides;
	const counting = characterEffectList(withEditedText(features, overrides), rules, classes, overrides).filter((e) => !e.off);
	const items = countingItemEffects(gear.inventory, gear.items, classes, overrides);
	const spells = countingSpellEffects(gear.activeSpells, gear.spells, classes, overrides);
	const conditions = countingConditionEffects(gear.conditions, gear.conditionRows, classes, overrides);
	const uses = trackedUseEffects(overrides).map((effect) => ({ effect, source: null }));
	return resolveSourcedEffects([...counting, ...items, ...spells, ...conditions, ...uses], computeLevel(classes), byHand);
}

/**
 * A character's ability scores with their features and items applied, the way the
 * sheet works them out, for a character that isn't open (the Compendium's
 * drag-limit check).
 *
 * @param character - The character.
 * @param classes - Their classes.
 * @param features - Their features.
 * @param settings - Their settings.
 * @param rules - The features their class, subclass, species and background give.
 * @param byHand - Their numbers set by hand.
 * @param gear - What they carry and the spells active on them.
 * @returns The effective scores.
 */
export function effectiveScoresFor(
	character: Character,
	classes: CharacterClass[],
	features: CharacterFeature[],
	settings: CharacterSettings,
	rules: RuleFeature[],
	byHand: NumberOverrides,
	gear: Gear,
): AbilityScores {
	return effectiveAbilityScores(character.baseAbilityScores, resolveAllEffects(features, rules, classes, settings, byHand, gear));
}

/**
 * A character's maximum HP from their rows (HP rolls, Constitution, features
 * and items), before any maximum set by hand.
 *
 * @param character - The character.
 * @param classes - Their classes.
 * @param features - Their features.
 * @param hpRolls - Their HP rolls.
 * @param settings - Their settings.
 * @param rules - The features their class, subclass, species and background give.
 * @param byHand - Their numbers set by hand (Constitution counts here).
 * @param gear - What they carry and the spells active on them (an Amulet of Health changes Constitution).
 * @returns The maximum.
 */
export function computedMaxHpFor(
	character: Pick<Character, "baseAbilityScores">,
	classes: CharacterClass[],
	features: CharacterFeature[],
	hpRolls: Pick<CharacterHpRoll, "rollValue">[],
	settings: CharacterSettings,
	rules: RuleFeature[],
	byHand: NumberOverrides,
	gear: Gear,
): number {
	const resolved = resolveAllEffects(features, rules, classes, settings, byHand, gear);
	return maxHp(hpRolls, abilityModifier(effectiveAbilityScores(character.baseAbilityScores, resolved).CON), resolved);
}

/**
 * Lowers a character's saved current HP to a new, lower maximum. It reads the
 * saved state inside the transaction, so damage that was still being saved
 * when the maximum changed isn't lost.
 *
 * Side effects: reads characterState and may write it.
 *
 * @param id - The character.
 * @param computedMax - The maximum worked out from their rows.
 * @param tx - The transaction's writer.
 * @returns Resolves when written.
 * @throws When the read or write fails.
 */
async function capCurrentHp(id: string, computedMax: number, tx: Writer): Promise<void> {
	const state = await charDb.getCharacterState(id);
	const max = effectiveMaxHp(computedMax, state.maxHpOverride);
	if (state.currentHp > max) await charDb.saveCharacterState(id, { ...state, currentHp: max }, tx);
}

/**
 * Which conditions a character has, to tell whether they changed. The time they have left changes nothing else.
 *
 * @param state - The state, or null.
 * @returns Their ids in one text.
 */
function conditionIds(state: Pick<CharacterState, "conditions"> | null): string {
	return (state?.conditions ?? []).map((c) => c.conditionContentId).join("|");
}

/** The parts of a character's state that change their numbers. */
type NumberState = Pick<CharacterState, "numberOverrides" | "inventory" | "activeSpells" | "conditions">;

/**
 * What the open character has on them, with other parts of the state than the ones they have now.
 *
 * @param change - The parts that are different.
 * @returns The gear.
 */
function activeGear(change: Partial<NumberState> = {}): Gear {
	const { activeConditionRows, activeItems, activeSpellRows, activeState } = useCharacterStore.getState();
	return { inventory: change.inventory ?? activeState?.inventory ?? [], items: activeItems, activeSpells: change.activeSpells ?? activeSpellsOf(activeState), spells: activeSpellRows, conditions: change.conditions ?? activeState?.conditions ?? [], conditionRows: activeConditionRows };
}

/**
 * What the open character's numbers come to when parts of their state are different.
 *
 * @param change - The numbers set by hand, inventory, active spells or conditions; the ones they have now when left out.
 * @returns The effects, ability scores and maximum HP the sheet uses.
 */
export function activeNumbersWith(change: Partial<NumberState>): Pick<CharacterStore, "resolvedEffects" | "effectiveScores" | "computedMaxHp"> {
	const { activeCharacter, activeClasses, activeFeatures, activeHpRolls, activeRules, activeSettings, activeState } = useCharacterStore.getState();
	const resolvedEffects = resolveAllEffects(activeFeatures, activeRules, activeClasses, activeSettings, change.numberOverrides ?? activeState?.numberOverrides ?? {}, activeGear(change));
	const effectiveScores = activeCharacter ? effectiveAbilityScores(activeCharacter.baseAbilityScores, resolvedEffects) : null;
	return { resolvedEffects, effectiveScores, computedMaxHp: maxHp(activeHpRolls, effectiveScores ? abilityModifier(effectiveScores.CON) : 0, resolvedEffects) };
}

export const useCharacterStore = create<CharacterStore>((set, get) => ({
	characters: [],
	listLoaded: false,
	sampleIds: [],
	activeCharacterId: null,
	activeCharacter: null,
	activeState: null,
	activeClasses: [],
	activeFeatures: [],
	activeRules: [],
	activeItems: {},
	activeSpellRows: {},
	activeConditionRows: {},
	activeHpRolls: [],
	activeCompanions: [],
	activeTransforms: [],
	activeNotes: [],
	activeSettings: {},
	resolvedEffects: null,
	effectiveScores: null,
	computedMaxHp: 0,
	characterLevel: 0,

	loadCharacterList: async () => {
		const characters = await charDb.getAllCharacters();
		set({ characters, listLoaded: true });
	},

	loadCharacter: async (id) => {
		// A Compendium addition still saving to this character finishes first, so the sheet doesn't load the old state.
		await queueSettled(id);
		const [character, state, classes, features, hpRolls, companions, transforms, notes, settings] =
			await Promise.all([
				charDb.getCharacter(id),
				charDb.getCharacterState(id),
				charDb.getCharacterClasses(id),
				charDb.getCharacterFeatures(id),
				charDb.getCharacterHpRolls(id),
				charDb.getCharacterCompanions(id),
				charDb.getCharacterTransforms(id),
				charDb.getCharacterNotes(id),
				charDb.getCharacterSettings(id),
			]);

		const level = computeLevel(classes);
		const [rules, gear] = await Promise.all([loadRuleFeatures(character, classes), loadGear(state)]);
		const resolved = resolveAllEffects(features, rules, classes, settings, state.numberOverrides, gear);
		const scores = effectiveAbilityScores(character.baseAbilityScores, resolved);
		const hp = maxHp(hpRolls, abilityModifier(scores.CON), resolved);

		set({
			activeCharacterId: id,
			activeCharacter: character,
			activeState: state,
			activeClasses: classes,
			activeFeatures: features,
			activeRules: rules,
			activeItems: gear.items,
			activeSpellRows: gear.spells,
			activeConditionRows: gear.conditionRows,
			activeHpRolls: hpRolls,
			activeCompanions: companions,
			activeTransforms: transforms,
			activeNotes: notes,
			activeSettings: settings,
			resolvedEffects: resolved,
			effectiveScores: scores,
			computedMaxHp: hp,
			characterLevel: level,
		});
	},

	refreshRules: async () => {
		const { activeCharacterId: id, activeCharacter, activeClasses, activeState } = get();
		if (!id || !activeCharacter) return;
		const [rules, gear] = await Promise.all([loadRuleFeatures(activeCharacter, activeClasses), loadGear({ inventory: activeState?.inventory ?? [], activeSpells: activeSpellsOf(activeState), conditions: activeState?.conditions ?? [] })]);
		const now = get();
		// Another character was opened, or this one was loaded again, while the content was read.
		if (now.activeCharacterId !== id || now.activeCharacter !== activeCharacter || now.activeClasses !== activeClasses) return;
		// Items and spells added while the content was read keep the rows they came with.
		const activeItems = { ...now.activeItems, ...gear.items };
		const activeSpellRows = { ...now.activeSpellRows, ...gear.spells };
		const resolved = resolveAllEffects(now.activeFeatures, rules, activeClasses, now.activeSettings, now.activeState?.numberOverrides ?? {}, {
			inventory: now.activeState?.inventory ?? [],
			items: activeItems,
			activeSpells: activeSpellsOf(now.activeState),
			spells: activeSpellRows,
			conditions: now.activeState?.conditions ?? [],
			conditionRows: gear.conditionRows,
		});
		const scores = effectiveAbilityScores(activeCharacter.baseAbilityScores, resolved);
		set({ activeRules: rules, activeItems, activeSpellRows, activeConditionRows: gear.conditionRows, resolvedEffects: resolved, effectiveScores: scores, computedMaxHp: maxHp(now.activeHpRolls, abilityModifier(scores.CON), resolved) });
	},

	clearActiveCharacter: () => {
		set({
			activeCharacterId: null,
			activeCharacter: null,
			activeState: null,
			activeClasses: [],
			activeFeatures: [],
			activeRules: [],
			activeItems: {},
			activeSpellRows: {},
			activeConditionRows: {},
			activeHpRolls: [],
			activeCompanions: [],
			activeTransforms: [],
			activeNotes: [],
			activeSettings: {},
			resolvedEffects: null,
			effectiveScores: null,
			computedMaxHp: 0,
			characterLevel: 0,
		});
	},

	createCharacter: async (input) => {
		const character = await charDb.createCharacter(input);
		await get().loadCharacterList();
		return character;
	},

	deleteCharacter: async (id, options) => {
		const portrait = get().characters.find((c) => c.id === id)?.portraitUri;
		await charDb.deleteCharacter(id, options);
		// Only after the rows are gone: a failed delete must leave the character whole. A draft never has a picture.
		if (!options?.onlyDraft) deletePortrait(portrait);
		if (get().activeCharacterId === id) get().clearActiveCharacter();
		await get().loadCharacterList();
	},

	updateListedCharacter: async (id, fields) => {
		/**
		 * Puts name/details (and the saved time) on the listed and the active copy of the character.
		 *
		 * @param values - The fields to set.
		 */
		const apply = (values: { name?: string; details?: CharacterDetails; updatedAt?: number }) => {
			set({ characters: get().characters.map((c) => (c.id === id ? { ...c, ...values } : c)) });
			const active = get().activeCharacter;
			if (active?.id === id) set({ activeCharacter: { ...active, ...values } });
		};
		const before = get().characters.find((c) => c.id === id);
		apply(fields);
		let updatedAt: number | null;
		try {
			updatedAt = await charDb.updateCharacterIdentity(id, fields);
		} catch (e) {
			if (before) apply({ name: before.name, details: before.details });
			throw e;
		}
		// Keep Last updated sorting right without reloading the list.
		if (typeof updatedAt === "number") apply({ updatedAt });
	},

	reorderCharacters: async (ids) => {
		const rank = new Map(ids.map((id, i) => [id, i]));
		set({
			characters: get()
				.characters.map((c) => (rank.has(c.id) ? { ...c, sortOrder: rank.get(c.id)! } : c))
				.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt),
		});
		try {
			await charDb.saveCharacterOrder(ids);
		} catch (e) {
			await get().loadCharacterList();
			throw e;
		}
	},

	updateIdentity: async (fields) => {
		const id = get().activeCharacterId;
		if (!id) return;
		await charDb.updateCharacterIdentity(id, fields);
		await get().loadCharacter(id);
		// The Home list shows the saved character too (name, details, Last updated).
		const fresh = get().activeCharacter;
		if (fresh?.id === id) set({ characters: get().characters.map((c) => (c.id === id ? fresh : c)) });
	},

	saveState: async (raw, log) => {
		const id = get().activeCharacterId;
		if (!id) return;
		// Keep 0 HP, death saves, Unconscious and concentration consistent whatever changed.
		let state = normalizeVitals(raw, (c) => conditionsWithin(c, get().activeConditionRows).keys());
		const before = get().activeState;
		// Wearing, taking off or attuning to an item can change any number, and so can a spell or condition that starts or ends.
		const numbersChanged =
			state.inventory !== before?.inventory || state.activeSpells !== before?.activeSpells || conditionIds(state) !== conditionIds(before) || JSON.stringify(state.numberOverrides ?? {}) !== JSON.stringify(before?.numberOverrides ?? {});
		if (numbersChanged) {
			// A lower Constitution lowers the maximum, and current HP can't stay above it.
			const max = effectiveMaxHp(activeNumbersWith(state).computedMaxHp, state.maxHpOverride);
			if (state.currentHp > max) state = { ...state, currentHp: max };
		}
		if (log) await charDb.saveStateWithHistory(id, state, log(state, numbersChanged ? activeNumbersWith(state).computedMaxHp : get().computedMaxHp));
		else await charDb.saveCharacterState(id, state);
		// Worked out after the write, from whatever else changed meanwhile.
		set({ activeState: state, ...(numbersChanged && get().activeCharacterId === id ? activeNumbersWith(state) : {}) });

		// Items and spells the character didn't have before: their rows are read last, so two quick saves are still written in order.
		const { activeItems, activeSpellRows } = get();
		const freshItems = state.inventory.filter((e) => !e.custom && !activeItems[e.itemContentId]);
		const freshSpells = activeSpellsOf(state).filter((s) => !activeSpellRows[s.spellId]);
		if (!numbersChanged || !(freshItems.length || freshSpells.length)) return;
		const [items, spells] = await Promise.all([loadItemRows(freshItems), loadSpellRows(freshSpells)]);
		const now = get();
		if (now.activeCharacterId !== id || !now.activeState || !(Object.keys(items).length || Object.keys(spells).length)) return;
		set({ activeItems: { ...now.activeItems, ...items }, activeSpellRows: { ...now.activeSpellRows, ...spells } });
		set(activeNumbersWith({}));
	},

	updateHp: async (currentHp, tempHp) => {
		const state = get().activeState;
		if (!state) return;
		await get().saveState({ ...state, currentHp, tempHp: tempHp ?? state.tempHp });
	},

	updateInventory: async (inventory) => {
		const state = get().activeState;
		if (!state) return;
		await get().saveState({ ...state, inventory });
	},

	updateSpellSlots: async (spellSlots) => {
		const state = get().activeState;
		if (!state) return;
		await get().saveState({ ...state, spellSlots });
	},

	updateKnownSpells: async (knownSpells) => {
		const state = get().activeState;
		if (!state) return;
		await get().saveState({ ...state, knownSpells });
	},

	updateConditions: async (conditions) => {
		const state = get().activeState;
		if (!state) return;
		await get().saveState({ ...state, conditions });
	},

	updateResources: async (classResources) => {
		const state = get().activeState;
		if (!state) return;
		await get().saveState({ ...state, classResources });
	},

	updateExhaustion: async (exhaustionLevel) => {
		const state = get().activeState;
		if (!state) return;
		await get().saveState({ ...state, exhaustionLevel });
	},

	updateDeathSaves: async (successes, failures) => {
		const state = get().activeState;
		if (!state) return;
		await get().saveState({ ...state, deathSaveSuccesses: successes, deathSaveFailures: failures });
	},

	toggleCombat: async () => {
		const state = get().activeState;
		if (!state) return;
		await get().saveState({ ...state, inCombat: !state.inCombat });
	},

	upsertClass: async (classId, level, order, subclassId) => {
		const id = get().activeCharacterId;
		if (!id) return;
		await charDb.upsertCharacterClass(id, classId, level, order, subclassId);
		await get().loadCharacter(id);
	},

	removeClass: async (classId) => {
		const id = get().activeCharacterId;
		if (!id) return;
		await charDb.removeCharacterClass(id, classId);
		await get().loadCharacter(id);
	},

	addFeature: async (feature) => {
		const featureId = await charDb.addCharacterFeature(feature);
		const id = get().activeCharacterId;
		if (id) await get().loadCharacter(id);
		return featureId;
	},

	removeFeature: async (featureId) => {
		const { activeCharacterId: id, activeCharacter, activeClasses, activeFeatures, activeHpRolls, activeSettings, activeRules, activeState, computedMaxHp } = get();
		const left = activeFeatures.filter((f) => f.id !== featureId);
		// Without a feat like Tough the maximum is lower, and current HP can't stay above it.
		const newMax = activeCharacter ? computedMaxHpFor(activeCharacter, activeClasses, left, activeHpRolls, activeSettings, activeRules, activeState?.numberOverrides ?? {}, activeGear()) : computedMaxHp;
		if (id && newMax < computedMaxHp) {
			// Both or neither: a failed write must not leave HP above the maximum, or say the feat is still there when it isn't.
			await inTransaction(async (tx) => {
				await charDb.removeCharacterFeature(featureId, tx);
				await capCurrentHp(id, newMax, tx);
			});
		} else await charDb.removeCharacterFeature(featureId);
		if (id) await get().loadCharacter(id);
	},

	addHpRoll: async (roll) => {
		await charDb.addHpRoll(roll);
		const id = get().activeCharacterId;
		if (id) await get().loadCharacter(id);
	},

	upsertNote: async (note) => {
		await charDb.upsertNote(note);
		const id = get().activeCharacterId;
		if (id) {
			const notes = await charDb.getCharacterNotes(id);
			set({ activeNotes: notes });
		}
	},

	removeNote: async (noteId) => {
		await charDb.removeNote(noteId);
		const id = get().activeCharacterId;
		if (id) {
			const notes = await charDb.getCharacterNotes(id);
			set({ activeNotes: notes });
		}
	},

	saveSettings: async (settings) => {
		const id = get().activeCharacterId;
		if (!id) return;
		const { activeSettings: was, resolvedEffects, effectiveScores, computedMaxHp } = get();
		const before = was.featureOverrides;
		/**
		 * Runs the write; when it fails, the sheet goes back to what is saved, unless the settings changed again meanwhile.
		 *
		 * @param write - The write.
		 * @returns Resolves when written.
		 * @throws When the write fails.
		 */
		const orBack = async (write: () => Promise<unknown>) => {
			try {
				await write();
			} catch (e) {
				if (get().activeCharacterId === id && get().activeSettings === settings) set({ activeSettings: was, resolvedEffects, effectiveScores, computedMaxHp });
				throw e;
			}
		};
		// Update the store before writing, so any other settings change made
		// meanwhile (pane layout, dice presets) starts from these settings.
		if (settings.featureOverrides === before) {
			set({ activeSettings: settings });
		} else {
			// Tracked feature uses and the switches of features and items live in settings, so the numbers follow them.
			const { activeFeatures, activeRules, activeClasses, activeCharacter, activeHpRolls, activeState } = get();
			const resolved = resolveAllEffects(activeFeatures, activeRules, activeClasses, settings, activeState?.numberOverrides ?? {}, activeGear());
			const scores = activeCharacter ? effectiveAbilityScores(activeCharacter.baseAbilityScores, resolved) : get().effectiveScores;
			const maxBefore = get().computedMaxHp;
			const max = maxHp(activeHpRolls, scores ? abilityModifier(scores.CON) : 0, resolved);
			set({
				activeSettings: settings,
				resolvedEffects: resolved,
				effectiveScores: scores,
				computedMaxHp: max,
			});
			if (max < maxBefore) {
				// An edited custom feature gives fewer hit points now, so current HP may have to come down with it.
				await orBack(() =>
					inTransaction(async (tx) => {
						await charDb.saveCharacterSettings(id, settings, tx);
						await capCurrentHp(id, max, tx);
					}),
				);
				const state = get().activeState;
				if (get().activeCharacterId === id && state) set({ activeState: { ...state, currentHp: Math.min(state.currentHp, effectiveMaxHp(max, state.maxHpOverride)) } });
				return;
			}
		}
		await orBack(() => charDb.saveCharacterSettings(id, settings));
	},

	saveDetails: async (details, characterId) => {
		const id = characterId ?? get().activeCharacter?.id;
		if (!id) return;
		const updatedAt = await charDb.updateCharacterIdentity(id, { details });
		const stamp = typeof updatedAt === "number" ? { updatedAt } : {};
		if (get().activeCharacter?.id === id) set({ activeCharacter: { ...get().activeCharacter!, details, ...stamp } });
		set({ characters: get().characters.map((c) => (c.id === id ? { ...c, details, ...stamp } : c)) });
	},

	updateCompanionHp: async (companionId, currentHp) => {
		await charDb.updateCompanionHp(companionId, currentHp);
		const companions = get().activeCompanions.map((c) =>
			c.id === companionId ? { ...c, currentHp } : c,
		);
		set({ activeCompanions: companions });
	},

	addQuickAccessPin: async (pin) => {
		const state = get().activeState;
		if (!state) return;
		const newPin = { ...pin, id: newId() };
		await get().saveState({
			...state,
			quickAccessPins: [...state.quickAccessPins, newPin],
		});
	},

	removeQuickAccessPin: async (pinId) => {
		const state = get().activeState;
		if (!state) return;
		await get().saveState({
			...state,
			quickAccessPins: state.quickAccessPins.filter((p) => p.id !== pinId),
		});
	},

	recordRoll: async (entry) => {
		const id = get().activeCharacterId;
		if (!id) return undefined;
		return charDb.addRollHistoryEntry({ ...entry, characterId: id });
	},

	saveMoneyChange: async (state, log) => {
		const id = get().activeCharacterId;
		if (!id) return;
		await get().saveState(state);
		await charDb.addMoneyLogEntry({ ...log, characterId: id, after: state.money });
	},
}));

// Rules downloaded or updated while a character is open can change its numbers.
useContentStore.subscribe((now, before) => {
	if (now.revision !== before.revision) void useCharacterStore.getState().refreshRules();
});
