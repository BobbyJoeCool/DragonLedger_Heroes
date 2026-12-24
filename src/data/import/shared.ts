/** What the converters of other apps' files share. */

import { levelHp } from "../../engine/hp";
import type { CharacterClass, CharacterHpRoll } from "../../types/character";
import type { Portrait } from "./types";

/** Entries that describe the species or background, or that the app already covers, rather than being features. */
export const NOT_FEATURES = /^(description|age|size|speed|life ?span|creature type|suggested characteristics|ability score (increases?|improvement)|starting .+)$/i;

/** What a backpack holds, in pounds. */
export const BACKPACK_POUNDS = 30;

/**
 * A name without the rules version compendiums add: "Monk (One D&D)", "Monk 2024", "Monk [2024]", "Level 3: Deflect Attacks".
 *
 * @param name - The name in the file.
 * @returns The plain name.
 */
export function withoutEdition(name: string): string {
	return name
		.replace(/^Level \d+: /i, "")
		.replace(/\s*([([](One D&D|(5\.5e?|2014|2024))[^)\]]*[)\]]|\b(2014|2024))$/i, "")
		.trim();
}

/**
 * Hit point records that add up to the file's maximum. The file only has the total; keeping
 * records (instead of a fixed maximum) lets levelling up and Constitution changes work as usual.
 * What's shared out is what each level adds, Constitution included, because the sheet never
 * counts a level as less than 1.
 *
 * @param total - The maximum in the file, Constitution included.
 * @param classes - The class rows.
 * @param dice - Each class's hit die, in the same order.
 * @param conMod - The Constitution modifier.
 * @returns One record per level.
 */
export function readHpRolls(total: number, classes: CharacterClass[], dice: number[], conMod: number): CharacterHpRoll[] {
	const levels = classes.flatMap((c, i) => Array.from({ length: c.level }, () => ({ classId: c.classId, die: dice[i] })));
	const least = levelHp(1, conMod);
	// A total below the least possible can't be written as rolls; the converter sets it as a fixed maximum.
	let left = Math.max(levels.length * least, total);
	// A total the dice can't reach (a bonus the file doesn't explain) has to go over them somewhere.
	const reachable = left <= levels.reduce((sum, l) => sum + levelHp(l.die, conMod), 0);
	const adds: number[] = [];
	// Level 1 first, then the smallest dice: what doesn't fit on those is left for the bigger ones.
	const order = levels.map((_, i) => i).sort((a, b) => (a === 0 ? -1 : b === 0 ? 1 : levels[a].die - levels[b].die));
	order.forEach((i, done) => {
		const after = levels.length - done - 1;
		const most = levelHp(levels[i].die, conMod);
		const share = Math.ceil(left / (after + 1));
		// Level 1 is the die's maximum when that leaves the least for every later level; the rest is spread evenly.
		adds[i] = i === 0 && after > 0 ? Math.min(most, left - after * least) : reachable ? Math.min(most, share) : share;
		left -= adds[i];
	});
	return levels.map(({ classId }, i) => ({ id: "", characterId: "", classId, characterLevel: i + 1, method: i === 0 ? "max" : "rolled", rollValue: adds[i] - conMod, conModifierSnapshot: conMod }));
}

/**
 * What kind of picture a base64 text is, from how the first bytes of a JPEG and a PNG look in base64.
 *
 * @param base64 - The text.
 * @returns The kind, or null for anything else.
 */
export function pictureType(base64: string): Portrait["type"] | null {
	return base64.startsWith("/9j/") ? "jpg" : base64.startsWith("iVBORw0KGgo") ? "png" : null;
}

/**
 * The website a picture is on, to tell the player where it comes from.
 *
 * @param link - The picture's address.
 * @returns The site's name ("i.imgur.com"), or null when the address isn't a plain, secure one.
 */
export function linkSite(link: string): string | null {
	// A name in front of an "@" would make the address look like another site's, so those aren't used.
	return /^https:\/\/([a-z0-9.-]+)(?::\d+)?(?:[/?#]|$)/i.exec(link)?.[1].toLowerCase() ?? null;
}
