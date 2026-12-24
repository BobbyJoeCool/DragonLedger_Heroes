/**
 * Shapes shared by every import format. Each format has its own converter
 * (dragonLedger.ts, fightClub.ts, characterCraft.ts) that turns a file's text into {@link ImportedCharacter}s;
 * matching (match.ts) and saving (save.ts) work the same for all of them.
 */

import { fallbackName } from "../../engine/home";
import type { CharacterBundle } from "../characterExport";

/** An app Import can read a file from. */
export type ImportSource = "dragonLedger" | "fightClub" | "characterCraft";

/** Kinds of rules content a character points to by id. */
export type RefKind = "class" | "subclass" | "species" | "background" | "spell" | "item" | "condition" | "creature";

/** One compendium entry, as little as matching needs. */
export interface CatalogEntry {
	id: string;
	name: string;
	/** Subclasses only: the class it belongs to. */
	classId?: string;
	/** Items only: other items can be put in it. */
	container?: boolean;
	/** Items only: a container whose contents don't add to the load, like a Bag of Holding. */
	weightless?: boolean;
	/** Items only: it's a tool, so it can have a row on the Stats pane. */
	tool?: boolean;
	/** Classes only: the size of its hit die. */
	hitDie?: number;
	/** Classes, subclasses, species and backgrounds: the features it gives and the class level each comes at. */
	features?: { id: string; name: string; level: number }[];
	/** Backgrounds only: the keys of the skills it makes the character proficient in. */
	skills?: string[];
}

/** Everything on this device a character can be matched to. */
export type Catalog = Record<RefKind, CatalogEntry[]>;

/** Marks a content id that is only a name: some apps' files have no ids. */
const NAME_PREFIX = "name:";

/**
 * The stand-in id for content a file only names.
 *
 * @param name - The name in the file.
 * @returns The id; no compendium has one like it.
 */
export function nameId(name: string): string {
	return NAME_PREFIX + name;
}

/**
 * A readable name for a content id that isn't on this device.
 *
 * @param id - A content id, or a stand-in from {@link nameId}.
 * @returns The name.
 */
export function idName(id: string): string {
	return id.startsWith(NAME_PREFIX) ? id.slice(NAME_PREFIX.length) : fallbackName(id);
}

/** Features that name the subclass: "Sacred Oath: Oath of the Ancients", "Monk Subclass: Warrior of the Open Hand". */
export const SUBCLASS_FEATURE =
	/^(?:Primal Path|Bard College|Divine Domain|Druid Circle|Martial Archetype|Monastic Tradition|Sacred Oath|Ranger (?:Archetype|Conclave)|Roguish Archetype|Sorcerous Origin|Otherworldly Patron|Arcane Tradition|\w+ Subclass)(?:: (.+))?$/i;

/**
 * On a feature row until its spell is matched: the feature's counter pays for casting that spell, so it becomes the
 * spell's free casts and leaves the feature. Without the spell it stays, so the uses aren't lost.
 */
export interface FreeCastRow {
	/** The spell's content id. */
	freeCastOf?: string;
	/** The row is only there for the counter, so it goes when the counter does. */
	onlyCounts?: boolean;
}

/** A picture from a file. */
export interface Portrait {
	/** The picture's bytes in base64. */
	base64: string;
	type: "jpg" | "png";
}

/** One character read from a file, not yet matched or saved. */
export interface ImportedCharacter {
	/** The character in the app's own shape; content ids may not exist on this device yet. */
	bundle: CharacterBundle;
	/** The text to keep so this one character can be imported again. */
	original: string;
	/** The names of features in the file that weren't read, because they belong to a subclass the character doesn't have. */
	leftOut?: string[];
	/** Its picture, when the file has one. */
	portrait?: Portrait;
	/** Where its picture is on the web, when the file only links to one. Downloaded when the character is saved. */
	portraitLink?: string;
}

/** What a converter found in a file. */
export interface ReadFile {
	/** The characters that can be imported (at least one). */
	characters: ImportedCharacter[];
	/** One sentence for each character that can't be. */
	problems: string[];
}

/** A file Import can't use. The message is written for the player. */
export class ImportError extends Error {
	/**
	 * @param message - What's wrong, in plain words.
	 */
	constructor(message: string) {
		super(message);
		this.name = "ImportError";
	}
}
