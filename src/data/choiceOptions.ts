/**
 * What a level-based choice is called and what it can pick from. Shared by the
 * choice editor and by the code that works out which choices are still open.
 * Pure functions, no side effects.
 */

import { isMagicItem } from "../engine/compendium";
import { maxSpellLevel, type ChoiceSlot } from "../engine/builder";
import { firstSentence } from "../engine/features";
import { SKILL_NAMES, toolKey } from "../engine/skills";
import { currentSpellList, onSpellList, type SpellLists } from "../engine/spellLists";
import { toolLabel } from "../engine/startingEquipment";
import type { PickOption } from "../screens/wizard/builderUi";
import { choiceDone, type ChoiceValue } from "../screens/wizard/WizardState";
import type { AbilityScores } from "../types/character";
import type { ContentItem } from "../types/content";
import type { BuilderContent } from "./builder";

/** A choice's heading ("Level 4 · Ability Score Improvement"). */
export const CHOICE_TITLES: Record<ChoiceSlot["kind"], string> = {
	subclass: "Subclass",
	asi: "Ability Score Improvement",
	epicBoon: "Epic Boon",
	fightingStyle: "Fighting Style",
	weaponMastery: "Weapon Mastery",
	cantrips: "Cantrips",
	spells: "Spells",
	spellbook: "Spellbook",
	prepared: "Prepared spells",
	bonusSpells: "Extra spells",
	skills: "Skills",
	tools: "Tools",
};

/**
 * A choice's own heading: the subclass feature it comes from ("Magical
 * Discoveries"), or its kind.
 *
 * @param slot - The choice.
 * @returns The heading.
 */
export function choiceTitle(slot: ChoiceSlot): string {
	return slot.title ?? CHOICE_TITLES[slot.kind];
}

/**
 * An open choice in a few words ("Cantrips (2)").
 *
 * @param slot - The choice, with how many are left to pick.
 * @returns The text.
 */
export function openChoiceText(slot: ChoiceSlot): string {
	return `${choiceTitle(slot)}${slot.count > 1 ? ` (${slot.count})` : ""}`;
}

/** What a list choice's options depend on, besides the choice and the content. */
export interface ChoiceOptionsExtra {
	/** The class's caster type (for spell levels). */
	casterType?: string | null;
	/** The class level the choice is made at (for spell levels). */
	classLevel?: number;
	/** Skill names to pick from, for a skills choice that doesn't list its own. */
	skills?: string[];
	/** Ids left out: taken by other choices, or ruled out. */
	taken?: string[];
	/** Ids this choice already picked. */
	picked?: string[];
	/** The spell lists switched to, by class id. */
	spellLists?: SpellLists;
	/** Why feats can't be taken ("Needs level 4"), by feat id. */
	featBlocks?: Record<string, string>;
	/** Ids of the unprepared spells in the spellbook, for a prepared spells choice. */
	book?: string[];
}

/**
 * The options a list choice picks from.
 *
 * @param slot - The choice.
 * @param content - The builder content.
 * @param extra - What else they depend on ({@link ChoiceOptionsExtra}).
 * @returns The options.
 */
export function choiceOptions(slot: ChoiceSlot, content: BuilderContent, extra: ChoiceOptionsExtra): PickOption[] {
	const taken = new Set(extra.taken ?? []);
	const picked = new Set(extra.picked ?? []);
	const blocks = extra.featBlocks ?? {};
	switch (slot.kind) {
		case "subclass":
			return content.subclasses.filter((s) => s.classId === slot.classId).map((s) => ({ id: s.id, label: s.name, sub: firstSentence(s.description, 90) }));
		case "fightingStyle":
			return feats(content, ["FEAT_FIGHTING_STYLE"], taken, blocks);
		case "asi":
			return feats(content, ["FEAT", "FEAT_ORIGIN"], taken, blocks);
		case "epicBoon":
			return feats(content, ["FEAT_EPIC_BOON", "FEAT", "FEAT_ORIGIN"], taken, blocks);
		case "weaponMastery":
			// Mastery is about kinds of weapon, so magic ones are left out: "Longsword", not
			// "Longsword (+1)". One already picked in an older draft stays listed, so it can still be unpicked.
			return content.items
				.filter((i) => i.type === "weapon" && masteryOf(i) && (!isMagicItem(i) || picked.has(i.id)) && !taken.has(i.id))
				.sort((a, b) => a.name.localeCompare(b.name))
				.map((i) => ({ id: i.id, label: i.name, sub: masteryOf(i) ?? undefined }));
		case "cantrips":
		case "spells":
		case "spellbook": {
			const top = slot.kind === "cantrips" ? 0 : Math.min(slot.spellLevelCap ?? 9, maxSpellLevel(extra.casterType ?? null, extra.classLevel ?? slot.level));
			// A subclass's free spells of one school are the class's own ("two Wizard spells from the Evocation school"), whatever list is switched to.
			const listId = currentSpellList(slot.classId, content, slot.school ? undefined : extra.spellLists).id;
			return spellOptions(
				content,
				(s) =>
					// A spell picked from another list stays, so it can still be unpicked.
					(onSpellList(s, listId) || picked.has(s.id)) &&
					!taken.has(s.id) &&
					(!slot.school || s.school?.toLowerCase() === slot.school) &&
					(slot.kind === "cantrips" ? s.level === 0 : s.level >= 1 && s.level <= top),
			);
		}
		case "bonusSpells": {
			// Cantrips or spells of a level the class has slots for, from the lists the feature names.
			const top = maxSpellLevel(extra.casterType ?? null, extra.classLevel ?? slot.level);
			const names = (slot.spellListNames ?? []).map((n) => n.toLowerCase());
			const lists = content.classes.filter((c) => names.includes(c.name.toLowerCase())).map((c) => c.id);
			return spellOptions(content, (s) => !taken.has(s.id) && s.level <= top && lists.some((id) => onSpellList(s, id)));
		}
		case "prepared": {
			// A book can hold spells of a higher level (added on the sheet); they wait until the class has slots for them.
			const top = maxSpellLevel(extra.casterType ?? null, extra.classLevel ?? slot.level);
			const book = new Set(extra.book ?? []);
			return spellOptions(content, (s) => book.has(s.id) && s.level > 0 && s.level <= top && !taken.has(s.id));
		}
		case "skills":
			return (slot.skillOptions ?? extra.skills ?? Object.values(SKILL_NAMES)).filter((n) => !taken.has(n)).map((n) => ({ id: n, label: n }));
		case "tools": {
			// A tool whose source is switched off is only there because it was picked before; it can still be unpicked.
			const off = new Set(content.ownedOnlyItems);
			const tools = content.items.filter((i) => slot.toolOptions?.includes(i.id));
			// Two sources can have the same tool; it's one proficiency, so it's listed once, as the one picked if any.
			const seen = new Set(tools.filter((i) => taken.has(i.id)).map(toolKey));
			return [...tools.filter((i) => picked.has(i.id)), ...tools.filter((i) => !picked.has(i.id) && !off.has(i.id))]
				.filter((i) => !seen.has(toolKey(i)) && !!seen.add(toolKey(i)))
				.map((i) => ({ id: i.id, label: toolLabel(i.name) }))
				.sort((a, b) => a.label.localeCompare(b.label));
		}
	}
}

/**
 * How many a tools choice can really bring: fewer than its count when the
 * character already has some of the tools and too few others are left.
 *
 * @param slot - The choice.
 * @param content - The builder content.
 * @param taken - Ids left out: known already, or picked elsewhere.
 * @param value - What's picked so far, or undefined.
 * @returns How many options it has; no limit for other kinds of choice.
 */
export function toolsOnOffer(slot: ChoiceSlot, content: BuilderContent, taken: string[], value: ChoiceValue | undefined): number {
	return slot.kind === "tools" ? choiceOptions(slot, content, { taken, picked: value?.ids }).length : Infinity;
}

/**
 * Spells as options, by level and then name.
 *
 * @param content - The builder content.
 * @param keep - Whether a spell is offered.
 * @returns The options.
 */
function spellOptions(content: BuilderContent, keep: (spell: BuilderContent["spells"][number]) => boolean): PickOption[] {
	return content.spells
		.filter(keep)
		.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
		.map((s) => ({ id: s.id, label: s.name, sub: s.level === 0 ? "Cantrip" : `Level ${s.level}` }));
}

/**
 * Feats of some types, sorted, as options.
 *
 * @param content - The builder content.
 * @param types - The featureType values to include.
 * @param taken - Ids picked elsewhere (left out).
 * @param blocks - Why feats can't be taken, by id (listed, but disabled).
 * @returns The options.
 */
function feats(content: BuilderContent, types: string[], taken: Set<string>, blocks: Record<string, string>): PickOption[] {
	return content.feats
		.filter((f) => types.includes(f.featureType) && !taken.has(f.id) && !/^ability score improvement$/i.test(f.name))
		.sort((a, b) => types.indexOf(a.featureType) - types.indexOf(b.featureType) || a.name.localeCompare(b.name))
		.map((f) =>
			blocks[f.id]
				? { id: f.id, label: f.name, sub: blocks[f.id], disabled: true }
				: { id: f.id, label: f.name, sub: f.prerequisite ? `Prerequisite: ${f.prerequisite}` : firstSentence(f.description, 90) },
		);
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
 * The part of a pick that can be saved: a half-placed Ability Score Improvement
 * and an empty list aren't picks yet.
 *
 * @param slot - The choice.
 * @param value - What was picked, or undefined.
 * @param scores - The scores before the choice.
 * @returns The pick, or null when there's nothing to save.
 */
export function usablePick(slot: ChoiceSlot, value: ChoiceValue | undefined, scores: AbilityScores): ChoiceValue | null {
	if (!value) return null;
	if (value.ids) return value.ids.length ? value : null;
	return choiceDone(slot, value, scores) ? value : null;
}

/**
 * What's still open of a choice. A list picked in part leaves the rest open.
 * One whose list has nothing more to give is done, except prepared spells:
 * their list is the spellbook, which can still grow.
 *
 * @param slot - The choice.
 * @param value - What was picked, or null.
 * @param scores - The scores before the choice.
 * @param available - How many options the list has, picked ones included.
 * @returns The choice with the number left to pick, or null when it's done.
 */
export function leftOpen(slot: ChoiceSlot, value: ChoiceValue | null, scores: AbilityScores, available: number): ChoiceSlot | null {
	if (choiceDone(slot, value ?? undefined, scores, slot.kind === "prepared" ? Infinity : available)) return null;
	return { ...slot, count: slot.count - (value?.ids?.length ?? 0) };
}
