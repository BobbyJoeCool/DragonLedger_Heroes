/**
 * Choices left for later (docs/UI_DESIGN.md, "Choices left for later"): the
 * list a character keeps of level-based choices the player went past in Level
 * up or the Character Builder. Pure functions, no side effects.
 */

import type { ChoiceKind, ChoiceSlot } from "./builder";

/** One choice left for later. */
export interface OpenChoice {
	/** The choice as it was at its level, with how many are still to pick as its count. */
	slot: ChoiceSlot;
	/** The character level it came at; undoing that level-up takes it away. */
	characterLevel: number;
	/** Set when the player said they don't want it: it no longer counts, but can be brought back. */
	turnedDown?: boolean;
}

/** Every kind of choice, to check saved ones. */
const KINDS: Record<ChoiceKind, true> = {
	subclass: true,
	asi: true,
	epicBoon: true,
	fightingStyle: true,
	weaponMastery: true,
	cantrips: true,
	spells: true,
	spellbook: true,
	prepared: true,
	bonusSpells: true,
	skills: true,
	tools: true,
};

/**
 * Whether a value is a list of texts.
 *
 * @param v - The value.
 * @returns True when it is.
 */
function isTexts(v: unknown): v is string[] {
	return Array.isArray(v) && v.every((x) => typeof x === "string");
}

/**
 * Reads one saved choice slot, keeping only what a slot has.
 *
 * @param v - The saved value.
 * @returns The slot, or null when it can't be used.
 */
function readSlot(v: unknown): ChoiceSlot | null {
	if (!v || typeof v !== "object") return null;
	const s = v as Record<string, unknown>;
	if (typeof s.key !== "string" || typeof s.classId !== "string" || typeof s.kind !== "string" || !Object.hasOwn(KINDS, s.kind)) return null;
	if (!Number.isInteger(s.level) || !Number.isInteger(s.count) || (s.count as number) < 1) return null;
	return {
		key: s.key,
		kind: s.kind as ChoiceKind,
		classId: s.classId,
		level: s.level as number,
		count: s.count as number,
		featureId: typeof s.featureId === "string" ? s.featureId : null,
		...(typeof s.title === "string" ? { title: s.title } : {}),
		...(isTexts(s.skillOptions) ? { skillOptions: s.skillOptions } : {}),
		...(isTexts(s.toolOptions) ? { toolOptions: s.toolOptions } : {}),
		...(typeof s.school === "string" ? { school: s.school } : {}),
		...(Number.isInteger(s.spellLevelCap) ? { spellLevelCap: s.spellLevelCap as number } : {}),
		...(isTexts(s.spellListNames) ? { spellListNames: s.spellListNames } : {}),
	};
}

/**
 * Reads the saved list. It can come from an imported file, so anything that
 * isn't a usable choice is left out, and so is a second copy of one.
 *
 * @param raw - The saved value (CharacterSettings.openChoices).
 * @returns The choices.
 */
export function readOpenChoices(raw: unknown): OpenChoice[] {
	if (!Array.isArray(raw)) return [];
	const seen = new Set<string>();
	return raw.flatMap((v: unknown) => {
		const o = (v ?? {}) as Record<string, unknown>;
		const slot = readSlot(o.slot);
		if (!slot || seen.has(slot.key)) return [];
		seen.add(slot.key);
		const characterLevel = Number.isInteger(o.characterLevel) ? (o.characterLevel as number) : slot.level;
		return [{ slot, characterLevel, ...(o.turnedDown === true ? { turnedDown: true } : {}) }];
	});
}

/**
 * The choices of the classes a character has, split by whether the player
 * still wants them.
 *
 * @param raw - The saved value.
 * @param classes - The character's classes.
 * @returns The open ones and the ones turned down.
 */
export function openChoicesFor(raw: unknown, classes: readonly { classId: string }[]): { open: OpenChoice[]; turnedDown: OpenChoice[] } {
	const mine = readOpenChoices(raw).filter((c) => classes.some((x) => x.classId === c.slot.classId));
	return { open: mine.filter((c) => !c.turnedDown), turnedDown: mine.filter((c) => c.turnedDown) };
}

/**
 * Puts choices in the list, ordered by the level they came at. One whose key
 * is already there takes its place, so a choice made in part doesn't move.
 *
 * @param list - The list.
 * @param added - The choices to put in.
 * @returns The new list.
 */
export function withOpenChoices(list: readonly OpenChoice[], added: readonly OpenChoice[]): OpenChoice[] {
	const byKey = new Map([...list, ...added].map((c) => [c.slot.key, c]));
	return [...byKey.values()].sort((a, b) => a.characterLevel - b.characterLevel);
}

/**
 * The character level at which a class reached one of its levels.
 *
 * @param hpRolls - The character's hit point records, one per level.
 * @param classId - The class.
 * @param classLevel - Its level.
 * @returns The character level, or the class level when the records don't say.
 */
export function characterLevelAt(hpRolls: readonly { classId: string; characterLevel: number }[], classId: string, classLevel: number): number {
	const levels = hpRolls
		.filter((r) => r.classId === classId)
		.map((r) => r.characterLevel)
		.sort((a, b) => a - b);
	return levels[classLevel - 1] ?? classLevel;
}
