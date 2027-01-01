import type { CasterType } from "../types/content";
import type {
	CharacterClass,
	SpellSlotLevel,
	KnownSpellEntry,
} from "../types/character";
import type { RestType } from "../types/character";

// 5e 2024 multiclass spell slot table (same as 2014)
const SLOT_TABLE: Record<number, number[]> = {
	1: [2],
	2: [3],
	3: [4, 2],
	4: [4, 3],
	5: [4, 3, 2],
	6: [4, 3, 3],
	7: [4, 3, 3, 1],
	8: [4, 3, 3, 2],
	9: [4, 3, 3, 3, 1],
	10: [4, 3, 3, 3, 2],
	11: [4, 3, 3, 3, 2, 1],
	12: [4, 3, 3, 3, 2, 1],
	13: [4, 3, 3, 3, 2, 1, 1],
	14: [4, 3, 3, 3, 2, 1, 1],
	15: [4, 3, 3, 3, 2, 1, 1, 1],
	16: [4, 3, 3, 3, 2, 1, 1, 1],
	17: [4, 3, 3, 3, 2, 1, 1, 1, 1],
	18: [4, 3, 3, 3, 3, 1, 1, 1, 1],
	19: [4, 3, 3, 3, 3, 2, 1, 1, 1],
	20: [4, 3, 3, 3, 3, 2, 2, 1, 1],
};

interface ClassCasterInfo {
	classLevel: number;
	casterType: CasterType;
}

/**
 * The multiclass spellcaster level (2024): full casters count every level,
 * half casters half rounded up, third casters a third rounded down; at most 20.
 *
 * @param classes - Each class's level and caster type.
 * @returns The caster level for the shared slot table.
 */
export function effectiveCasterLevel(classes: ClassCasterInfo[]): number {
	let total = 0;
	for (const c of classes) {
		switch (c.casterType) {
			case "FULL":
				total += c.classLevel;
				break;
			case "HALF":
				// 2024: half your Paladin and Ranger levels, rounded up (2014 rounded down).
				total += Math.ceil(c.classLevel / 2);
				break;
			case "THIRD":
				total += Math.floor(c.classLevel / 3);
				break;
		}
	}
	return Math.min(total, 20);
}

export function maxSpellSlots(
	casterLevel: number,
): Record<string, SpellSlotLevel> {
	if (casterLevel <= 0) return {};
	const slots = SLOT_TABLE[casterLevel] ?? SLOT_TABLE[20];
	const result: Record<string, SpellSlotLevel> = {};
	for (let i = 0; i < slots.length; i++) {
		result[String(i + 1)] = { current: slots[i], max: slots[i] };
	}
	return result;
}

// Warlock pact magic is separate from multiclass slots
const PACT_SLOTS: Record<number, { count: number; level: number }> = {
	1: { count: 1, level: 1 },
	2: { count: 2, level: 1 },
	3: { count: 2, level: 2 },
	4: { count: 2, level: 2 },
	5: { count: 2, level: 3 },
	6: { count: 2, level: 3 },
	7: { count: 2, level: 4 },
	8: { count: 2, level: 4 },
	9: { count: 2, level: 5 },
	10: { count: 2, level: 5 },
	11: { count: 3, level: 5 },
	12: { count: 3, level: 5 },
	13: { count: 3, level: 5 },
	14: { count: 3, level: 5 },
	15: { count: 3, level: 5 },
	16: { count: 3, level: 5 },
	17: { count: 4, level: 5 },
	18: { count: 4, level: 5 },
	19: { count: 4, level: 5 },
	20: { count: 4, level: 5 },
};

export function pactMagicSlots(
	warlockLevel: number,
): { count: number; level: number } | null {
	if (warlockLevel <= 0) return null;
	return PACT_SLOTS[warlockLevel] ?? PACT_SLOTS[20];
}

export function canCastSpell(
	spellLevel: number,
	currentSlots: Record<string, SpellSlotLevel>,
): boolean {
	if (spellLevel === 0) return true;
	for (let sl = spellLevel; sl <= 9; sl++) {
		const slot = currentSlots[String(sl)];
		if (slot && slot.current > 0) return true;
	}
	return false;
}

export function lowestAvailableSlot(
	spellLevel: number,
	currentSlots: Record<string, SpellSlotLevel>,
): number | null {
	for (let sl = spellLevel; sl <= 9; sl++) {
		const slot = currentSlots[String(sl)];
		if (slot && slot.current > 0) return sl;
	}
	return null;
}

export function useSpellSlot(
	slotLevel: number,
	currentSlots: Record<string, SpellSlotLevel>,
): Record<string, SpellSlotLevel> {
	const key = String(slotLevel);
	const slot = currentSlots[key];
	if (!slot || slot.current <= 0) return currentSlots;
	return {
		...currentSlots,
		[key]: { ...slot, current: slot.current - 1 },
	};
}

export function recoverSpellSlots(
	currentSlots: Record<string, SpellSlotLevel>,
	restType: RestType,
): Record<string, SpellSlotLevel> {
	if (restType === "short") return currentSlots;
	const recovered: Record<string, SpellSlotLevel> = {};
	for (const [key, slot] of Object.entries(currentSlots)) {
		const { over: _used, ...pool } = slot;
		recovered[key] = { ...pool, current: slot.max };
	}
	return recovered;
}

export function preparedSpellCount(
	knownSpells: KnownSpellEntry[],
): number {
	return knownSpells.filter((s) => s.isPrepared).length;
}

export function spellsByLevel(
	knownSpells: KnownSpellEntry[],
): Map<number, KnownSpellEntry[]> {
	const map = new Map<number, KnownSpellEntry[]>();
	for (const spell of knownSpells) {
		// Cantrips would be level 0 in contentSpells — caller provides spell metadata
		const key = 0; // Placeholder — actual level comes from contentSpells lookup
		const list = map.get(key) ?? [];
		list.push(spell);
		map.set(key, list);
	}
	return map;
}

export function highestSpellLevelAvailable(
	casterLevel: number,
): number {
	if (casterLevel <= 0) return 0;
	const slots = SLOT_TABLE[casterLevel] ?? SLOT_TABLE[20];
	return slots.length;
}
