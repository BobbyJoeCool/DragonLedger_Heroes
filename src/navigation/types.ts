/** Route names and params for the app's root stack navigator. */

import type { NativeStackScreenProps } from "@react-navigation/native-stack";

/** Every root stack route and the params it takes. */
export type RootStackParamList = {
	/** Home; `tab` opens it on Characters, Compendium or Settings. */
	CharacterList: { tab?: "characters" | "compendium" | "settings" } | undefined;
	/** Settings on its own page (opened from the sheet's ☰ menu). */
	Settings: undefined;
	/** How to write starting equipment for your own classes and backgrounds. */
	CustomContentHelp: undefined;
	CharacterSheet: { characterId: string };
	/** The Character Builder; `characterId` resumes a draft. */
	CreateWizard: { characterId?: string } | undefined;
	LevelUpWizard: { characterId: string };
	/** The choices a character left for later. */
	OpenChoices: { characterId: string };
	/** Import a character; `redoCharacterId` reads an imported character's kept file again. */
	Import: { redoCharacterId?: string } | undefined;
	ThemeEditor: { basedOn: string; editId?: string };
	/** Sheet pages not yet folded into the panes; opened from the ☰ menu's More group. */
	Resources: undefined;
	Companions: undefined;
	CompanionDetail: { companionId: string };
	/** Development builds only: the shared component gallery. */
	ComponentGallery: undefined;
};

/** Props a root stack screen receives (navigation and route). */
export type RootStackProps<T extends keyof RootStackParamList> =
	NativeStackScreenProps<RootStackParamList, T>;
