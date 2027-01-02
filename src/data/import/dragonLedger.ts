/**
 * Reads Dragon Ledger JSON (the format characterExport.ts writes). The file
 * may have been edited by hand or cut short, so nothing in it is trusted:
 * broken entries are dropped and missing fields get the app's defaults.
 */

import { switchesByCasting, toActiveSpells } from "../../engine/activeSpells";
import { readNumberOverrides } from "../../engine/byHand";
import { toFreeCasts } from "../../engine/freeCasts";
import { readSpellLists } from "../../engine/spellLists";
import { CUSTOM_SOURCE_ID, type EntryDefinition } from "../../engine/customEntries";
import { readOpenChoices } from "../../engine/openChoices";
import { EXPORT_FORMAT, EXPORT_VERSION, buildExportFile, type CharacterBundle } from "../characterExport";
import { EMPTY_COMBAT, toCombatState } from "../../engine/vitals";
import { EMPTY_PURSE, toPurse } from "../../engine/money";
import {
	ABILITY_KEYS,
	type AbilityScores,
	type CharacterClass,
	type CharacterDetails,
	type CharacterFeature,
	type CharacterHpRoll,
	type CharacterSettings,
	type CharacterState,
	type ConditionEntry,
	type CustomItem,
	type FeatureOverride,
	type InventoryEntry,
	type KnownSpellEntry,
	type QuickAccessPin,
	type SkillEntry,
	SpellSlotLevel,
} from "../../types/character";
import type { MechanicalEffect } from "../../types/mechanicalEffects";
import { ImportError, type ImportedCharacter, type ReadFile } from "./types";

/** A parsed JSON object whose fields haven't been checked. */
type Raw = Record<string, unknown>;

/** The highest total level a character can have. */
const MAX_LEVEL = 20;

/**
 * Whether a value is a plain object.
 *
 * @param v - Any parsed JSON value.
 * @returns True for objects, false for arrays, null and everything else.
 */
function isObject(v: unknown): v is Raw {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * The objects in a list.
 *
 * @param v - Any parsed JSON value.
 * @returns Its object entries; empty when it isn't a list.
 */
function objects(v: unknown): Raw[] {
	return Array.isArray(v) ? v.filter(isObject) : [];
}

/**
 * A value as text.
 *
 * @param v - Any parsed JSON value.
 * @returns The string, or null when it isn't one or is empty.
 */
function text(v: unknown): string | null {
	return typeof v === "string" && v !== "" ? v : null;
}

/**
 * A value as a whole number inside a range.
 *
 * @param v - Any parsed JSON value.
 * @param fallback - Used when it isn't a finite number.
 * @param min - Lowest allowed.
 * @param max - Highest allowed.
 * @returns The number.
 */
function int(v: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
	if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
	return Math.min(max, Math.max(min, Math.trunc(v)));
}

/**
 * Pools keyed by name (spell slots, class resources).
 *
 * @param v - Any parsed JSON value.
 * @returns The entries that have a numeric current and max, current kept within max.
 */
function pools(v: unknown): Record<string, { current: number; max: number }> {
	const out: Record<string, { current: number; max: number }> = {};
	if (!isObject(v)) return out;
	for (const [key, pool] of Object.entries(v)) {
		if (!isObject(pool) || typeof pool.max !== "number") continue;
		const max = int(pool.max, 0);
		out[key] = { current: int(pool.current, max, 0, max), max };
	}
	return out;
}

/**
 * Spell slots, with what a maximum set by hand keeps on them.
 *
 * @param v - Any parsed JSON value.
 * @returns The pools.
 */
function slotPools(v: unknown): Record<string, SpellSlotLevel> {
	return Object.fromEntries(
		Object.entries(pools(v)).map(([key, pool]) => {
			const { over, own } = (v as Record<string, Record<string, unknown>>)[key];
			return [key, { ...pool, ...(typeof over === "number" && over > 0 ? { over: int(over, 0) } : {}), ...(own === null || typeof own === "number" ? { own: own === null ? null : int(own, 0, 0) } : {}) }];
		}),
	);
}

/**
 * Conditions on a character or companion.
 *
 * @param v - Any parsed JSON value.
 * @returns The entries that name a condition.
 */
function conditions(v: unknown): ConditionEntry[] {
	return objects(v)
		.filter((c) => text(c.conditionContentId))
		.map((c) => {
			const d = isObject(c.duration) ? c.duration : null;
			const timed = d && typeof d.amount === "number" && ["rounds", "minutes", "hours", "until_removed"].includes(d.unit as string);
			return {
				conditionContentId: c.conditionContentId as string,
				...(text(c.source) ? { source: c.source as string } : {}),
				...(text(c.notes) ? { notes: c.notes as string } : {}),
				...(timed ? { duration: d as unknown as ConditionEntry["duration"] } : {}),
			};
		});
}

/**
 * A custom item's details.
 *
 * @param v - The file's `custom`.
 * @returns The details, with defaults for what's missing or broken.
 */
function customItem(v: unknown): CustomItem {
	const c: Raw = isObject(v) ? v : {};
	return {
		type: text(c.type) ?? "Gear",
		weight: typeof c.weight === "number" && c.weight >= 0 ? c.weight : 0,
		costCp: int(c.costCp, 0),
		description: text(c.description),
		...(typeof c.capacity === "number" && c.capacity > 0 ? { capacity: c.capacity } : {}),
		...(c.contentsWeightless === true ? { contentsWeightless: true } : {}),
	};
}

/**
 * Inventory entries, with a missing quantity read as 1. An item whose
 * container isn't in the list, or that sits inside itself through a loop of
 * containers, becomes loose: the Inventory pane would never show it.
 *
 * @param v - Any parsed JSON value.
 * @returns The entries that have an id of their own and an item.
 */
function inventory(v: unknown): InventoryEntry[] {
	const byId = new Map<string, InventoryEntry>();
	for (const e of objects(v)) {
		const id = text(e.id);
		const itemContentId = text(e.itemContentId);
		if (!id || !itemContentId || byId.has(id)) continue;
		const charges = isObject(e.charges) && typeof e.charges.max === "number" ? e.charges : null;
		byId.set(id, {
			id,
			itemContentId,
			quantity: int(e.quantity, 1),
			equipped: e.equipped === true,
			attuned: e.attuned === true,
			...(text(e.customName) ? { customName: e.customName as string } : {}),
			...(charges ? { charges: { current: int(charges.current, 0), max: int(charges.max, 0) } } : {}),
			...(e.isTrackedResource === true ? { isTrackedResource: true } : {}),
			...(text(e.containerId) ? { containerId: e.containerId as string } : {}),
			// A custom item without details has nothing to show, so it gets the defaults.
			...(isObject(e.custom) || itemContentId === "custom" ? { custom: customItem(e.custom) } : {}),
		});
	}
	for (const entry of byId.values()) {
		const seen = new Set([entry.id]);
		for (let at = entry.containerId; at !== undefined; at = byId.get(at)?.containerId) {
			if (byId.has(at) && !seen.has(at)) {
				seen.add(at);
				continue;
			}
			delete entry.containerId;
			break;
		}
	}
	return [...byId.values()];
}

/**
 * Known spells.
 *
 * @param v - Any parsed JSON value.
 * @returns The entries that name a spell.
 */
function knownSpells(v: unknown): KnownSpellEntry[] {
	return objects(v)
		.filter((k) => text(k.contentId))
		.map((k) => {
			const freeCasts = toFreeCasts(k.freeCasts);
			const picked: Raw = isObject(k.pickedFor) ? k.pickedFor : {};
			return {
				contentId: k.contentId as string,
				isPrepared: k.isPrepared === true,
				source: k.source === "racial" ? "racial" : "class",
				...(k.source === "racial" && text(k.sourceName) ? { sourceName: k.sourceName as string } : {}),
				...(text(k.sourceClassId) ? { sourceClassId: k.sourceClassId as string } : {}),
				usesSlot: k.usesSlot !== false,
				...(k.alwaysPrepared === true ? { alwaysPrepared: true } : {}),
				...(text(picked.featureId) && text(picked.name) ? { pickedFor: { featureId: picked.featureId as string, name: picked.name as string } } : {}),
				...(freeCasts ? { freeCasts } : {}),
				...(ABILITY_KEYS.includes(k.castingAbility as never) ? { castingAbility: k.castingAbility as KnownSpellEntry["castingAbility"] } : {}),
			};
		});
}

/**
 * The character's settings. Only known ones are kept, and each feature
 * override is checked: the sheet reads them while it loads.
 *
 * @param v - The file's `settings`.
 * @returns The settings.
 */
function readSettings(v: unknown): CharacterSettings {
	const s: Raw = isObject(v) ? v : {};
	const overrides: Record<string, FeatureOverride> = {};
	for (const [key, o] of Object.entries(isObject(s.featureOverrides) ? s.featureOverrides : {})) {
		if (!isObject(o)) continue;
		const uses = isObject(o.uses) && text(o.uses.name) && typeof o.uses.max === "number" ? o.uses : null;
		const off = Array.isArray(o.effectsOff) ? o.effectsOff.filter((k): k is string => typeof k === "string") : [];
		overrides[key] = {
			...(o.pinned === true ? { pinned: true } : {}),
			...(o.hidden === true ? { hidden: true } : {}),
			...(typeof o.text === "string" ? { text: o.text } : {}),
			...(uses ? { uses: { name: uses.name as string, max: int(uses.max, 0), resetOn: uses.resetOn === "shortRest" ? "shortRest" : "longRest" } } : {}),
			...(o.switchedOff === true ? { switchedOff: true } : {}),
			...(off.length ? { effectsOff: off } : {}),
		};
	}
	const spellLists = readSpellLists(s.spellLists);
	const openChoices = readOpenChoices(s.openChoices);
	return {
		...(typeof s.cardTint === "string" ? { cardTint: s.cardTint } : {}),
		...(Array.isArray(s.quickAccessItems) ? { quickAccessItems: s.quickAccessItems.filter((i): i is string => typeof i === "string") } : {}),
		// The pane layout and dice presets are checked again each time they're read.
		...(isObject(s.paneLayout) ? { paneLayout: s.paneLayout } : {}),
		...(Array.isArray(s.dicePresets) ? { dicePresets: s.dicePresets } : {}),
		...(isObject(s.featureOverrides) ? { featureOverrides: overrides } : {}),
		...(s.levelUpHp === "fixed" || s.levelUpHp === "roll" ? { levelUpHp: s.levelUpHp } : {}),
		...(spellLists ? { spellLists } : {}),
		...(openChoices.length ? { openChoices } : {}),
	};
}

/**
 * The play state, field by field, over a fresh character's defaults.
 *
 * @param v - The file's `state`.
 * @returns A complete state.
 */
function readState(v: unknown): CharacterState {
	const s: Raw = isObject(v) ? v : {};
	/**
	 * A skill row's ability.
	 *
	 * @param a - The file's value.
	 * @returns The ability, or STR when it isn't one.
	 */
	const abilityOr = (a: unknown) => (ABILITY_KEYS.includes(a as never) ? (a as SkillEntry["ability"]) : "STR");
	return {
		currentHp: int(s.currentHp, 0),
		tempHp: int(s.tempHp, 0),
		exhaustionLevel: int(s.exhaustionLevel, 0, 0, 6),
		inventory: inventory(s.inventory),
		spellSlots: slotPools(s.spellSlots),
		knownSpells: knownSpells(s.knownSpells),
		classResources: pools(s.classResources),
		conditions: conditions(s.conditions),
		loadouts: objects(s.loadouts)
			.filter((l) => text(l.id) && text(l.name))
			.map((l) => ({ id: l.id as string, name: l.name as string, equippedItemIds: Array.isArray(l.equippedItemIds) ? l.equippedItemIds.filter((i): i is string => typeof i === "string") : [] })),
		deathSaveSuccesses: int(s.deathSaveSuccesses, 0, 0, 3),
		deathSaveFailures: int(s.deathSaveFailures, 0, 0, 3),
		inCombat: s.inCombat === true,
		activeTransformId: text(s.activeTransformId),
		transformTempHp: s.transformTempHp == null ? null : int(s.transformTempHp, 0),
		skillEntries: objects(s.skillEntries)
			.filter((e) => text(e.id) && ["skill", "tool", "custom"].includes(e.kind as string))
			.map((e) => ({
				id: e.id as string,
				kind: e.kind as SkillEntry["kind"],
				baseKey: text(e.baseKey),
				name: text(e.name),
				ability: abilityOr(e.ability),
				proficiency: ["none", "half", "full", "expertise"].includes(e.proficiency as string) ? (e.proficiency as SkillEntry["proficiency"]) : null,
				description: text(e.description),
			})),
		quickAccessPins: objects(s.quickAccessPins)
			.filter((p) => text(p.id) && text(p.referenceId) && text(p.label) && ["spell", "item", "feature", "action", "custom"].includes(p.pinType as string))
			.map((p) => ({ id: p.id as string, pinType: p.pinType as QuickAccessPin["pinType"], referenceId: p.referenceId as string, label: p.label as string, subtitle: text(p.subtitle) })),
		hitDiceUsed: isObject(s.hitDiceUsed) ? Object.fromEntries(Object.entries(s.hitDiceUsed).filter(([, n]) => typeof n === "number").map(([d, n]) => [d, int(n, 0)])) : {},
		inspiration: s.inspiration === true,
		maxHpOverride: s.maxHpOverride == null ? null : int(s.maxHpOverride, 1, 1),
		numberOverrides: readNumberOverrides(s.numberOverrides),
		activeSpells: toActiveSpells(s.activeSpells),
		money: isObject(s.money) ? toPurse(s.money) : { ...EMPTY_PURSE },
		combat: isObject(s.combat) ? toCombatState(s.combat) : { ...EMPTY_COMBAT },
	};
}

/** What a field must be: a type, or one of a list of words. */
type FieldRule = "string" | "number" | "boolean" | "strings" | "abilities" | readonly string[];

/**
 * What each effect type's fields must be for the engine to read it; optional
 * fields end in "?". The word lists repeat the ones in types/mechanicalEffects.ts,
 * which don't exist at run time.
 */
const EFFECT_FIELDS: Record<MechanicalEffect["type"], Record<string, FieldRule>> = {
	AbilityScoreBonus: { ability: [...ABILITY_KEYS, "CHOICE"], amount: "number", "choiceCount?": "number", "max?": "number", "atLeast?": "boolean" },
	ProficiencyGrant: { category: ["skill", "tool", "weapon", "armor", "savingThrow", "language"], options: "strings", "count?": "number", "proficiencyLevel?": ["half", "full", "expertise"] },
	SpeedModifier: { mode: ["walk", "fly", "swim", "climb", "burrow"], amount: "number", operation: ["set", "add", "multiply"], "condition?": ["noArmor", "noArmorOrShield", "noHeavyArmor"], "equalsWalk?": "boolean" },
	FlatBonus: {
		target: ["maxHp", "initiative", "savingThrowAll", "skillCheck", "attackRoll", "damageRoll", "carryCapacity", "attunementSlots", "abilityCheck", "spellAttack", "spellSaveDc"],
		amount: "number",
		"perLevel?": "boolean",
		"proficiency?": "boolean",
		"skillKey?": "string",
		"ability?": ABILITY_KEYS,
		"weaponId?": "string",
		"weapons?": "strings",
	},
	DamageResistance: { damageTypes: "strings", level: ["resistance", "immunity", "vulnerability"] },
	AC: { mode: ["formula", "bonus", "minimum"], "formula?": "string", "amount?": "number", "requiresUnarmored?": "boolean", "requiresNoShield?": "boolean", "requiresArmor?": "boolean", "abilities?": "abilities" },
	SenseGrant: { sense: ["darkvision", "blindsight", "tremorsense", "truesight"], range: "number", operation: ["set", "add", "max"], "orAdd?": "number" },
	ResourceGrant: { resourceKey: "string", displayName: "string", maxFormula: "string", resetOn: ["shortRest", "longRest", "dawn", "never"] },
	DiceBonus: { target: ["attack", "save", "check", "weaponDamage"], dice: "string", "subtract?": "boolean", "skillKey?": "string", "damageType?": "string" },
	Advantage: { state: ["advantage", "disadvantage"], roll: ["attack", "check", "initiative", "save", "deathSave", "d20"], "ability?": ABILITY_KEYS, "skillKey?": "string", "when?": "string", "unlessIncapacitated?": "boolean" },
	AttacksAgainst: { state: ["advantage", "disadvantage"], "when?": "string" },
	SaveFailure: { abilities: "abilities" },
	Custom: { description: "string" },
};

/**
 * A feature's effects, without the ones the engine couldn't read (it runs them all while the sheet loads).
 *
 * @param v - Any parsed JSON value.
 * @returns The usable effects, or null when it isn't a list.
 */
function effects(v: unknown): MechanicalEffect[] | null {
	if (!Array.isArray(v)) return null;
	/**
	 * Whether a field is what the engine expects.
	 *
	 * @param value - The field.
	 * @param rule - What it must be.
	 * @returns True when it does.
	 */
	const is = (value: unknown, rule: FieldRule) => {
		if (typeof rule !== "string") return typeof value === "string" && rule.includes(value);
		if (rule === "abilities") return Array.isArray(value) && value.every((x) => (ABILITY_KEYS as string[]).includes(x as string));
		if (rule === "strings") return Array.isArray(value) && value.every((x) => typeof x === "string");
		return rule === "number" ? Number.isFinite(value) : typeof value === rule;
	};
	const known = EFFECT_FIELDS.SpeedModifier["condition?"];
	// Older files could have any text as a speed's condition, and it was ignored: the speed still counts without it.
	const list = objects(v).map((e) => (e.type === "SpeedModifier" && e.condition !== undefined && !is(e.condition, known) ? { ...e, condition: undefined } : e));
	return list.filter((e) => {
		const fields = typeof e.type === "string" && Object.hasOwn(EFFECT_FIELDS, e.type) ? EFFECT_FIELDS[e.type as MechanicalEffect["type"]] : null;
		if (!fields || typeof e.id !== "string") return false;
		if (e.scaling !== undefined && !(Array.isArray(e.scaling) && e.scaling.every((x) => isObject(x) && is(x.level, "number") && is(x.max, "number")))) return false;
		return Object.entries(fields).every(([key, rule]) => {
			const value = e[key.replace("?", "")];
			return (key.endsWith("?") && value === undefined) || is(value, rule);
		});
	}) as unknown as MechanicalEffect[];
}

/**
 * A feature's saved choices, without the known fields that have the wrong type.
 *
 * @param v - The file's `chosenOptions`.
 * @returns The choices, or null when there are none.
 */
function chosenOptions(v: unknown): Raw | null {
	if (!isObject(v)) return null;
	const words = ["via", "slotKey", "summary", "customSource"];
	return Object.fromEntries(Object.entries(v).filter(([key, value]) => !words.includes(key) || typeof value === "string"));
}

/**
 * The class rows, in order, one per class.
 *
 * @param v - The file's `character.classes`.
 * @param name - The character's name, for the error.
 * @returns The rows, `order` renumbered from 0.
 * @throws ImportError when there is no class, one is listed twice, or the levels don't total 1 to 20.
 */
function readClasses(v: unknown, name: string): CharacterClass[] {
	const rows = objects(v)
		.filter((c) => text(c.classId))
		.sort((a, b) => int(a.order, 0) - int(b.order, 0))
		.map((c, order) => ({ id: text(c.id) ?? "", characterId: "", classId: c.classId as string, subclassId: text(c.subclassId), level: int(c.level, 1, 1), order }));
	if (!rows.length) throw new ImportError(`${name} has no class in this file, so it can't be imported.`);
	if (new Set(rows.map((r) => r.classId)).size !== rows.length) throw new ImportError(`${name} has the same class twice in this file.`);
	if (rows.reduce((sum, r) => sum + r.level, 0) > MAX_LEVEL) throw new ImportError(`${name} is above level ${MAX_LEVEL} in this file.`);
	return rows;
}

/**
 * The six ability scores.
 *
 * @param v - The file's `character.baseAbilityScores`.
 * @param name - The character's name, for the error.
 * @returns The scores, each 1 to 30.
 * @throws ImportError when one is missing or isn't a number.
 */
function readScores(v: unknown, name: string): AbilityScores {
	const raw: Raw = isObject(v) ? v : {};
	const missing = ABILITY_KEYS.filter((k) => typeof raw[k] !== "number");
	if (missing.length) throw new ImportError(`${name} is missing ability scores in this file (${missing.join(", ")}).`);
	return Object.fromEntries(ABILITY_KEYS.map((k) => [k, int(raw[k], 10, 1, 30)])) as AbilityScores;
}

/**
 * The custom entries a character has. Only the columns the app knows are read: their names become part of SQL.
 *
 * @param v - The file's `customEntries`.
 * @returns The ones that are whole, each once.
 */
function readDefinitions(v: unknown): EntryDefinition[] {
	const byId = new Map<string, EntryDefinition>();
	for (const e of objects(v)) {
		const id = text(e.id);
		const fields: Raw = isObject(e.fields) ? e.fields : {};
		const name = text(fields.name)?.trim();
		if (e.kind !== "condition" || !id?.startsWith(`${CUSTOM_SOURCE_ID}_`) || !name) continue;
		byId.set(id, {
			kind: "condition",
			id,
			deletedAt: typeof e.deletedAt === "number" ? int(e.deletedAt, 0) : null,
			fields: { name, featureIds: text(fields.featureIds) ?? "[]", description: text(fields.description), extraData: text(fields.extraData) },
		});
	}
	return [...byId.values()];
}

/**
 * One character and everything that belongs to it.
 *
 * @param raw - One entry of the file's `characters`.
 * @returns The bundle. The portrait is dropped: it's a path on the device that made the file.
 * @throws ImportError when the character has no name, usable class or ability scores.
 */
function readBundle(raw: Raw): CharacterBundle {
	const c: Raw = isObject(raw.character) ? raw.character : {};
	const name = text(c.name)?.trim();
	if (!name) throw new ImportError("A character in this file has no name.");
	const classes = readClasses(c.classes, name);
	const details: Raw = isObject(c.details) ? c.details : {};
	const state = readState(raw.state);
	const settings = readSettings(raw.settings);
	const customEntries = readDefinitions(raw.customEntries);
	return {
		...(customEntries.length ? { customEntries } : {}),
		character: {
			id: text(c.id) ?? "",
			name,
			raceId: text(c.raceId),
			subraceId: text(c.subraceId),
			backgroundId: text(c.backgroundId),
			baseAbilityScores: readScores(c.baseAbilityScores, name),
			portraitUri: null,
			isDraft: false,
			// Every detail is text except the marble switch.
			details: Object.fromEntries(Object.entries(details).filter(([k, v]) => (k === "cardMarble" ? typeof v === "boolean" : typeof v === "string"))) as CharacterDetails,
			sortOrder: 0,
			classes,
			createdAt: 0,
			updatedAt: 0,
		},
		state,
		features: objects(raw.features)
			.filter((f) => text(f.name))
			.map((f): CharacterFeature => ({
				id: text(f.id) ?? "",
				characterId: "",
				grantSource: (["race", "class", "background", "feat", "manual"].includes(f.grantSource as string) ? f.grantSource : "manual") as CharacterFeature["grantSource"],
				sourceContentId: text(f.sourceContentId),
				grantedById: text(f.grantedById),
				grantedAtLevel: f.grantedAtLevel == null ? null : int(f.grantedAtLevel, 1, 1, MAX_LEVEL),
				isAutomatic: f.isAutomatic === true,
				chosenOptions: chosenOptions(f.chosenOptions),
				mechanicalEffectsOverride: effects(f.mechanicalEffectsOverride),
				snapshot:
					isObject(f.snapshot) && text(f.snapshot.name)
						? {
								name: f.snapshot.name as string,
								text: text(f.snapshot.text),
								mechanicalEffects: effects(f.snapshot.mechanicalEffects),
							}
						: null,
				name: f.name as string,
				description: text(f.description),
			})),
		hpRolls: objects(raw.hpRolls)
			.filter((h) => classes.some((k) => k.classId === h.classId))
			.map((h): CharacterHpRoll => ({
				id: "",
				characterId: "",
				classId: h.classId as string,
				characterLevel: int(h.characterLevel, 1, 1, MAX_LEVEL),
				method: (["max", "rolled", "average", "reroll"].includes(h.method as string) ? h.method : "average") as CharacterHpRoll["method"],
				rollValue: int(h.rollValue, 1, 1),
				conModifierSnapshot: int(h.conModifierSnapshot, 0, -5, 10),
			})),
		companions: objects(raw.companions)
			.filter((k) => text(k.contentMonsterId))
			.map((k) => ({
				id: text(k.id) ?? "",
				characterId: "",
				contentMonsterId: k.contentMonsterId as string,
				customName: text(k.customName),
				source: text(k.source) ?? "",
				currentHp: int(k.currentHp, 0),
				maxHpOverride: k.maxHpOverride == null ? null : int(k.maxHpOverride, 1, 1),
				conditions: conditions(k.conditions),
				isActive: k.isActive !== false,
			})),
		transforms: objects(raw.transforms)
			.filter((x) => text(x.contentMonsterId))
			.map((x) => ({ id: text(x.id) ?? "", characterId: "", contentMonsterId: x.contentMonsterId as string, source: text(x.source) ?? "other" })),
		notes: objects(raw.notes).map((n, i) => ({
			id: text(n.id) ?? "",
			characterId: "",
			title: text(n.title) ?? "",
			body: text(n.body) ?? "",
			sortOrder: int(n.sortOrder, i),
			updatedAt: int(n.updatedAt, 0),
			tags: Array.isArray(n.tags) ? n.tags.filter((t): t is string => typeof t === "string") : [],
			pinned: n.pinned === true,
			noteDate: typeof n.noteDate === "number" ? n.noteDate : null,
			sessionNumber: typeof n.sessionNumber === "number" ? n.sessionNumber : null,
		})),
		// Files from before a spell's switches were kept by casting have them by spell.
		settings: settings.featureOverrides ? { ...settings, featureOverrides: switchesByCasting(settings.featureOverrides, state.activeSpells) } : settings,
	};
}

/**
 * Reads a Dragon Ledger JSON file.
 *
 * @param fileText - The file's text.
 * @returns Its characters, in file order, and what's wrong with any that can't be used (drafts are left out: their builder picks aren't in the file).
 * @throws ImportError when it isn't a Dragon Ledger export, comes from a newer app version, or no character in it can be used.
 */
export function readDragonLedger(fileText: string): ReadFile {
	let file: unknown;
	try {
		// Some editors and share targets put an invisible byte-order mark first, which JSON.parse rejects.
		file = JSON.parse(fileText.replace(/^\uFEFF/, ""));
	} catch {
		throw new ImportError("This file isn't Dragon Ledger JSON, or it was cut short.");
	}
	if (!isObject(file) || file.format !== EXPORT_FORMAT) throw new ImportError("This file isn't a Dragon Ledger character export.");
	if (typeof file.version !== "number" || file.version > EXPORT_VERSION) {
		throw new ImportError("This file was made by a newer version of DragonLedger Heroes. Update the app, then try again.");
	}
	const exportedAt = int(file.exportedAt, 0);
	const raws = objects(file.characters).filter((r) => !(isObject(r.character) && r.character.isDraft === true));
	if (!raws.length) throw new ImportError("There are no finished characters in this file.");
	const characters: ImportedCharacter[] = [];
	const problems: string[] = [];
	for (const raw of raws) {
		try {
			characters.push({
				bundle: readBundle(raw),
				// Each character keeps a file of its own, so importing one again doesn't bring the others.
				original: JSON.stringify(buildExportFile([raw as unknown as CharacterBundle], exportedAt)),
			});
		} catch (e) {
			// One broken character mustn't stop the rest of a backup from being restored.
			if (!(e instanceof ImportError)) throw e;
			problems.push(e.message);
		}
	}
	if (!characters.length) throw new ImportError(problems.join(" "));
	return { characters, problems };
}
