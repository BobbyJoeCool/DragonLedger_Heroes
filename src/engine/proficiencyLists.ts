/**
 * The Notes pane's Proficiencies & Languages box: armor, weapons, tools and
 * languages, from the classes' training (2024 SRD), the background and
 * feature effects. Pure functions, no side effects.
 */

import type { ResolvedEffects } from "./mechanicalEffects";
import { CLASS_WEAPONS, MULTICLASS_MARTIAL } from "./sheetStats";

/** Armor training a class gives. */
interface ArmorTraining {
	light: boolean;
	medium: boolean;
	heavy: boolean;
	shields: boolean;
}

/** 2024 SRD armor training by class name (first class). */
const CLASS_ARMOR: Record<string, ArmorTraining> = {
	barbarian: { light: true, medium: true, heavy: false, shields: true },
	bard: { light: true, medium: false, heavy: false, shields: false },
	cleric: { light: true, medium: true, heavy: false, shields: true },
	druid: { light: true, medium: true, heavy: false, shields: true },
	fighter: { light: true, medium: true, heavy: true, shields: true },
	monk: { light: false, medium: false, heavy: false, shields: false },
	paladin: { light: true, medium: true, heavy: true, shields: true },
	ranger: { light: true, medium: true, heavy: false, shields: true },
	rogue: { light: true, medium: false, heavy: false, shields: false },
	sorcerer: { light: false, medium: false, heavy: false, shields: false },
	warlock: { light: true, medium: false, heavy: false, shields: false },
	wizard: { light: false, medium: false, heavy: false, shields: false },
};

/** 2024 multiclass armor training (classes taken after the first). */
const MULTICLASS_ARMOR: Record<string, Partial<ArmorTraining>> = {
	barbarian: { shields: true },
	bard: { light: true },
	cleric: { light: true, medium: true, shields: true },
	druid: { light: true, medium: true, shields: true },
	fighter: { light: true, medium: true, shields: true },
	paladin: { light: true, medium: true, shields: true },
	ranger: { light: true, medium: true, shields: true },
	rogue: { light: true },
	warlock: { light: true },
};

/** The four lines of the box; "—" for none. */
export interface ProficiencyLists {
	armor: string;
	weapons: string;
	tools: string;
	languages: string;
}

/**
 * Capitalizes the first letter.
 *
 * @param s - Text.
 * @returns The text with a capital first letter.
 */
function capital(s: string): string {
	return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/**
 * Joins names, dropping duplicates (case ignored).
 *
 * @param names - The names.
 * @returns "A, b, c", or "—" for none.
 */
function list(names: string[]): string {
	const seen = new Set<string>();
	const out = names.filter((n) => {
		const k = n.trim().toLowerCase();
		if (!k || seen.has(k)) return false;
		seen.add(k);
		return true;
	});
	return out.length ? capital(out.join(", ")) : "—";
}

/**
 * Works out the character's armor, weapon, tool and language proficiencies.
 *
 * @param classes - The character's classes (content names and multiclass order).
 * @param resolved - Resolved effects with content proficiencies added (see withContentProficiencies).
 * @returns The four lines.
 */
export function proficiencyLists(classes: { name: string; order: number }[], resolved: ResolvedEffects): ProficiencyLists {
	const armor: ArmorTraining = { light: false, medium: false, heavy: false, shields: false };
	let simple = false;
	let martial = false;
	const martialWith = new Set<string>();
	for (const c of [...classes].sort((a, b) => a.order - b.order)) {
		const key = c.name.toLowerCase();
		const a = c.order === 0 ? CLASS_ARMOR[key] : MULTICLASS_ARMOR[key];
		if (a) for (const k of Object.keys(armor) as (keyof ArmorTraining)[]) armor[k] ||= !!a[k];
		if (c.order === 0) {
			const w = CLASS_WEAPONS[key] ?? { simple: true, martial: false };
			simple ||= w.simple;
			martial ||= w.martial;
			for (const p of w.martialWith ?? []) martialWith.add(p);
		} else if (MULTICLASS_MARTIAL.has(key)) {
			martial = true;
		}
	}
	/**
	 * The keys of every resolved proficiency in a category.
	 *
	 * @param category - The category ("armor", "tool", …).
	 * @returns The keys.
	 */
	const of = (category: string) => resolved.proficiencies.filter((p) => p.category === category).map((p) => p.key);

	const kinds = (["light", "medium", "heavy"] as const).filter((k) => armor[k]);
	const armorNames = kinds.length === 3 ? ["all armor"] : kinds.length ? [`${kinds.join(" and ")} armor`] : [];
	if (armor.shields) armorNames.push("shields");

	const weaponNames = [simple ? "simple" : "", martial ? "martial" : ""].filter(Boolean);
	if (!martial && martialWith.size) {
		weaponNames.push(`martial with the ${[...martialWith].join(" or ")} property`);
	}

	return {
		armor: list([...armorNames, ...of("armor")]),
		weapons: list([...weaponNames, ...of("weapon")]),
		tools: list(of("tool")),
		languages: list(["Common", ...of("language")]),
	};
}
