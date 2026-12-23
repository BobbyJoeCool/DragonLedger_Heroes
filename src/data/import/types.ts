/**
 * Shapes shared by every import format. Each format has its own converter
 * (dragonLedger.ts so far) that turns a file's text into {@link ImportedCharacter}s;
 * matching (match.ts) and saving (save.ts) work the same for all of them.
 */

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
	/** Items only: it's a tool, so it can have a row on the Stats pane. */
	tool?: boolean;
	/** Classes only: the size of its hit die. */
	hitDie?: number;
}

/** Everything on this device a character can be matched to. */
export type Catalog = Record<RefKind, CatalogEntry[]>;

/** One character read from a file, not yet matched or saved. */
export interface ImportedCharacter {
	/** The character in the app's own shape; content ids may not exist on this device yet. */
	bundle: CharacterBundle;
	/** The text to keep so this one character can be imported again. */
	original: string;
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
