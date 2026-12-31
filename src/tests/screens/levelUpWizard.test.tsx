/**
 * Component tests for Level up: the four steps (class and hit points, what's
 * new, choices, summary), choices left for later, the roll that can't be rerolled, the multiclass
 * check, and the plan handed to applyLevelUp. Content and the write are
 * mocked; the rules are real.
 */

import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { LevelUpWizardScreen, hitDiceText } from "../../screens/wizard/LevelUpWizardScreen";
import { useCharacterStore } from "../../store/characterStore";
import type { BuilderContent } from "../../data/builder";
import type { Character, CharacterClass, CharacterState } from "../../types/character";
import type { ContentClass, ContentFeature } from "../../types/content";
import { EQUIPMENT_ITEMS } from "../helpers/equipmentItems";
import { CHOICE_CONTENT } from "../helpers/choiceFixtures";

/**
 * A content feature row.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @param extra - Other fields.
 * @returns The row.
 */
function feature(id: string, name: string, extra: Partial<ContentFeature> = {}): ContentFeature {
	return { id, sourceId: "srd2024", name, featureType: "CLASS", prerequisite: null, mechanicalEffects: null, description: null, extraData: null, ...extra };
}

const mockContent = {
	classes: [
		{ id: "pal", name: "Paladin", hitDie: 10, casterType: "NONE", progression: JSON.stringify([{ level: 4, featureId: "pal_asi" }, { level: 5, featureId: "pal_extra" }]) } as ContentClass,
		{ id: "monk", name: "Monk", hitDie: 8, casterType: "NONE", progression: "[]" } as ContentClass,
		{ id: "rogue", name: "Rogue", hitDie: 8, casterType: "NONE", progression: "[]" } as ContentClass,
	],
	subclasses: [],
	races: [],
	backgrounds: [],
	feats: [feature("grappler", "Grappler", { featureType: "FEAT" })],
	features: {
		pal_asi: feature("pal_asi", "Ability Score Improvement", { description: "Raise your scores." }),
		pal_extra: feature("pal_extra", "Extra Attack", { description: "Attack twice." }),
	},
	spells: [],
	items: [],
	totals: { classes: 3, races: 0, backgrounds: 0 },
} as unknown as BuilderContent;

const mockApply = jest.fn(async (..._args: unknown[]) => ({}));
const mockLoad = jest.fn(async (_owned: string[]) => mockContent);
jest.mock("../../data/builder", () => ({ ...jest.requireActual("../../data/builder"), loadBuilderContent: (owned: string[]) => mockLoad(owned) }));
jest.mock("../../data/levelUp", () => ({ applyLevelUp: (...args: unknown[]) => mockApply(...args) }));
jest.mock("../../engine/dice", () => ({ ...jest.requireActual("../../engine/dice"), rollDie: jest.fn(() => 7) }));

const navigation = { goBack: jest.fn(), navigate: jest.fn() };
const PALADIN_3: CharacterClass = { id: "k1", characterId: "c1", classId: "pal", subclassId: "devotion", level: 3, order: 0 };

/**
 * Sets up the open character and renders Level up.
 *
 * @param classes - The character's classes.
 * @param extra - Other store fields to set.
 * @returns The render result.
 */
function renderLevelUp(classes: CharacterClass[] = [PALADIN_3], extra: Record<string, unknown> = {}) {
	const effectiveScores = { STR: 16, DEX: 10, CON: 14, INT: 8, WIS: 12, CHA: 14 };
	useCharacterStore.setState({
		activeCharacterId: "c1",
		// No features, so the base scores are the ones on the sheet.
		activeCharacter: { id: "c1", name: "Drake", baseAbilityScores: extra.effectiveScores ?? effectiveScores } as Character,
		activeClasses: classes,
		effectiveScores,
		characterLevel: classes.reduce((s, c) => s + c.level, 0),
		computedMaxHp: 28,
		activeState: { currentHp: 28, spellSlots: {}, numberOverrides: {}, knownSpells: [] } as unknown as CharacterState,
		activeFeatures: [],
		activeHpRolls: [],
		activeSettings: {},
		loadCharacter: jest.fn(async () => {}),
		...extra,
	});
	// No popup host around it: the screen brings its own, since on iOS it covers the app's.
	return render(<LevelUpWizardScreen navigation={navigation as never} route={{ key: "l", name: "LevelUpWizard", params: { characterId: "c1" } } as never} />);
}

beforeEach(() => jest.clearAllMocks());

it("levels a class through all four steps and hands over the plan", async () => {
	renderLevelUp();
	expect(await screen.findByText("Paladin 3 → 4")).toBeTruthy();
	expect(mockLoad).toHaveBeenCalledWith(["pal", "devotion"]);
	expect(screen.getByTestId("level-up-title").props.children).toBe("Level up to 4");
	expect(screen.getByText("+6 from d10, +2 Constitution = +8")).toBeTruthy();
	expect(screen.getByTestId("level-up-hp-preview")).toHaveTextContent("Max HP 28 → 36. Current HP goes up by the same amount.");
	fireEvent.press(screen.getByTestId("level-up-next"));

	expect(screen.getByTestId("level-up-title").props.children).toBe("New at level 4");
	expect(screen.getByText("Ability Score Improvement")).toBeTruthy();
	fireEvent.press(screen.getByTestId("level-up-next"));

	expect(screen.getByText("STEP 3 OF 4 · CHOOSE")).toBeTruthy();
	expect(screen.getByTestId("level-up-later")).toHaveTextContent(/can be chosen later/);
	fireEvent.press(screen.getByTestId("choice-pal-asi-4-STR"));
	fireEvent.press(screen.getByTestId("choice-pal-asi-4-STR"));
	expect(screen.getByTestId("level-up-next")).toBeEnabled();
	fireEvent.press(screen.getByTestId("level-up-next"));

	expect(screen.getByTestId("level-up-title").props.children).toBe("Drake is level 4");
	expect(screen.getByText("3d10 → 4d10")).toBeTruthy();
	expect(screen.getByText("+2 (unchanged)")).toBeTruthy();
	await act(async () => {
		fireEvent.press(screen.getByTestId("level-up-confirm"));
	});
	await waitFor(() => expect(mockApply).toHaveBeenCalled());
	const [id, plan] = mockApply.mock.calls[0] as unknown as [string, { classId: string; hp: unknown; conBefore: number; conAfter: number; choices: { slot: { kind: string }; value: unknown }[] }];
	expect(id).toBe("c1");
	expect(plan.classId).toBe("pal");
	expect(plan.hp).toEqual({ method: "average", rollValue: 6, die: 10 });
	expect(plan.conBefore).toBe(2);
	expect(plan.conAfter).toBe(2);
	expect(plan.choices).toEqual([{ slot: expect.objectContaining({ kind: "asi" }), value: { scores: { STR: 2 } } }]);
	expect(navigation.goBack).toHaveBeenCalled();
});

it("rolls the hit die once and keeps the roll", async () => {
	renderLevelUp();
	await screen.findByText("Paladin 3 → 4");
	fireEvent.press(screen.getByTestId("level-up-hp-roll"));
	expect(screen.getByText("Rolled 7")).toBeTruthy();
	expect(screen.getByText("7 +2 = +9, rerolls not allowed")).toBeTruthy();
	fireEvent.press(screen.getByTestId("level-up-hp-fixed"));
	fireEvent.press(screen.getByTestId("level-up-hp-roll"));
	const { rollDie } = jest.requireMock("../../engine/dice") as { rollDie: jest.Mock };
	expect(rollDie).toHaveBeenCalledTimes(1);
});

it("keeps each class's roll when switching classes and back", async () => {
	const { rollDie } = jest.requireMock("../../engine/dice") as { rollDie: jest.Mock };
	rollDie.mockReturnValueOnce(2).mockReturnValueOnce(5);
	renderLevelUp([PALADIN_3, { id: "k2", characterId: "c1", classId: "rogue", subclassId: null, level: 1, order: 1 }]);
	await screen.findByText("Paladin 3 → 4");
	fireEvent.press(screen.getByTestId("level-up-hp-roll"));
	expect(screen.getByText("Rolled 2")).toBeTruthy();
	fireEvent.press(screen.getByTestId("level-up-class-rogue"));
	fireEvent.press(screen.getByTestId("level-up-hp-roll"));
	expect(screen.getByText("Rolled 5")).toBeTruthy();
	fireEvent.press(screen.getByTestId("level-up-class-pal"));
	fireEvent.press(screen.getByTestId("level-up-hp-roll"));
	expect(screen.getByText("Rolled 2")).toBeTruthy();
	expect(rollDie).toHaveBeenCalledTimes(2);
});

it("says current HP stays at 0 for a character at 0 HP", async () => {
	renderLevelUp([PALADIN_3], { activeState: { currentHp: 0, spellSlots: {}, numberOverrides: {}, knownSpells: [] } });
	expect(await screen.findByTestId("level-up-hp-preview")).toHaveTextContent(/Current HP stays at 0/);
});

it("leaves out a feat the character already has", async () => {
	renderLevelUp([PALADIN_3], { activeFeatures: [{ id: "f1", name: "Grappler", description: null, grantSource: "feat", sourceContentId: "grappler", chosenOptions: {} }] });
	await screen.findByText("Paladin 3 → 4");
	fireEvent.press(screen.getByTestId("level-up-next"));
	fireEvent.press(screen.getByTestId("level-up-next"));
	fireEvent.press(screen.getByText("Take a feat"));
	expect(screen.queryByTestId("choice-pal-asi-4-feats-grappler")).toBeNull();
});

it("skips the choices step at a level without any", async () => {
	renderLevelUp([{ ...PALADIN_3, level: 4 }]);
	await screen.findByText("Paladin 4 → 5");
	fireEvent.press(screen.getByTestId("level-up-next"));
	expect(screen.getByText("Extra Attack")).toBeTruthy();
	expect(screen.getByText("STEP 2 OF 3 · FEATURES")).toBeTruthy();
	fireEvent.press(screen.getByTestId("level-up-next"));
	expect(screen.getByTestId("level-up-summary")).toBeTruthy();
});

it("blocks a multiclass without 13 in the primary abilities", async () => {
	renderLevelUp();
	await screen.findByText("Paladin 3 → 4");
	fireEvent.press(screen.getByText("Another class"));
	fireEvent.press(screen.getByTestId("level-up-other-monk"));
	expect(screen.getByTestId("level-up-multiclass-block")).toHaveTextContent("Can't multiclass: Monk needs Dexterity 13 and Wisdom 13.");
	expect(screen.getByTestId("level-up-next")).toBeDisabled();
	fireEvent.press(screen.getByTestId("level-up-other-monk"));
	fireEvent.press(screen.getByTestId("level-up-other-rogue"));
	expect(screen.getByTestId("level-up-multiclass-block")).toHaveTextContent(/Rogue needs Dexterity 13\./);
	// The sheet's own scores can have an item in them (Gloves that make Dexterity 19), which doesn't count here.
	act(() => useCharacterStore.setState((s) => ({ effectiveScores: { ...s.effectiveScores!, DEX: 19 } })));
	expect(screen.getByTestId("level-up-multiclass-block")).toHaveTextContent(/Rogue needs Dexterity 13\./);
});

it("says so at level 20", async () => {
	renderLevelUp([{ ...PALADIN_3, level: 20 }]);
	expect(await screen.findByTestId("level-up-max")).toBeTruthy();
	expect(screen.getByTestId("level-up-next")).toBeDisabled();
});

it("adds hit dice by size", () => {
	expect(
		hitDiceText(
			[
				{ classId: "pal", level: 5 },
				{ classId: "monk", level: 2 },
				{ classId: "rogue", level: 1 },
			],
			mockContent,
		),
	).toBe("5d10 + 3d8");
});

it("shows an error in its own popup host when saving fails, and can try again", async () => {
	mockApply.mockRejectedValueOnce(new Error("disk full"));
	renderLevelUp([{ ...PALADIN_3, level: 4 }]);
	await screen.findByText("Paladin 4 → 5");
	fireEvent.press(screen.getByTestId("level-up-next"));
	fireEvent.press(screen.getByTestId("level-up-next"));
	await act(async () => {
		fireEvent.press(screen.getByTestId("level-up-confirm"));
	});
	expect(await screen.findByTestId("level-up-error")).toBeTruthy();
	fireEvent.press(screen.getByTestId("level-up-error-action-0"));
	await waitFor(() => expect(screen.queryByTestId("level-up-error")).toBeNull());
	expect(screen.getByTestId("level-up-confirm")).toBeEnabled();
	expect(navigation.goBack).not.toHaveBeenCalled();
});

it("keeps its steps when saving reloads the character at the new level", async () => {
	// Level 4 has a choice and level 5 doesn't, so level 5's steps are one shorter.
	mockApply.mockImplementationOnce(async () => {
		useCharacterStore.setState({ activeClasses: [{ ...PALADIN_3, level: 4 }], characterLevel: 4, computedMaxHp: 36 });
		return {};
	});
	renderLevelUp();
	await screen.findByText("Paladin 3 → 4");
	fireEvent.press(screen.getByTestId("level-up-next"));
	fireEvent.press(screen.getByTestId("level-up-next"));
	fireEvent.press(screen.getByTestId("choice-pal-asi-4-STR"));
	fireEvent.press(screen.getByTestId("choice-pal-asi-4-STR"));
	fireEvent.press(screen.getByTestId("level-up-next"));
	await act(async () => {
		fireEvent.press(screen.getByTestId("level-up-confirm"));
	});
	expect(navigation.goBack).toHaveBeenCalled();
	expect(screen.getByText("STEP 4 OF 4 · CONFIRM")).toBeTruthy();
	expect(screen.getByTestId("level-up-title").props.children).toBe("Drake is level 4");
});

it("opens for a character with a feat added from the Compendium (no saved options)", async () => {
	renderLevelUp([PALADIN_3], { activeFeatures: [{ id: "f1", name: "Grappler", description: null, grantSource: "feat", sourceContentId: "grappler", chosenOptions: null }] });
	expect(await screen.findByText("Paladin 3 → 4")).toBeTruthy();
});

it("says a maximum set by hand doesn't change", async () => {
	renderLevelUp([{ ...PALADIN_3, level: 4 }], { activeState: { currentHp: 25, maxHpOverride: 25, spellSlots: {}, numberOverrides: {}, knownSpells: [] } });
	expect(await screen.findByTestId("level-up-hp-preview")).toHaveTextContent(/Max HP 25 → 25\. The maximum is set by hand/);
	fireEvent.press(screen.getByTestId("level-up-next"));
	fireEvent.press(screen.getByTestId("level-up-next"));
	expect(screen.getByText("25 (set by hand)")).toBeTruthy();
});

it("says hit dice and the proficiency bonus set by hand don't change", async () => {
	renderLevelUp([{ ...PALADIN_3, level: 4 }], { activeState: { currentHp: 28, spellSlots: {}, numberOverrides: { proficiencyBonus: 5, "hitDice:d10": 7 }, knownSpells: [] } });
	await screen.findByText("Paladin 4 → 5");
	fireEvent.press(screen.getByTestId("level-up-next"));
	fireEvent.press(screen.getByTestId("level-up-next"));
	expect(screen.getByText("7d10 (set by hand)")).toBeTruthy();
	expect(screen.getByText("+5 (set by hand)")).toBeTruthy();
});

it("offers to try again when its content can't load", async () => {
	mockLoad.mockRejectedValueOnce(new Error("locked"));
	renderLevelUp();
	expect(await screen.findByTestId("level-up-load-error")).toBeTruthy();
	fireEvent.press(screen.getByTestId("level-up-load-retry"));
	expect(await screen.findByText("Paladin 3 → 4")).toBeTruthy();
});

/**
 * Content with two Wizard levels of prepared spells (4, then 5) and lists for three classes.
 *
 * @returns The content.
 */
function wizardContent(): BuilderContent {
	const wizard = { id: "wiz", name: "Wizard", hitDie: 6, casterType: "FULL", progression: "[]" } as ContentClass;
	return {
		...mockContent,
		classes: [wizard, { ...wizard, id: "bard", name: "Bard" }, { ...wizard, id: "druid", name: "Druid" }],
		features: {
			"wiz_prepared-spells": feature("wiz_prepared-spells", "Prepared Spells", {
				extraData: JSON.stringify({ classTableData: [{ level: 1, column_value: "4" }, { level: 2, column_value: "5" }] }),
			}),
		},
		spells: [
			{ id: "shield", name: "Shield", level: 1, classes: '["wiz"]' },
			{ id: "bane", name: "Bane", level: 1, classes: '["bard"]' },
			{ id: "bless", name: "Bless", level: 1, classes: "[]" },
			{ id: "wish", name: "Wish", level: 9, classes: '["druid"]' },
		],
	} as unknown as BuilderContent;
}

it("starts on the spell list remembered for the class, and hands over the one switched to", async () => {
	mockLoad.mockResolvedValueOnce(wizardContent());
	renderLevelUp([{ id: "k1", characterId: "c1", classId: "wiz", subclassId: null, level: 1, order: 0 }], { activeSettings: { spellLists: { wiz: "bard" } } });
	await screen.findByText("Wizard 1 → 2");
	fireEvent.press(screen.getByTestId("level-up-next"));
	fireEvent.press(screen.getByTestId("level-up-next"));
	expect(screen.getByText("Spell list: Bard")).toBeTruthy();
	expect(screen.getByText("Bane")).toBeTruthy();
	expect(screen.queryByText("Bless")).toBeNull();

	// The Druid list has nothing this level can cast, which doesn't let the spell be skipped.
	fireEvent.press(screen.getByTestId("choice-wiz-spells-2-spell-list"));
	fireEvent.press(screen.getByTestId("choice-wiz-spells-2-spell-list-druid"));
	expect(screen.getByText("This list has nothing to pick here. Try another spell list.")).toBeTruthy();
	expect(screen.getByTestId("level-up-later")).toHaveTextContent(/can be chosen later/);

	fireEvent.press(screen.getByTestId("choice-wiz-spells-2-spell-list"));
	fireEvent.press(screen.getByTestId("choice-wiz-spells-2-spell-list-all"));
	fireEvent.press(screen.getByText("Bless"));
	fireEvent.press(screen.getByTestId("level-up-next"));
	await act(async () => {
		fireEvent.press(screen.getByTestId("level-up-confirm"));
	});
	expect(mockApply.mock.calls[0][1]).toMatchObject({ classId: "wiz", spellLists: { wiz: "all" }, choices: [{ value: { ids: ["bless"] } }] });
});

it("lets a caster who knows their whole list level up without learning another class's spell", async () => {
	mockLoad.mockResolvedValueOnce(wizardContent());
	renderLevelUp([{ id: "k1", characterId: "c1", classId: "wiz", subclassId: null, level: 1, order: 0 }], {
		activeState: { currentHp: 28, spellSlots: {}, numberOverrides: {}, knownSpells: [{ contentId: "shield", isPrepared: true, source: "class", sourceClassId: "wiz", usesSlot: true }] } as unknown as CharacterState,
	});
	await screen.findByText("Wizard 1 → 2");
	fireEvent.press(screen.getByTestId("level-up-next"));
	fireEvent.press(screen.getByTestId("level-up-next"));
	expect(screen.getByText("Spell list: Wizard")).toBeTruthy();
	expect(screen.getByTestId("level-up-next")).toBeEnabled();
	// Another list stays optional.
	fireEvent.press(screen.getByTestId("choice-wiz-spells-2-spell-list"));
	fireEvent.press(screen.getByTestId("choice-wiz-spells-2-spell-list-bard"));
	expect(screen.getByText("Bane")).toBeTruthy();
	expect(screen.getByTestId("level-up-next")).toBeEnabled();
	// Switched to a list with spells left, the choice can be made later too.
	fireEvent.press(screen.getByTestId("level-up-next"));
	await act(async () => {
		fireEvent.press(screen.getByTestId("level-up-confirm"));
	});
	expect(mockApply.mock.calls[0][1]).toMatchObject({ spellLists: { wiz: "bard" }, choices: [], open: [{ key: "wiz:spells:2" }] });
});

/**
 * One of the character's classes from the shared fixtures.
 *
 * @param classId - The class.
 * @param level - Its level.
 * @param subclassId - Its subclass, or null.
 * @returns The row.
 */
function fixtureClass(classId: string, level: number, subclassId: string | null = null): CharacterClass {
	return { id: "k1", characterId: "c1", classId, subclassId, level, order: 0 };
}

/**
 * A spell in the Wizard's spellbook.
 *
 * @param contentId - The spell.
 * @param isPrepared - Whether it's prepared.
 * @returns The entry.
 */
function inBook(contentId: string, isPrepared: boolean) {
	return { contentId, isPrepared, source: "class", sourceClassId: "wiz", usesSlot: true };
}

/** Goes from the class step to the choices. */
function toChoices() {
	fireEvent.press(screen.getByTestId("level-up-next"));
	fireEvent.press(screen.getByTestId("level-up-next"));
}

it("lets a Wizard add two spells to the spellbook and prepare one from all of it", async () => {
	mockLoad.mockResolvedValueOnce(CHOICE_CONTENT);
	renderLevelUp([fixtureClass("wiz", 1)], { activeState: { currentHp: 8, spellSlots: {}, numberOverrides: {}, knownSpells: [inBook("Shield", true), inBook("Alarm", false)] } });
	await screen.findByText("Wizard 1 → 2");
	fireEvent.press(screen.getByTestId("level-up-next"));
	expect(screen.getByText("2 new spells · pick in the next step")).toBeTruthy();
	fireEvent.press(screen.getByTestId("level-up-next"));
	// Already in the book: not offered again, and only the unprepared one can be prepared.
	expect(screen.queryByTestId("choice-wiz-spellbook-2-list-Alarm")).toBeNull();
	expect(screen.getByTestId("choice-wiz-prepared-2-list-Alarm")).toBeTruthy();
	expect(screen.queryByTestId("choice-wiz-prepared-2-list-Shield")).toBeNull();
	fireEvent.press(screen.getByTestId("choice-wiz-spellbook-2-list-Sleep"));
	fireEvent.press(screen.getByTestId("choice-wiz-spellbook-2-list-Mage Armor"));
	fireEvent.press(screen.getByTestId("choice-wiz-prepared-2-list-Sleep"));
	expect(screen.getByTestId("level-up-next")).toBeEnabled();
	// Swapping the prepared spell out of the book takes its prepared pick along.
	fireEvent.press(screen.getByTestId("choice-wiz-spellbook-2-list-Sleep"));
	fireEvent.press(screen.getByTestId("choice-wiz-spellbook-2-list-Detect Magic"));
	expect(screen.getByTestId("level-up-later")).toHaveTextContent(/can be chosen later/);
	fireEvent.press(screen.getByTestId("choice-wiz-prepared-2-list-Alarm"));
	fireEvent.press(screen.getByTestId("level-up-next"));
	await act(async () => {
		fireEvent.press(screen.getByTestId("level-up-confirm"));
	});
	expect(mockApply.mock.calls[0][1]).toMatchObject({
		choices: [
			{ slot: { kind: "spellbook" }, value: { ids: ["Mage Armor", "Detect Magic"] } },
			{ slot: { kind: "prepared" }, value: { ids: ["Alarm"] } },
		],
	});
});

it("prepares no more spells than the limit at the new level, and leaves the rest open", async () => {
	mockLoad.mockResolvedValueOnce(CHOICE_CONTENT);
	// 5 at level 2, and 5 were prepared on the Spells pane already.
	const used = ["Shield", "Mage Armor", "Magic Missile", "Burning Hands", "Detect Magic"].map((id) => inBook(id, true));
	renderLevelUp([fixtureClass("wiz", 1)], { activeState: { currentHp: 8, spellSlots: {}, numberOverrides: {}, knownSpells: [...used, inBook("Alarm", false)] } });
	await screen.findByText("Wizard 1 → 2");
	toChoices();
	expect(screen.getByTestId("choice-wiz-prepared-2-room")).toHaveTextContent(/No more spells can be prepared now/);
	fireEvent.press(screen.getByTestId("choice-wiz-prepared-2-list-Alarm"));
	fireEvent.press(screen.getByTestId("choice-wiz-spellbook-2-list-Sleep"));
	fireEvent.press(screen.getByTestId("level-up-next"));
	await act(async () => {
		fireEvent.press(screen.getByTestId("level-up-confirm"));
	});
	const plan = mockApply.mock.calls[0][1] as { choices: { slot: { kind: string } }[]; open: { kind: string }[] };
	expect(plan.choices.map((c) => c.slot.kind)).toEqual(["spellbook"]);
	// Sleep was the last spell the book could get, so only the prepared one is open.
	expect(plan.open.map((s) => s.kind)).toEqual(["prepared"]);
});

it("can prepare a book spell whose source is switched off, without offering it as new", async () => {
	// Sleep is in the book, Mage Armor stands for a spell another class knows; both sources are off.
	mockLoad.mockResolvedValueOnce({ ...CHOICE_CONTENT, ownedOnlySpells: ["Sleep", "Mage Armor"] });
	renderLevelUp([fixtureClass("wiz", 1)], { activeState: { currentHp: 8, spellSlots: {}, numberOverrides: {}, knownSpells: [inBook("Shield", true), inBook("Sleep", false)] } });
	await screen.findByText("Wizard 1 → 2");
	expect(mockLoad.mock.calls[0][0]).toContain("Sleep");
	expect(mockLoad.mock.calls[0][0]).not.toContain("Shield");
	toChoices();
	expect(screen.getByTestId("choice-wiz-prepared-2-list-Sleep")).toBeTruthy();
	expect(screen.queryByTestId("choice-wiz-spellbook-2-list-Mage Armor")).toBeNull();
	expect(screen.getByTestId("choice-wiz-spellbook-2-list-Alarm")).toBeTruthy();
});

it("doesn't let ordinary spellbook picks use up the Evoker's free spells", async () => {
	mockLoad.mockResolvedValueOnce(CHOICE_CONTENT);
	// Every evocation but Fireball is known, so it's the only free spell left at Wizard 5.
	const book = ["Burning Hands", "Magic Missile", "Shatter"].map((id) => inBook(id, true));
	renderLevelUp([fixtureClass("wiz", 4, "evoker")], { activeState: { currentHp: 20, spellSlots: {}, numberOverrides: {}, knownSpells: book } });
	await screen.findByText("Wizard 4 → 5");
	toChoices();
	fireEvent.press(screen.getByTestId("choice-wiz-spellbook-5-list-Fireball"));
	fireEvent.press(screen.getByTestId("choice-wiz-spellbook-5-list-Alarm"));
	fireEvent.press(screen.getByTestId("choice-wiz-prepared-5-list-Fireball"));
	fireEvent.press(screen.getByTestId("choice-wiz-prepared-5-list-Alarm"));
	// The free spell is still owed, and the empty list says how to pick it.
	expect(screen.getByTestId("choice-wiz-spellbook-5-savant-empty")).toHaveTextContent(/take it out there to pick it here/);
	expect(screen.getByTestId("level-up-later")).toHaveTextContent(/can be chosen later/);
	fireEvent.press(screen.getByTestId("choice-wiz-spellbook-5-list-Fireball"));
	fireEvent.press(screen.getByTestId("choice-wiz-spellbook-5-list-Shield"));
	fireEvent.press(screen.getByTestId("choice-wiz-spellbook-5-savant-list-Fireball"));
	// Prepared Fireball dropped with the book pick and counts again now that it's back.
	expect(screen.getByTestId("level-up-next")).toBeEnabled();
});

it("shows a subclass's own choices once it's picked, without skills the character has", async () => {
	mockLoad.mockResolvedValueOnce(CHOICE_CONTENT);
	const stealth = { id: "stealth", kind: "skill", baseKey: "stealth", name: null, ability: "DEX", proficiency: "full", description: null };
	renderLevelUp([fixtureClass("bard", 2)], { activeState: { currentHp: 8, spellSlots: {}, numberOverrides: {}, knownSpells: [], skillEntries: [stealth] } });
	await screen.findByText("Bard 2 → 3");
	toChoices();
	expect(screen.queryByText("Bonus Proficiencies")).toBeNull();
	fireEvent.press(screen.getByTestId("choice-bard-subclass-3-list-lore"));
	expect(screen.getByText("Bonus Proficiencies")).toBeTruthy();
	expect(screen.getByTestId("choice-bard-skills-3-lore-skills-list-Arcana")).toBeTruthy();
	expect(screen.queryByTestId("choice-bard-skills-3-lore-skills-list-Stealth")).toBeNull();
});

it("offers a Champion another Fighting Style at Fighter 7", async () => {
	mockLoad.mockResolvedValueOnce(CHOICE_CONTENT);
	renderLevelUp([fixtureClass("fig", 6, "champion")], { activeFeatures: [{ id: "f1", name: "Defense", description: null, grantSource: "feat", sourceContentId: "defense", chosenOptions: {} }] });
	await screen.findByText("Fighter 6 → 7");
	toChoices();
	expect(screen.getByTestId("level-up-title").props.children).toBe("Additional Fighting Style");
	expect(screen.queryByText("Defense")).toBeNull();
	fireEvent.press(screen.getByText("Archery"));
	expect(screen.getByTestId("level-up-next")).toBeEnabled();
});

it("greys out a feat the character doesn't qualify for", async () => {
	mockLoad.mockResolvedValueOnce(CHOICE_CONTENT);
	renderLevelUp([fixtureClass("fig", 3)], { effectiveScores: { STR: 10, DEX: 10, CON: 14, INT: 8, WIS: 12, CHA: 14 } });
	await screen.findByText("Fighter 3 → 4");
	toChoices();
	fireEvent.press(screen.getByText("Take a feat"));
	expect(screen.getByTestId("choice-fig-asi-4-feats-grappler")).toBeDisabled();
	expect(screen.getByText("Needs Strength or Dexterity 13")).toBeTruthy();
});

it("offers a skill when Rogue is added to another class", async () => {
	mockLoad.mockResolvedValueOnce(CHOICE_CONTENT);
	renderLevelUp([fixtureClass("fig", 1)], { effectiveScores: { STR: 16, DEX: 14, CON: 14, INT: 8, WIS: 12, CHA: 14 } });
	await screen.findByText("Fighter 1 → 2");
	fireEvent.press(screen.getByText("Another class"));
	fireEvent.press(screen.getByTestId("level-up-other-rogue"));
	toChoices();
	expect(screen.getByTestId("level-up-title").props.children).toBe("Multiclass skill");
	expect(screen.getByTestId("level-up-later")).toHaveTextContent(/can be chosen later/);
	fireEvent.press(screen.getByTestId("choice-rogue-multiclassSkill-1-list-Stealth"));
	expect(screen.getByTestId("level-up-next")).toBeEnabled();
});

it("offers a skill and an instrument when Bard is added, without one the character has", async () => {
	mockLoad.mockResolvedValueOnce({ ...CHOICE_CONTENT, items: EQUIPMENT_ITEMS });
	const flute = { id: "musical-instrument-flute", kind: "tool", baseKey: "musical-instrument-flute", name: null, ability: "CHA", proficiency: "full", description: null };
	renderLevelUp([fixtureClass("fig", 1)], { activeState: { currentHp: 8, spellSlots: {}, numberOverrides: {}, knownSpells: [], skillEntries: [flute] } });
	await screen.findByText("Fighter 1 → 2");
	fireEvent.press(screen.getByText("Another class"));
	fireEvent.press(screen.getByTestId("level-up-other-bard"));
	toChoices();
	expect(screen.getByText("Multiclass skill")).toBeTruthy();
	expect(screen.getByText("Musical Instrument: 0/1 picked")).toBeTruthy();
	expect(screen.queryByText("Flute")).toBeNull();
	fireEvent.press(screen.getByText("Lute"));
	expect(screen.getByText("Musical Instrument: 1/1 picked")).toBeTruthy();
});

it("shows what level 20 adds to the scores, and counts its Constitution in the hit points", async () => {
	mockLoad.mockResolvedValueOnce({
		...CHOICE_CONTENT,
		classes: CHOICE_CONTENT.classes.map((c) => (c.id === "fig" ? { ...c, progression: '[{"level":20,"featureId":"fig_primal-champion"}]' } : c)),
		features: { ...CHOICE_CONTENT.features, "fig_primal-champion": { ...CHOICE_CONTENT.features["rogue_core-traits"], id: "fig_primal-champion", name: "Primal Champion", description: "Your Strength and Constitution scores increase by 4, to a maximum of 25." } },
	});
	renderLevelUp([fixtureClass("fig", 19)], {
		effectiveScores: { STR: 20, DEX: 10, CON: 22, INT: 8, WIS: 12, CHA: 14 },
		computedMaxHp: 210,
		activeHpRolls: Array.from({ length: 19 }, () => ({ rollValue: 5 })),
	});
	await screen.findByText("Fighter 19 → 20");
	// Constitution 22 becomes 25: +7 instead of +6 for 19 levels, and 5 + 7 for the new one.
	expect(screen.getByTestId("level-up-hp-preview")).toHaveTextContent(/Max HP 210 → 241/);
	fireEvent.press(screen.getByTestId("level-up-next"));
	fireEvent.press(screen.getByTestId("level-up-next"));
	expect(screen.getByText("20 → 24")).toBeTruthy();
	expect(screen.getByText("22 → 25")).toBeTruthy();
	await act(async () => {
		fireEvent.press(screen.getByTestId("level-up-confirm"));
	});
	expect((mockApply.mock.calls[0] as unknown[])[1]).toMatchObject({ conBefore: 6, conAfter: 7 });
});

it("leaves out an instrument set by hand whose own source is switched off", async () => {
	const lute = EQUIPMENT_ITEMS.find((i) => i.id === "musical-instrument-lute")!;
	mockLoad.mockResolvedValueOnce({ ...CHOICE_CONTENT, items: [...EQUIPMENT_ITEMS, { ...lute, id: "off-lute" }], ownedOnlyItems: ["off-lute"] });
	const byHand = { id: "off-lute", kind: "tool", baseKey: "off-lute", name: null, ability: "CHA", proficiency: "full", description: null };
	renderLevelUp([fixtureClass("fig", 1)], { activeState: { currentHp: 8, spellSlots: {}, numberOverrides: {}, knownSpells: [], skillEntries: [byHand] } });
	await screen.findByText("Fighter 1 → 2");
	// The hidden item is read too, so its name can be compared.
	expect(mockLoad).toHaveBeenLastCalledWith(expect.arrayContaining(["off-lute"]));
	fireEvent.press(screen.getByText("Another class"));
	fireEvent.press(screen.getByTestId("level-up-other-bard"));
	toChoices();
	expect(screen.getByText("Flute")).toBeTruthy();
	expect(screen.queryByText("Lute")).toBeNull();
});

it("goes on with choices half made, saving what's picked and handing over the rest", async () => {
	mockLoad.mockResolvedValueOnce(CHOICE_CONTENT);
	renderLevelUp([fixtureClass("wiz", 1)]);
	await screen.findByText("Wizard 1 → 2");
	toChoices();
	fireEvent.press(screen.getByTestId("choice-wiz-spellbook-2-list-Sleep"));
	fireEvent.press(screen.getByTestId("level-up-next"));
	expect(screen.getByText("Left for later")).toBeTruthy();
	await act(async () => {
		fireEvent.press(screen.getByTestId("level-up-confirm"));
	});
	const plan = mockApply.mock.calls[0][1] as { choices: unknown[]; open: unknown[] };
	expect(plan.choices).toEqual([{ slot: expect.objectContaining({ kind: "spellbook" }), value: { ids: ["Sleep"] } }]);
	expect(plan.open).toEqual([expect.objectContaining({ kind: "spellbook", count: 1 }), expect.objectContaining({ kind: "prepared", count: 1 })]);
});

it("leaves an increase with only one of its points placed open, and out of the scores", async () => {
	renderLevelUp();
	await screen.findByText("Paladin 3 → 4");
	toChoices();
	fireEvent.press(screen.getByTestId("choice-pal-asi-4-CON"));
	fireEvent.press(screen.getByTestId("level-up-next"));
	await act(async () => {
		fireEvent.press(screen.getByTestId("level-up-confirm"));
	});
	expect(mockApply.mock.calls[0][1]).toMatchObject({ choices: [], open: [{ kind: "asi", count: 1 }], conAfter: 2 });
});
