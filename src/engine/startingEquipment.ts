/**
 * Starting equipment text: reads the options a class or background offers, in
 * the SRD's style ("Choose A or B: (A) Spear, and 28 GP; or (B) 50 GP") and in
 * Fight Club's ("• (a) a greataxe or (b) any martial melee weapon", one choice
 * per line), and finds the items a name can mean, so the builder can ask which
 * ("Holy Symbol", "any simple weapon"). docs/CUSTOM_CONTENT.md explains the
 * wording to people who write their own. Pure functions, no side effects.
 */

import type { ContentItem } from "../types/content";
import { itemKey, matchItem, rowKey, wordNumber, type ChoiceSlot } from "./builder";
import { isMagicItem } from "./compendium";
import { toolKey, withoutPrice } from "./skills";
import { isRangedWeapon, isSimpleWeapon } from "./sheetStats";

/** One option ("A"): items with quantities, and gold. */
export interface EquipmentOption {
	/** Its letter, in upper case. */
	key: string;
	/** The items; `note` is a condition the player checks ("if proficient"). */
	items: { quantity: number; name: string; note?: string }[];
	/** Gold pieces. */
	gp: number;
}

/** One choice between options. A group with a single option is simply given. */
export interface EquipmentGroup {
	options: EquipmentOption[];
}

/** One item the player picks: a kind of holy symbol, any simple weapon, a tool. */
export interface EquipmentPick {
	/** What the pick is saved under. */
	key: string;
	/** What to pick, for its button ("Holy Symbol"). */
	label: string;
	/** The items to pick from, by name. */
	items: ContentItem[];
	/** Whether the character also becomes proficient with it. */
	proficiency: boolean;
}

/** One thing the chosen options give. */
export interface EquipmentLine {
	quantity: number;
	/** Its name as the text writes it. */
	name: string;
	/** The item, or null when the text fits several or none. */
	item: ContentItem | null;
	/** What the player picks, when the text fits several items. */
	pick: EquipmentPick | null;
}

/** What a class or background gives, with the options chosen so far. */
export interface EquipmentPlan {
	groups: EquipmentGroup[];
	/** The option chosen in each group. */
	keys: string[];
	/** What the chosen options give, by group. */
	lines: EquipmentLine[][];
	gp: number;
	/** A tool proficiency to pick that isn't already among the lines (the gold option was chosen). */
	tool: EquipmentPick | null;
}

/** Where equipment comes from: a class or a background. */
export interface EquipmentSource {
	/** The class's or background's content id. */
	id: string;
	/** Its starting equipment text. */
	text: string | null | undefined;
	/** The options chosen: a letter per group, joined by commas ("A", "B,A"), or null. */
	chosen: string | null;
	/** Its tool proficiency lines ("Thieves' Tools", "Choose one kind of Gaming Set"). */
	tools?: readonly string[];
}

/** What a draft already picked, and items not to offer. */
export interface PickContext {
	/** Item ids picked, by {@link EquipmentPick.key}. */
	picked?: Record<string, string>;
	/** Ids of items whose source is switched off: each counts only for the pick it was saved for. */
	hidden?: readonly string[];
}

/** Numbers written as words, and articles. */
const WORDS = new Map(Object.entries({ a: 1, an: 1, the: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20 }));

/** 2014 names for things the content calls something else, by item key. */
const ALIASES = new Map([["belt pouch", "Pouch"], ["wooden shield", "Shield"], ["crossbow bolt", "Bolts"]]);

/** The artisan's tools (2024), by item key; the content lists them among all other tools. */
const ARTISAN_TOOLS = new Set(
	[
		"Alchemist's Supplies",
		"Brewer's Supplies",
		"Calligrapher's Supplies",
		"Carpenter's Tools",
		"Cartographer's Tools",
		"Cobbler's Tools",
		"Cook's Utensils",
		"Glassblower's Tools",
		"Jeweler's Tools",
		"Leatherworker's Tools",
		"Mason's Tools",
		"Painter's Supplies",
		"Potter's Tools",
		"Smith's Tools",
		"Tinker's Tools",
		"Weaver's Tools",
		"Woodcarver's Tools",
	].map(itemKey),
);

/** Text that ties a tool to a proficiency: the Monk's "chosen for the tool proficiency above", the Soldier's "(same as above)". */
const SAME_TOOL = /\s*(?:chosen for the tool proficiency above|\(same as above\))/i;

/** The most of one item a player picks one by one ("two martial weapons"); more share one pick. */
const MAX_SEPARATE = 4;

/**
 * A tool's name without its price or its family ("Smith's Tools (20 GP)" → "Smith's Tools", "Musical Instrument, Lute" → "Lute").
 *
 * @param name - The item's name.
 * @returns The short name.
 */
export function toolLabel(name: string): string {
	return withoutPrice(name).replace(/^[^,]+,\s*/, "");
}

/**
 * Takes the number off the front of an item ("two handaxes", "6 Javelins", "a shield").
 *
 * @param text - The text.
 * @returns The number, or null when there's none, and the rest.
 */
function readCount(text: string): { count: number | null; rest: string } {
	const m = text.match(/^(\d+|[a-z]+)\s+(.+)$/i);
	const count = m ? (/^\d+$/.test(m[1]) ? parseInt(m[1], 10) : (WORDS.get(m[1].toLowerCase()) ?? null)) : null;
	return { count, rest: m && count !== null ? m[2] : text };
}

/**
 * Reads one item or amount of gold ("two handaxe", "arrows (20)", "9 GP") into an option.
 *
 * Side effect: adds to `option`.
 *
 * @param raw - The text.
 * @param option - The option it belongs to.
 */
function readPart(raw: string, option: EquipmentOption): void {
	// A condition the player checks ("chain mail (if proficient)"), kept apart so the name still matches.
	const note = raw.match(/\((if proficient)\)/i)?.[1];
	const part = raw
		.replace(/^\s*(?:and|or)\s+/i, "")
		.replace(/\s*\(if proficient\)/i, "")
		.trim()
		.replace(/[;.]$/, "");
	if (!part) return;
	const coins = part.match(/^(\d+)\s*GP$/i);
	if (coins) {
		option.gp += parseInt(coins[1], 10);
		return;
	}
	const { count, rest } = readCount(part);
	let quantity = count ?? 1;
	let name = rest.replace(/^set of /i, "");
	// "arrows (20)" is twenty arrows. With a number in front as well, the brackets are the size of each stack.
	const stack = name.match(/^(.+?)\s*\((\d+)\)$/);
	if (stack && quantity === 1) {
		name = stack[1];
		quantity = parseInt(stack[2], 10);
	}
	option.items.push({ quantity, name: ALIASES.get(itemKey(name)) ?? name, ...(note ? { note } : {}) });
}

/**
 * Splits text at its "and"s, keeping an item with "and" in its name whole
 * ("a block and tackle and a shield" → "a block and tackle", "a shield").
 *
 * @param text - The text between two commas.
 * @param known - Every item's name, as a key.
 * @returns The parts.
 */
function splitAnds(text: string, known: ReadonlySet<string>): string[] {
	// An "and" inside brackets belongs to the item.
	const pieces = text.split(/\s+and\s+(?![^()]*\))/i);
	const out: string[] = [];
	for (let i = 0; i < pieces.length; ) {
		// The longest run of pieces that is one item's name; a single piece when none is.
		let end = pieces.length;
		while (end > i + 1 && !known.has(itemKey(readCount(pieces.slice(i, end).join(" and ")).rest))) end--;
		out.push(pieces.slice(i, end).join(" and "));
		i = end;
	}
	return out;
}

/**
 * Reads one option's text into items and gold.
 *
 * @param key - The option's letter.
 * @param text - The text after it.
 * @param known - Every item's name, as a key, so a name with "and" in it ("Block and Tackle") stays whole.
 * @returns The option.
 */
function readOption(key: string, text: string, known: ReadonlySet<string>): EquipmentOption {
	const option: EquipmentOption = { key: key.toUpperCase(), items: [], gp: 0 };
	const parts = text
		// What a container holds is listed after it: "quiver of arrows (20)", "a belt pouch containing 15 gp".
		.replace(/\b(quiver|pouch) (?:of|with|containing) /gi, "$1, ")
		// Commas outside brackets.
		.split(/,\s*(?![^()]*\))/);
	for (const part of parts) {
		for (const piece of splitAnds(part.replace(/^\s*(?:and|or)\s+/i, "").trim(), known)) readPart(piece, option);
	}
	return option;
}

/**
 * Makes each part of a line with `<br>` in it a bullet, because `<br>` separates choices in a table cell.
 *
 * @param line - One line of the text.
 * @returns The line, or its parts on lines of their own.
 */
function splitBreaks(line: string): string {
	const parts = line.split(/<br\s*\/?>/i);
	if (parts.length === 1) return line;
	const out: string[] = [];
	for (const part of parts.map((p) => p.trim()).filter(Boolean)) {
		const last = out.length - 1;
		if (/\([a-z]\)/i.test(part) || /^(?:•|[-*]\s)/.test(part)) {
			// Letters are read the same with or without a bullet; a part with its own bullet has one already.
			out.push(part);
		} else if (last >= 0 && (/(?:,|\b(?:and|or))$/i.test(out[last]) || /^(?:and|or)\b/i.test(part))) {
			// A sentence broken over lines ("Spear,<br>and 5 GP") goes on with the part before it.
			out[last] += ` ${part}`;
		} else if (/^[*_]*(?:choose|you|alternatively)\b|:[*_]*$/i.test(part)) {
			// Introductions ("Choose A or B:", "You start with the following.") aren't items.
			out.push(part);
		} else {
			out.push(`• ${part}`);
		}
	}
	return out.join("\n");
}

/**
 * Reads starting equipment text into its choices, in the SRD's style or Fight Club's.
 *
 * @param text - The text.
 * @param items - Every item, for names with "and" in them.
 * @returns The choices in order; empty when the text offers none the app can read.
 */
export function equipmentGroups(text: string | null | undefined, items: readonly ContentItem[] = []): EquipmentGroup[] {
	const lines = (text ?? "")
		.split("\n")
		.map(splitBreaks)
		.join("\n")
		// Every bullet starts its own line, also inside a one-line table cell. "- " and "* " count at the start of a line.
		.replace(/•/g, "\n•")
		.replace(/^[ \t]*[-*][ \t]+/gm, "• ")
		.replace(/[*_]/g, "")
		// Open5e's SRD text has a stray space after "Ar" in some words ("Leather Ar mor", "20 Ar rows",
		// "Ar cane Focus"). "Ar" is never a word of its own, so joining it to what follows is safe.
		.replace(/\bAr (?=[a-z])/g, "Ar")
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);
	/** Each choice's text, and whether it came from a bullet. */
	const found: { text: string; bullet: boolean }[] = [];
	for (const line of lines) {
		const bullet = line.startsWith("•");
		const body = line.replace(/^•\s*/, "");
		const first = body.match(/\(([a-z])\)/i)?.[1].toUpperCase();
		const last = found[found.length - 1];
		if (first) {
			// "(B) …" on a line of its own goes on with the choice above it. A bullet with
			// several letters is a whole choice, whatever letter it starts at ("• (c) … or (d) …").
			const whole = bullet && (body.match(/\([a-z]\)/gi) ?? []).length > 1;
			if (first !== "A" && last && !whole) last.text += ` ${body}`;
			else found.push({ text: body, bullet });
		} else if (bullet) {
			const given = body.replace(/^equipment:\s*/i, "");
			// Fight Club lists proficiencies the same way ("• Armor: light"); those aren't equipment.
			if (!/^[a-z ]+:/i.test(given)) found.push({ text: `(A) ${given}`, bullet });
		} else if (/^equipment:/i.test(body)) {
			found.push({ text: `(A) ${body.replace(/^equipment:\s*/i, "")}`, bullet: true });
		} else if (last && !last.bullet) {
			// SRD text broken over lines.
			last.text += ` ${body}`;
		}
	}
	const known = new Set(items.map(rowKey));
	return found.map((choice) => {
		const options: EquipmentOption[] = [];
		const re = /\(([a-z])\)\s*([\s\S]*?)(?=[;,]?\s*(?:or\s+)?\([a-z]\)|$)/gi;
		let m: RegExpExecArray | null;
		while ((m = re.exec(choice.text))) options.push(readOption(m[1], m[2], known));
		return { options };
	});
}

/**
 * The option chosen in each group: the saved letter while the group still has it, else the first.
 *
 * @param chosen - The saved letters ("A", "B,A"), or null.
 * @param groups - The choices.
 * @returns A letter per group.
 */
export function chosenKeys(chosen: string | null, groups: readonly EquipmentGroup[]): string[] {
	const saved = (chosen ?? "").split(",");
	return groups.map((g, i) => (g.options.find((o) => o.key === saved[i]) ?? g.options[0]).key);
}

/**
 * The items one phrase can mean, when it names a kind of item: "any simple
 * melee weapon", "Artisan's Tools", or the first part of names like "Holy
 * Symbol, Amulet".
 *
 * @param phrase - The phrase, without "any" or "of your choice".
 * @param items - Every item.
 * @returns The items; empty when none fits.
 */
function kindOf(phrase: string, items: readonly ContentItem[]): ContentItem[] {
	const weapon = phrase.match(/^(?:(simple|martial)\s+)?(?:(melee|ranged)\s+)?weapons?$/i);
	if (weapon) {
		const [, training, reach] = weapon.map((w) => w?.toLowerCase());
		return items.filter(
			(i) =>
				i.type === "weapon" &&
				// Open5e files Acid, Net and Torch under weapons too, without damage.
				!!i.damageDice &&
				!isMagicItem(i) &&
				(!training || isSimpleWeapon(i) === (training === "simple")) &&
				(!reach || isRangedWeapon(i) === (reach === "ranged")),
		);
	}
	const key = itemKey(phrase);
	if (key === itemKey("Artisan's Tools")) return items.filter((i) => ARTISAN_TOOLS.has(itemKey(toolLabel(i.name))));
	const family = items.filter((i) => i.name.includes(",") && !isMagicItem(i) && itemKey(i.name.split(",")[0]) === key);
	if (family.length) return family;
	const one = matchItem(phrase, items) ?? items.find((i) => otherNames(i.name).some((n) => itemKey(n) === key));
	return one ? [one] : [];
}

/**
 * Other ways to write an item's name: without its price, without its family, and the family last
 * ("Smith's Tools (20 GP)" → "Smith's Tools"; "Musical Instrument, Lute" → "Lute"; "Clothes, Traveler's" → "Traveler's Clothes").
 *
 * @param name - The item's name.
 * @returns The other names; empty when there are none.
 */
function otherNames(name: string): string[] {
	const label = toolLabel(name);
	if (label === name) return [];
	return name.includes(",") ? [label, `${label} ${name.split(",")[0]}`] : [label];
}

/**
 * The items a name in equipment text can mean.
 *
 * @param name - The name ("Longsword", "Musical Instrument of your choice", "any martial weapon").
 * @param items - Every item.
 * @returns One item when the name is exact, several to pick from, or none when nothing fits. By name.
 */
export function itemChoices(name: string, items: readonly ContentItem[]): ContentItem[] {
	const exact = matchItem(name, items);
	if (exact) return [exact];
	const plain = pickLabel(name);
	const found = new Set(plain.split(/\s+or\s+/i).flatMap((phrase) => kindOf(phrase.replace(/^(?:any(?: other)?|an?)\s+/i, "").trim(), items)));
	return [...found].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * What a pick is called: the text without the words that only say there's a choice.
 *
 * @param name - The name in the text ("Musical Instrument of your choice").
 * @returns The label ("Musical Instrument").
 */
export function pickLabel(name: string): string {
	const label = name
		.replace(SAME_TOOL, "")
		.replace(/\s*\(?(?:one )?of your choice\)?/i, "")
		.replace(/^any (?:other )?/i, "")
		// Each of "two martial weapons" is picked on its own.
		.replace(/\bweapons$/i, "weapon")
		.trim();
	return label ? label[0].toUpperCase() + label.slice(1) : name;
}

/**
 * The tool proficiency a text lets the player pick ("Choose one kind of Gaming Set").
 *
 * @param key - The pick's key.
 * @param lines - Its tool proficiency lines.
 * @param offered - Finds the items to offer for a pick's key and a name.
 * @returns The pick, or null when the lines name their tools or ask for more than one.
 */
function toolPick(key: string, lines: readonly string[], offered: (key: string, name: string) => ContentItem[]): EquipmentPick | null {
	const kind = lines.map((line) => line.trim().match(/^choose (?:one|1)(?: (?:type|kind) of)? (.+)$/i)?.[1]).find(Boolean);
	const choices = kind ? offered(key, kind) : [];
	return kind && choices.length ? { key, label: pickLabel(kind), items: choices, proficiency: true } : null;
}

/** Tools a class grants one of when it isn't the character's first (2024 rules; the content doesn't have them), by class name in lower case. */
const MULTICLASS_TOOLS = new Map([["bard", "Musical Instrument"]]);

/**
 * The tool proficiencies a class lets the player pick apart from its equipment:
 * several at once ("Choose 3 Musical Instruments"), or the one an added class
 * brings. A first class's single tool is asked for with the equipment ({@link equipmentPlan}).
 *
 * @param cls - The class.
 * @param line - Its core traits' Tool Proficiencies line.
 * @param items - Every item.
 * @param first - Whether it's the character's first class.
 * @returns The choice, or null when there's none or no item fits.
 */
export function classToolSlot(cls: { id: string; name: string }, line: string | undefined, items: readonly ContentItem[], first: boolean): ChoiceSlot | null {
	const several = first ? line?.trim().match(/^choose (\w+) (?:different )?(?:(?:types|kinds) of )?(.+)$/i) : null;
	const kind = first ? several?.[2] : MULTICLASS_TOOLS.get(cls.name.trim().toLowerCase());
	const wanted = first ? wordNumber(several?.[1] ?? "") : 1;
	if (!kind || (first && wanted < 2)) return null;
	// "Musical Instruments" means the kinds of it, even when a source also has an item with just that name.
	const kinds = itemChoices(kind, items.filter((i) => itemKey(i.name) !== itemKey(kind)));
	const tools = kinds.length ? kinds : itemChoices(kind, items);
	if (!tools.length) return null;
	return {
		key: `${cls.id}:${first ? "tools" : "multiclassTools"}:1`,
		kind: "tools",
		classId: cls.id,
		level: 1,
		// The same tool from two sources is one proficiency.
		count: Math.min(wanted, new Set(tools.map(toolKey)).size),
		featureId: null,
		title: pickLabel(kind),
		toolOptions: tools.map((i) => i.id),
	};
}

/**
 * Works out what a class or background gives with the options chosen, and what's left to pick.
 *
 * @param source - The class or background.
 * @param items - Every item.
 * @param context - What's picked already, and items not to offer.
 * @returns The plan.
 */
export function equipmentPlan(source: EquipmentSource, items: readonly ContentItem[], { picked = {}, hidden = [] }: PickContext = {}): EquipmentPlan {
	const off = new Set(hidden);
	// Switched-off items are left out before names are compared, so one can't stand in for a switched-on item of the same name.
	const on = items.filter((i) => !off.has(i.id));
	/**
	 * The items one pick offers.
	 *
	 * @param key - The pick's key.
	 * @param name - The name in the text.
	 * @returns Those from sources switched on that the name can mean, and the one already picked.
	 */
	const offered = (key: string, name: string): ContentItem[] => {
		const kept = items.filter((i) => off.has(i.id) && picked[key] === i.id);
		return [...itemChoices(name, on), ...itemChoices(name, kept)].sort((a, b) => a.name.localeCompare(b.name));
	};
	const groups = equipmentGroups(source.text, items);
	const keys = chosenKeys(source.chosen, groups);
	const toolKey = `${source.id}:tool`;
	const tool = toolPick(toolKey, source.tools ?? [], offered);
	let gp = 0;
	let toolGiven = false;
	const lines = groups.map((group, g) => {
		const option = group.options.find((o) => o.key === keys[g])!;
		gp += option.gp;
		return option.items.flatMap(({ quantity, name }, i): EquipmentLine[] => {
			const given: EquipmentLine = { quantity, name, item: null, pick: null };
			// The same pick as the proficiency, so the tool is only asked for once. It offers what both lines
			// allow: "Gaming Set (Dice) (same as above)" leaves only the dice of "one kind of Gaming Set".
			if (SAME_TOOL.test(name)) {
				const fits = offered(toolKey, name);
				const choices = tool ? tool.items.filter((i) => fits.includes(i)) : fits;
				// Without a proficiency to pick, a single item is simply given (below).
				if (tool ? choices.length : choices.length > 1) {
					toolGiven = true;
					const label = tool && choices.length === tool.items.length ? tool.label : pickLabel(name);
					return [{ ...given, pick: { key: toolKey, label, items: choices, proficiency: true } }];
				}
			}
			const all = itemChoices(name, on);
			if (all.length === 1) return [{ ...given, item: all[0] }];
			// "Two martial weapons" can be two different ones.
			const each = quantity <= MAX_SEPARATE ? quantity : 1;
			const separate = Array.from({ length: each }, (_, n): EquipmentLine => {
				const key = [source.id, g, option.key, i, n].join(":");
				const choices = offered(key, name);
				return {
					quantity: each === 1 ? quantity : 1,
					name,
					item: choices.length === 1 ? choices[0] : null,
					pick: choices.length > 1 ? { key, label: pickLabel(name), items: choices, proficiency: false } : null,
				};
			});
			// Nothing on offer for any of them: one line, as for a name that matches nothing.
			return separate.some((l) => l.item || l.pick) ? separate : [given];
		});
	});
	return { groups, keys, lines, gp, tool: toolGiven ? null : tool };
}

/**
 * Every pick a plan asks for.
 *
 * @param plan - The plan.
 * @returns The picks: the items in the chosen options, then a tool proficiency on its own.
 */
export function planPicks(plan: EquipmentPlan): EquipmentPick[] {
	return [...plan.lines.flat().map((l) => l.pick), plan.tool].filter((p): p is EquipmentPick => !!p);
}

/**
 * The item picked for a choice. With a single item to pick from, it's that one.
 *
 * @param pick - The choice.
 * @param picked - Item ids by {@link EquipmentPick.key}.
 * @returns The item, or null when nothing it still offers is picked.
 */
export function pickedItem(pick: EquipmentPick, picked: Record<string, string>): ContentItem | null {
	if (pick.items.length === 1) return pick.items[0];
	return pick.items.find((i) => i.id === picked[pick.key]) ?? null;
}
