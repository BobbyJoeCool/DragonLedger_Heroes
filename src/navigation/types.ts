/** Route names and params for the app's root stack navigator. */

import type { NativeStackScreenProps } from "@react-navigation/native-stack";

/** Every root stack route and the params it takes. */
export type RootStackParamList = {
	CharacterList: undefined;
	CharacterSheet: { characterId: string };
	CreateWizard: undefined;
	LevelUpWizard: { characterId: string };
	ThemeEditor: { basedOn: string; editId?: string };
	/** Sheet pages not yet folded into the panes; opened from the ☰ menu's More group. */
	Combat: undefined;
	Resources: undefined;
	Features: undefined;
	Companions: undefined;
	CompanionDetail: { companionId: string };
	/** Development builds only: the shared component gallery. */
	ComponentGallery: undefined;
};

/** Props a root stack screen receives (navigation and route). */
export type RootStackProps<T extends keyof RootStackParamList> =
	NativeStackScreenProps<RootStackParamList, T>;
