/**
 * Component tests for the Compendium tab (Phase 9.8b): categories and counts,
 * search and filter chips, the entry card, bookmarks and recently viewed,
 * the source switches, Add to [character] for spells, items and feats, and
 * monster attack rolls saved to a chosen character, and writing custom entries
 * (+ New, Copy, Edit, Delete). The content and character
 * tables are mocked; the stores are real.
 */

import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { PopupProvider } from "../../components/ui/Popup";
import { CompendiumPage, chipSlug, compendiumLayout } from "../../screens/compendium/CompendiumPage";
import { useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import * as contentDb from "../../db/contentDb";
import * as charDb from "../../db/characterDb";
import type { AppSettings, Character, CharacterClass, CharacterState } from "../../types/character";

const mockSpells = [
	{ id: "bless", sourceId: "srd2024", name: "Bless", level: 1, school: "enchantment", castingTime: "1 action", range: "30 feet", duration: "up to 1 minute", concentration: 1, ritual: 0, components: '{"v":true,"s":true,"m":true,"mDesc":"a holy symbol"}', classes: '["srd_cleric","srd_paladin"]', description: "You bless up to three creatures.", extraData: null },
	{ id: "fire-bolt", sourceId: "srd2024", name: "Fire Bolt", level: 0, school: "evocation", castingTime: "1 action", range: "120 feet", duration: "Instantaneous", concentration: 0, ritual: 0, components: '{"v":true,"s":true}', classes: '["srd_wizard"]', description: "A mote of fire.", extraData: null },
	{ id: "hb-blink", sourceId: "homebrew-bob", name: "Blinkstep", level: 1, school: "conjuration", castingTime: "1 bonus action", range: "Self", duration: "Instantaneous", concentration: 0, ritual: 0, components: '{"v":true}', classes: "[]", description: "Homebrew.", extraData: null },
];
const mockClasses = [
	{ id: "srd_cleric", sourceId: "srd2024", name: "Cleric", hitDie: 8, primaryAbility: "[]", savingThrowProficiencies: '["WIS","CHA"]', casterType: "FULL", spellcastingAbility: "INT", progression: "[]", description: null, extraData: null },
	{ id: "srd_wizard", sourceId: "srd2024", name: "Wizard", hitDie: 6, primaryAbility: "[]", savingThrowProficiencies: '["INT","WIS"]', casterType: "FULL", spellcastingAbility: "INT", progression: "[]", description: null, extraData: null },
	{ id: "srd_fighter", sourceId: "srd2024", name: "Fighter", hitDie: 10, primaryAbility: "[]", savingThrowProficiencies: '["STR","CON"]', casterType: "NONE", spellcastingAbility: null, progression: '[{"level":1,"featureId":"second-wind"},{"level":4,"featureId":"asi"},{"level":8,"featureId":"asi"}]', description: null, extraData: null },
];
const mockItems = [
	{ id: "longsword", sourceId: "srd2024", name: "Longsword", type: "weapon", weight: 3, cost: "15", featureIds: null, actionIds: null, damageDice: "1d8", damageType: "slashing", weaponProperties: null, weaponRange: null, baseAc: null, armorType: null, stealthDisadvantage: null, maxDexBonus: null, requiresAttunement: null, charges: null, rechargeOn: null, rarity: null, description: null, extraData: null },
	{ id: "bag-of-holding", sourceId: "srd2024", name: "Bag of Holding", type: "wondrous-item", weight: 15, cost: "0", featureIds: null, actionIds: null, damageDice: null, damageType: null, weaponProperties: null, weaponRange: null, baseAc: null, armorType: null, stealthDisadvantage: null, maxDexBonus: null, requiresAttunement: 0, charges: null, rechargeOn: null, rarity: "uncommon", description: "A bag.", extraData: null },
	{ id: "shield", sourceId: "srd2024", name: "Shield", type: "armor", weight: 6, cost: "10", featureIds: null, actionIds: null, damageDice: null, damageType: null, weaponProperties: null, weaponRange: null, baseAc: 2, armorType: "heavy", stealthDisadvantage: 0, maxDexBonus: null, requiresAttunement: null, charges: null, rechargeOn: null, rarity: null, description: null, extraData: null },
	{ id: "hb-warhorse", sourceId: "homebrew-bob", name: "Warhorse", type: "mount", weight: null, cost: "400", featureIds: null, actionIds: null, damageDice: null, damageType: null, weaponProperties: null, weaponRange: null, baseAc: null, armorType: null, stealthDisadvantage: null, maxDexBonus: null, requiresAttunement: null, charges: null, rechargeOn: null, rarity: null, description: null, extraData: null },
];
const mockFeats = [{ id: "alert", sourceId: "srd2024", name: "Alert", featureType: "FEAT_ORIGIN", prerequisite: null, mechanicalEffects: '["Initiative Proficiency."]', description: "Always on the lookout.", extraData: null }];
const mockMonsters = [
	{ id: "owlbear", sourceId: "srd2024", name: "Owlbear", cr: 3, size: "large", type: "monstrosity", ac: 13, acType: null, hitDice: "7d10+21", proficiencyBonus: 2, speeds: '{"walk":40,"climb":40}', abilityScores: '{"strength":20,"dexterity":12,"constitution":17,"intelligence":3,"wisdom":12,"charisma":7}', savingThrows: null, skillProficiencies: null, resistances: null, immunities: null, vulnerabilities: null, conditionImmunities: null, senses: '{"darkvision":60,"passivePerception":15}', languages: "", legendaryResistances: 0, featureIds: null, actionIds: '["owlbear_multiattack","owlbear_rend"]', bonusActionIds: null, reactionIds: null, legendaryActionIds: null, description: null, extraData: '{"experiencePoints":700,"alignment":"unaligned"}' },
];
const mockActions = [
	{ id: "owlbear_multiattack", sourceId: "srd2024", name: "Multiattack", actionEconomy: "action", attackBonus: null, saveDc: null, saveAbility: null, damageDice: null, damageType: null, range: null, areaOfEffect: null, description: "The owlbear makes two Rend attacks.", extraData: null },
	{ id: "owlbear_rend", sourceId: "srd2024", name: "Rend", actionEconomy: "action", attackBonus: 7, saveDc: null, saveAbility: null, damageDice: "2d8+5", damageType: "slashing", range: "5 ft", areaOfEffect: null, description: "Melee Attack Roll: +7, reach 5 ft.", extraData: null },
];
const mockFeatures = [
	{ id: "second-wind", sourceId: "srd2024", name: "Second Wind", featureType: "CLASS", prerequisite: null, mechanicalEffects: null, description: null, extraData: null },
	{ id: "asi", sourceId: "srd2024", name: "Ability Score Improvement", featureType: "CLASS", prerequisite: null, mechanicalEffects: null, description: null, extraData: null },
];
const mockConditions = [
	{ id: "grappled", sourceId: "srd2024", name: "Grappled", featureIds: "[]", description: "Speed 0.", extraData: null },
	{ id: "homebrew_1", sourceId: "homebrew", name: "Hexed", featureIds: "[]", description: "Bad luck.", extraData: null },
];
const mockUsers = jest.fn(async (_id: string): Promise<{ id: string; name: string }[]> => []);
const mockDelete = jest.fn(async (_kind: string, _id: string) => {});
jest.mock("../../data/customEntries", () => ({ getEntryUsers: (id: string) => mockUsers(id), deleteEntry: (kind: string, id: string) => mockDelete(kind, id) }));

jest.mock("../../db/contentDb", () => ({
	...jest.requireActual("../../db/contentDb"),
	getAll: jest.fn(async (table: string) => {
		const tables: Record<string, unknown[]> = {
			contentSpells: mockSpells,
			contentClasses: mockClasses,
			contentItems: mockItems,
			contentMonsters: mockMonsters,
			contentConditions: mockConditions,
		};
		return tables[table] ?? [];
	}),
	getFeats: jest.fn(async () => mockFeats),
	getById: jest.fn(async () => null),
	getByIds: jest.fn(async (table: string, ids: string[]) => {
		const rows: { id: string }[] = table === "contentActions" ? mockActions : table === "contentClasses" ? mockClasses : table === "contentFeatures" ? mockFeatures : [];
		return rows.filter((r) => ids.includes(r.id));
	}),
	getContentSources: jest.fn(async () => [
		{ id: "srd2024", name: "SRD 2024 (Open5e)" },
		{ id: "homebrew-bob", name: "Bob's homebrew" },
	]),
	updateAppSettings: jest.fn(async () => {}),
}));

/**
 * Builds a character.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @returns The character.
 */
function mockChar(id: string, name: string): Character {
	return {
		id,
		name,
		raceId: null,
		subraceId: null,
		backgroundId: null,
		baseAbilityScores: { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 },
		portraitUri: null,
		isDraft: false,
		details: {},
		sortOrder: 0,
		classes: [],
		createdAt: 0,
		updatedAt: 0,
	};
}

/**
 * A character's empty state.
 *
 * @returns The state.
 */
function mockEmptyState(): CharacterState {
	return { inventory: [], knownSpells: [], numberOverrides: {} } as unknown as CharacterState;
}

const mockCharacterClasses: Record<string, CharacterClass[]> = {
	elara: [
		{ id: "e1", characterId: "elara", classId: "srd_wizard", subclassId: null, level: 3, order: 0 },
		{ id: "e2", characterId: "elara", classId: "srd_cleric", subclassId: null, level: 1, order: 1 },
	],
	brom: [{ id: "b1", characterId: "brom", classId: "srd_fighter", subclassId: null, level: 2, order: 0 }],
};

jest.mock("../../db/characterDb", () => ({
	getAllCharacters: jest.fn(async () => [mockChar("elara", "Elara"), mockChar("brom", "Brom")]),
	getCharacter: jest.fn(async (id: string) => mockChar(id, id)),
	getCharacterClasses: jest.fn(async (id: string) => mockCharacterClasses[id] ?? []),
	getCharacterState: jest.fn(async () => mockEmptyState()),
	saveCharacterState: jest.fn(async () => {}),
	getCharacterFeatures: jest.fn(async () => []),
	getCharacterSettings: jest.fn(async () => ({})),
	addCharacterFeature: jest.fn(async () => "f1"),
	addRollHistoryEntry: jest.fn(async () => "r1"),
}));

let mockWindow = { width: 390, height: 844, scale: 2, fontScale: 1 };
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
	__esModule: true,
	default: () => mockWindow,
}));

jest.mock("react-native-safe-area-context", () => ({
	useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const SETTINGS = {
	id: "s",
	critRule: "rollTwice",
	fastRollAutoAdvantage: true,
	contentSources: { srd: true, open5e: true, homebrew: true, legacy2014: false },
	compendiumBookmarks: [],
	compendiumRecent: [],
} as unknown as AppSettings;

/**
 * The settings in the store now.
 *
 * @returns The settings.
 */
function current(): AppSettings {
	return useSettingsStore.getState().settings!;
}

const onWrite = jest.fn();

/**
 * Renders the page and waits for the content to load.
 *
 * @returns Resolves once the Spells count shows.
 */
async function renderPage(): Promise<void> {
	render(
		<PopupProvider>
			<CompendiumPage onWrite={onWrite} />
		</PopupProvider>,
	);
	await waitFor(() => expect(screen.getByTestId("compendium-cat-spells").props.accessibilityLabel).toBe("Spells, 3"));
}

/**
 * Opens a category and an entry in it (phone layout).
 *
 * @param category - The category's key.
 * @param id - The entry's id.
 * @returns Resolves when the entry shows.
 */
async function openEntry(category: string, id: string): Promise<void> {
	fireEvent.press(screen.getByTestId(`compendium-cat-${category}`));
	fireEvent.press(await screen.findByTestId(`compendium-row-${category}-${id}`));
	await screen.findByTestId("compendium-entry");
}

beforeEach(() => {
	jest.clearAllMocks();
	mockWindow = { width: 390, height: 844, scale: 2, fontScale: 1 };
	useSettingsStore.setState({ settings: { ...SETTINGS } });
	useCharacterStore.setState({ characters: [mockChar("elara", "Elara"), mockChar("brom", "Brom")], activeCharacterId: null, activeState: null });
});

describe("layout helpers", () => {
	it("picks three columns, two, or one by width", () => {
		expect(compendiumLayout(1180)).toBe("three");
		expect(compendiumLayout(1366, 1024)).toBe("three");
		expect(compendiumLayout(1024, 1366)).toBe("two");
		expect(compendiumLayout(820)).toBe("two");
		expect(compendiumLayout(390)).toBe("one");
	});

	it("makes test-id-friendly chip names", () => {
		expect(chipSlug("CR 0–1")).toBe("cr-0-1");
		expect(chipSlug("Origin feat")).toBe("origin-feat");
	});
});

describe("browsing on a phone", () => {
	it("starts on Bookmarks with the categories and their counts", async () => {
		await renderPage();
		expect(screen.getByTestId("compendium-no-bookmarks")).toBeTruthy();
		expect(screen.getByTestId("compendium-cat-monsters").props.accessibilityLabel).toBe("Monsters, 1");
		expect(screen.getByTestId("compendium-cat-rules").props.accessibilityLabel).toMatch(/^Rules, \d+$/);
		expect(screen.getByTestId("compendium-cat-feats").props.accessibilityLabel).toBe("Feats, 1");
		expect(screen.getByTestId("compendium-cat-magicItems").props.accessibilityLabel).toBe("Magic items, 1");
		expect(screen.getByTestId("compendium-cat-equipment").props.accessibilityLabel).toBe("Equipment, 3");
	});

	it("searches and filters a category, then opens an entry and goes back", async () => {
		await renderPage();
		fireEvent.press(screen.getByTestId("compendium-cat-spells"));
		fireEvent.changeText(await screen.findByTestId("compendium-search"), "bl");
		expect(screen.getByTestId("compendium-row-spells-bless")).toBeTruthy();
		expect(screen.getByTestId("compendium-row-spells-hb-blink")).toBeTruthy();
		expect(screen.queryByTestId("compendium-row-spells-fire-bolt")).toBeNull();
		fireEvent.changeText(screen.getByTestId("compendium-search"), "");
		fireEvent.press(screen.getByTestId("compendium-chip-cantrip"));
		expect(screen.getByTestId("compendium-row-spells-fire-bolt")).toBeTruthy();
		expect(screen.queryByTestId("compendium-row-spells-bless")).toBeNull();
		fireEvent.press(screen.getByTestId("compendium-chip-all"));
		fireEvent.press(screen.getByTestId("compendium-row-spells-bless"));
		expect(await screen.findByTestId("compendium-entry-title")).toBeTruthy();
		expect(screen.getByText("Bless")).toBeTruthy();
		expect(screen.getByText("Cleric")).toBeTruthy();
		expect(screen.getByText("Paladin")).toBeTruthy();
		expect(screen.getByText("SRD 5.2")).toBeTruthy();
		fireEvent.press(screen.getByTestId("compendium-back"));
		expect(await screen.findByTestId("compendium-row-spells-bless")).toBeTruthy();
		fireEvent.press(screen.getByTestId("compendium-back-categories"));
		expect(await screen.findByTestId("compendium-home")).toBeTruthy();
	});

	it("says when a search finds nothing", async () => {
		await renderPage();
		fireEvent.press(screen.getByTestId("compendium-cat-spells"));
		fireEvent.changeText(await screen.findByTestId("compendium-search"), "zzz");
		expect(screen.getByText("No match for “zzz”.")).toBeTruthy();
	});

	it("searches every category from Bookmarks", async () => {
		await renderPage();
		fireEvent.changeText(screen.getByTestId("compendium-search"), "owl");
		expect(screen.getByTestId("compendium-row-monsters-owlbear").props.accessibilityLabel).toBe("Owlbear, CR 3 monstrosity, Monster");
	});
});

describe("bookmarks and recently viewed", () => {
	it("keeps an opened entry in Recently viewed and a bookmarked one in Bookmarks", async () => {
		await renderPage();
		await openEntry("conditions", "grappled");
		expect(contentDb.updateAppSettings).toHaveBeenCalledWith({ compendiumRecent: [{ category: "conditions", id: "grappled" }] });
		await act(async () => fireEvent.press(screen.getByTestId("compendium-bookmark")));
		expect(contentDb.updateAppSettings).toHaveBeenCalledWith({ compendiumBookmarks: [{ category: "conditions", id: "grappled" }] });
		expect(screen.getByText("★ Bookmarked")).toBeTruthy();
		fireEvent.press(screen.getByTestId("compendium-back"));
		fireEvent.press(await screen.findByTestId("compendium-back-categories"));
		expect(await screen.findByTestId("compendium-bookmarked-conditions-grappled")).toBeTruthy();
		expect(screen.getByTestId("compendium-recent-conditions-grappled")).toBeTruthy();
	});

	it("removes a bookmark when tapped again", async () => {
		useSettingsStore.setState({ settings: { ...SETTINGS, compendiumBookmarks: [{ category: "conditions", id: "grappled" }] } });
		await renderPage();
		fireEvent.press(screen.getByTestId("compendium-bookmarked-conditions-grappled"));
		await act(async () => fireEvent.press(await screen.findByTestId("compendium-bookmark")));
		expect(current().compendiumBookmarks).toEqual([]);
	});
});

describe("custom entries", () => {
	it("offers + New only where the app has a form", async () => {
		await renderPage();
		expect(screen.queryByTestId("compendium-new")).toBeNull();
		fireEvent.press(screen.getByTestId("compendium-cat-spells"));
		expect(screen.queryByTestId("compendium-new")).toBeNull();
		fireEvent.press(screen.getByTestId("compendium-back-categories"));
		fireEvent.press(screen.getByTestId("compendium-cat-conditions"));
		fireEvent.press(screen.getByTestId("compendium-new"));
		expect(onWrite).toHaveBeenCalledWith({ kind: "condition" });
	});

	it("copies an SRD entry, which can't be edited or deleted", async () => {
		await renderPage();
		await openEntry("conditions", "grappled");
		expect(screen.queryByTestId("compendium-edit")).toBeNull();
		expect(screen.queryByTestId("compendium-delete")).toBeNull();
		fireEvent.press(screen.getByTestId("compendium-copy"));
		expect(onWrite).toHaveBeenCalledWith({ kind: "condition", copyOfId: "grappled" });
	});

	it("edits the player's own, and has no Copy on a kind without a form", async () => {
		await renderPage();
		await openEntry("conditions", "homebrew_1");
		fireEvent.press(screen.getByTestId("compendium-edit"));
		expect(onWrite).toHaveBeenCalledWith({ kind: "condition", editId: "homebrew_1" });
		fireEvent.press(screen.getByTestId("compendium-back"));
		fireEvent.press(screen.getByTestId("compendium-back-categories"));
		await openEntry("spells", "hb-blink");
		expect(screen.queryByTestId("compendium-copy")).toBeNull();
	});

	it("says who has an entry before deleting it, then goes back to the list", async () => {
		mockUsers.mockResolvedValueOnce([{ id: "brom", name: "Brom" }, { id: "elara", name: "Elara" }]);
		await renderPage();
		await openEntry("conditions", "homebrew_1");
		await act(async () => void fireEvent.press(screen.getByTestId("compendium-delete")));
		expect(mockUsers).toHaveBeenCalledWith("homebrew_1");
		expect(screen.getByTestId("custom-delete-text")).toHaveTextContent(/^Brom and Elara have it\./);
		expect(mockDelete).not.toHaveBeenCalled();
		await act(async () => void fireEvent.press(within(screen.getByTestId("custom-delete")).getByRole("button", { name: "Delete" })));
		expect(mockDelete).toHaveBeenCalledWith("condition", "homebrew_1");
		expect(screen.getByTestId("compendium-list")).toBeTruthy();
	});

	it("says so when it can't check who has it, or can't delete it", async () => {
		await renderPage();
		await openEntry("conditions", "homebrew_1");
		mockUsers.mockRejectedValueOnce(new Error("locked"));
		await act(async () => void fireEvent.press(screen.getByTestId("compendium-delete")));
		expect(screen.getByTestId("compendium-notice-text")).toHaveTextContent("Couldn't check who has Hexed. Try again.");
		fireEvent.press(screen.getByRole("button", { name: "OK" }));
		mockDelete.mockRejectedValueOnce(new Error("locked"));
		await act(async () => void fireEvent.press(screen.getByTestId("compendium-delete")));
		await act(async () => void fireEvent.press(within(screen.getByTestId("custom-delete")).getByRole("button", { name: "Delete" })));
		expect(screen.getByTestId("compendium-notice-text")).toHaveTextContent("Couldn't delete Hexed. Try again.");
		fireEvent.press(screen.getByRole("button", { name: "OK" }));
		expect(screen.getByTestId("compendium-entry")).toBeTruthy();
	});

	it("opens an entry that was just written, once", async () => {
		const onOpened = jest.fn();
		render(
			<PopupProvider>
				<CompendiumPage open={{ category: "conditions", id: "homebrew_1" }} onOpened={onOpened} onWrite={onWrite} />
			</PopupProvider>,
		);
		expect(await screen.findByTestId("compendium-entry-title")).toHaveTextContent("Hexed");
		expect(onOpened).toHaveBeenCalledTimes(1);
		expect(current().compendiumRecent).toEqual([{ category: "conditions", id: "homebrew_1" }]);
		fireEvent.press(screen.getByTestId("compendium-back"));
		expect(screen.getByTestId("compendium-row-conditions-grappled")).toBeTruthy();
	});

	it("goes back to the list on a phone when the open entry's source is switched off", async () => {
		await renderPage();
		await openEntry("conditions", "homebrew_1");
		await act(async () => useSettingsStore.setState({ settings: { ...SETTINGS, contentSources: { srd: true, open5e: true, homebrew: false, legacy2014: false } } }));
		expect(screen.queryByTestId("compendium-entry")).toBeNull();
		expect(screen.getByTestId("compendium-list")).toBeTruthy();
	});
});

describe("content sources", () => {
	it("hides entries from a source that is switched off", async () => {
		useSettingsStore.setState({ settings: { ...SETTINGS, contentSources: { srd: true, open5e: true, homebrew: false, legacy2014: false } } });
		render(
			<PopupProvider>
				<CompendiumPage onWrite={onWrite} />
			</PopupProvider>,
		);
		await waitFor(() => expect(screen.getByTestId("compendium-cat-spells").props.accessibilityLabel).toBe("Spells, 2"));
	});

	it("says every source is off when nothing is left", async () => {
		useSettingsStore.setState({ settings: { ...SETTINGS, contentSources: { srd: false, open5e: true, homebrew: false, legacy2014: false } } });
		render(
			<PopupProvider>
				<CompendiumPage onWrite={onWrite} />
			</PopupProvider>,
		);
		expect(await screen.findByTestId("compendium-all-off")).toBeTruthy();
	});

	it("switches a source from the check boxes on a tablet in landscape", async () => {
		mockWindow = { width: 1180, height: 820, scale: 2, fontScale: 1 };
		await renderPage();
		expect(screen.getByTestId("compendium-entry-empty")).toBeTruthy();
		await waitFor(() => expect(screen.getByTestId("compendium-source-homebrew").props.accessibilityState).toMatchObject({ checked: true, disabled: false }));
		expect(screen.getByTestId("compendium-source-open5e").props.accessibilityState).toMatchObject({ checked: false, disabled: true });
		expect(screen.getByTestId("compendium-source-legacy2014").props.accessibilityLabel).toBe("Legacy 2014, coming soon");
		await act(async () => fireEvent.press(screen.getByTestId("compendium-source-homebrew")));
		expect(contentDb.updateAppSettings).toHaveBeenCalledWith({ contentSources: { srd: true, open5e: true, homebrew: false, legacy2014: false } });
		expect(screen.getByTestId("compendium-cat-spells").props.accessibilityLabel).toBe("Spells, 2");
	});
});

describe("Add to a character", () => {
	it("asks which class when the character has several, then adds the spell there", async () => {
		await renderPage();
		await openEntry("spells", "bless");
		fireEvent.press(screen.getByTestId("compendium-add"));
		fireEvent.press(await screen.findByTestId("compendium-pick-character-elara"));
		fireEvent.press(await screen.findByTestId("compendium-spell-target-srd_cleric"));
		expect(await screen.findByText("Added Bless to Elara's Cleric spells.")).toBeTruthy();
		expect(charDb.saveCharacterState).toHaveBeenCalledWith(
			"elara",
			expect.objectContaining({ knownSpells: [expect.objectContaining({ contentId: "bless", sourceClassId: "srd_cleric", source: "class" })] }),
		);
	});

	it("adds a spell to the species of a character with no spellcasting class", async () => {
		await renderPage();
		await openEntry("spells", "fire-bolt");
		fireEvent.press(screen.getByTestId("compendium-add"));
		fireEvent.press(await screen.findByTestId("compendium-pick-character-brom"));
		expect(await screen.findByText("Added Fire Bolt to Brom's species spells.")).toBeTruthy();
		expect(charDb.saveCharacterState).toHaveBeenCalledWith("brom", expect.objectContaining({ knownSpells: [expect.objectContaining({ contentId: "fire-bolt", source: "racial" })] }));
	});

	it("adds an item to the inventory, loose", async () => {
		await renderPage();
		await openEntry("magicItems", "bag-of-holding");
		fireEvent.press(screen.getByTestId("compendium-add"));
		fireEvent.press(await screen.findByTestId("compendium-pick-character-brom"));
		expect(await screen.findByText("Added Bag of Holding to Brom's inventory.")).toBeTruthy();
		expect(charDb.saveCharacterState).toHaveBeenCalledWith("brom", expect.objectContaining({ inventory: [expect.objectContaining({ itemContentId: "bag-of-holding", quantity: 1 })] }));
	});

	it("adds a feat with its text, and won't add it twice", async () => {
		await renderPage();
		await openEntry("feats", "alert");
		fireEvent.press(screen.getByTestId("compendium-add"));
		fireEvent.press(await screen.findByTestId("compendium-pick-character-elara"));
		expect(await screen.findByText("Added Alert to Elara's feats.")).toBeTruthy();
		expect(charDb.addCharacterFeature).toHaveBeenCalledWith(
			expect.objectContaining({ characterId: "elara", grantSource: "feat", sourceContentId: "alert", grantedAtLevel: 4, description: "Always on the lookout.\n\nInitiative Proficiency." }),
		);
		jest.mocked(charDb.getCharacterFeatures).mockResolvedValueOnce([{ sourceContentId: "alert" } as never]);
		fireEvent.press(screen.getByTestId("compendium-notice-action-0"));
		fireEvent.press(screen.getByTestId("compendium-add"));
		fireEvent.press(await screen.findByTestId("compendium-pick-character-elara"));
		expect(await screen.findByText("Elara already has Alert.")).toBeTruthy();
	});

	it("offers no Add button for monsters, conditions or rules", async () => {
		await renderPage();
		await openEntry("conditions", "grappled");
		expect(screen.queryByTestId("compendium-add")).toBeNull();
	});

	it("offers no Add button for mounts and vehicles", async () => {
		await renderPage();
		await openEntry("equipment", "hb-warhorse");
		expect(screen.queryByTestId("compendium-add")).toBeNull();
	});
});

describe("equipment", () => {
	it("shows a shield as a +2 bonus, not heavy armor", async () => {
		await renderPage();
		await openEntry("equipment", "shield");
		expect(screen.getByText("+2")).toBeTruthy();
		expect(screen.getAllByText("Shield").length).toBeGreaterThan(1);
		expect(screen.queryByText("Heavy")).toBeNull();
	});

	it("drops the filter chip when a source switch takes its group away", async () => {
		await renderPage();
		fireEvent.press(screen.getByTestId("compendium-cat-equipment"));
		fireEvent.press(await screen.findByTestId("compendium-chip-mount"));
		expect(screen.queryByTestId("compendium-row-equipment-shield")).toBeNull();
		act(() => useSettingsStore.setState({ settings: { ...SETTINGS, contentSources: { srd: true, open5e: true, homebrew: false, legacy2014: false } } }));
		expect(await screen.findByTestId("compendium-row-equipment-shield")).toBeTruthy();
		expect(screen.queryByTestId("compendium-chip-mount")).toBeNull();
	});
});

describe("classes", () => {
	it("shows the class's real spellcasting ability, not the import's guess", async () => {
		await renderPage();
		await openEntry("classes", "srd_cleric");
		expect(screen.getByText("Full caster (WIS)")).toBeTruthy();
	});

	it("lists each feature at every level it is granted", async () => {
		await renderPage();
		await openEntry("classes", "srd_fighter");
		expect(await screen.findByTestId("compendium-feature-asi-1")).toHaveTextContent("Level 4 · Ability Score Improvement");
		expect(screen.getByTestId("compendium-feature-asi-2")).toHaveTextContent("Level 8 · Ability Score Improvement");
		expect(screen.getByTestId("compendium-feature-second-wind-0")).toHaveTextContent("Level 1 · Second Wind");
	});
});

describe("monsters", () => {
	it("reads like a stat block", async () => {
		await renderPage();
		await openEntry("monsters", "owlbear");
		expect(screen.getByText("Large Monstrosity, Unaligned")).toBeTruthy();
		expect(screen.getByTestId("compendium-monster-abilities")).toBeTruthy();
		expect(screen.getByLabelText("STR 20, modifier +5")).toBeTruthy();
		expect(screen.getByText("Darkvision 60 ft, Passive Perception 15")).toBeTruthy();
		expect(await screen.findByTestId("compendium-attack-owlbear_rend")).toBeTruthy();
		expect(screen.queryByTestId("compendium-attack-owlbear_multiattack")).toBeNull();
	});

	it("rolls an attack for the chosen character and saves it to their Roll history", async () => {
		await renderPage();
		await openEntry("monsters", "owlbear");
		fireEvent.press(await screen.findByTestId("compendium-attack-owlbear_rend"));
		fireEvent.press(await screen.findByTestId("compendium-pick-character-brom"));
		await waitFor(() =>
			expect(charDb.addRollHistoryEntry).toHaveBeenCalledWith(expect.objectContaining({ characterId: "brom", rollType: "attack", label: "Owlbear: Rend attack roll" })),
		);
		fireEvent.press(await screen.findByTestId("compendium-roll-result-close"));
		expect(await screen.findByTestId("compendium-rolls-for")).toBeTruthy();
		// The next roll goes to the same character without asking.
		fireEvent.press(screen.getByTestId("compendium-roll-attack"));
		await waitFor(() => expect(charDb.addRollHistoryEntry).toHaveBeenCalledTimes(2));
		expect(screen.queryByTestId("compendium-pick-character")).toBeNull();
	});

	it("says so when the roll can't be saved", async () => {
		jest.mocked(charDb.addRollHistoryEntry).mockRejectedValueOnce(new Error("disk full"));
		await renderPage();
		await openEntry("monsters", "owlbear");
		fireEvent.press(await screen.findByTestId("compendium-attack-owlbear_rend"));
		fireEvent.press(await screen.findByTestId("compendium-pick-character-brom"));
		fireEvent.press(await screen.findByTestId("compendium-roll-result-close"));
		expect(await screen.findByTestId("compendium-roll-save-error")).toHaveTextContent("Couldn't save that roll to Brom's Roll history.");
	});
});
