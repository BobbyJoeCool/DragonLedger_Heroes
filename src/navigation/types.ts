import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";

export type RootStackParamList = {
	CharacterList: undefined;
	CharacterSheet: { characterId: string };
	CreateWizard: undefined;
	LevelUpWizard: { characterId: string };
	ThemeEditor: { basedOn: string; editId?: string };
};

export type SheetTabParamList = {
	Summary: undefined;
	Combat: undefined;
	Inventory: undefined;
	Spellbook: undefined;
	Attributes: undefined;
	More: undefined;
};

export type MoreStackParamList = {
	MoreMenu: undefined;
	Resources: undefined;
	Features: undefined;
	Notes: undefined;
	Companions: undefined;
	CompanionDetail: { companionId: string };
	/** Development builds only: the shared component gallery. */
	ComponentGallery: undefined;
};

export type RootStackProps<T extends keyof RootStackParamList> =
	NativeStackScreenProps<RootStackParamList, T>;

export type SheetTabProps<T extends keyof SheetTabParamList> =
	BottomTabScreenProps<SheetTabParamList, T>;
