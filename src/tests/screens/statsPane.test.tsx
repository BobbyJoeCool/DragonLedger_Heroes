/**
 * Component tests for the Stats pane: proficiency bonus, ability checks and
 * saves, skill rows and their popups (info, roll options, settings with
 * Add a copy / Move it, delete), tools from the inventory, custom skills and
 * the A–Z | By ability switch. Content and character tables are mocked; the
 * stores are real.
 */

import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { PopupProvider } from "../../components/ui/Popup";
import { StatsPane } from "../../screens/sheet/StatsPane";
import { useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import { characterEffectList } from "../../engine/featureText";
import { resolveMechanicalEffects, resolveSourcedEffects } from "../../engine/mechanicalEffects";
import type { AppSettings, CharacterState, SkillEntry } from "../../types/character";
import type { ContentItem, ContentSkill } from "../../types/content";
import * as charDb from "../../db/characterDb";
import * as contentDb from "../../db/contentDb";

jest.mock("../../db/characterDb", () => ({
	saveCharacterState: jest.fn(async () => {}),
	saveStateWithHistory: jest.fn(async () => {}),
	saveCharacterSettings: jest.fn(async () => {}),
	addRollHistoryEntry: jest.fn(async () => "roll-id"),
	updateRollHistoryRoll: jest.fn(async () => {}),
	getRollHistory: jest.fn(async () => []),
}));

const mockItems: Record<string, Partial<ContentItem>> = {
	"smiths-tools": { id: "smiths-tools", name: "Smith's Tools", type: "tools", description: "Ability: Strength. Utilize: Pry open a door." },
	rope: { id: "rope", name: "Rope", type: "adventuring-gear", description: null },
};
const mockSkills: Partial<ContentSkill>[] = [
	{ id: "athletics", name: "Athletics", ability: "STR", description: "Jump farther than normal, stay afloat in rough water, or break something." },
];

const mockWizard = { id: "srd-2024_wizard", name: "Wizard", savingThrowProficiencies: JSON.stringify(["intelligence", "wisdom"]) };
const mockSage = { id: "srd-2024_sage", name: "Sage", skillProficiencies: JSON.stringify(["Arcana and History"]), toolProficiencies: "[]" };

jest.mock("../../db/contentDb", () => ({
	getById: jest.fn(async (table: string, id: string) => {
		if (table === "contentItems") return mockItems[id] ?? null;
		if (table === "contentClasses") return id === mockWizard.id ? mockWizard : null;
		if (table === "contentBackgrounds") return id === mockSage.id ? mockSage : null;
		return null;
	}),
	getAll: jest.fn(async (table: string) => (table === "contentSkills" ? mockSkills : [])),
	updateAppSettings: jest.fn(async () => {}),
}));

/**
 * Puts a level 5 character (proficiency +3) in the stores: STR 18, DEX 10,
 * CON 14, INT 8, WIS 12, CHA 16, proficient in Athletics and Wisdom saves.
 *
 * @param change - State fields to override.
 * @param settings - App settings to override.
 */
function seed(change: Partial<CharacterState> = {}, settings: Partial<AppSettings> = {}) {
	const resolved = resolveMechanicalEffects([], 5);
	resolved.proficiencies.push({ key: "athletics", category: "skill", level: "full" });
	resolved.proficiencies.push({ key: "WIS", category: "savingThrow", level: "full" });
	useCharacterStore.setState({
		activeCharacterId: "c1",
		activeCharacter: { id: "c1", name: "Drake", raceId: null } as never,
		activeState: {
			currentHp: 40,
			tempHp: 0,
			exhaustionLevel: 0,
			inventory: [{ id: "i1", itemContentId: "rope", quantity: 1, equipped: false, attuned: false }],
			spellSlots: {},
			knownSpells: [],
			classResources: {},
			conditions: [],
			loadouts: [],
			deathSaveSuccesses: 0,
			deathSaveFailures: 0,
			inCombat: false,
			activeTransformId: null,
			transformTempHp: null,
			skillEntries: [],
			quickAccessPins: [],
			hitDiceUsed: {},
			inspiration: false,
			maxHpOverride: null,
			numberOverrides: {},
			activeSpells: [],
			money: { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 },
			combat: { concentration: null, round: 1, initiative: null, actionUsed: false, bonusUsed: false, reactionUsed: false, movementUsed: 0 },
			...change,
		},
		activeClasses: [],
		resolvedEffects: resolved,
		effectiveScores: { STR: 18, DEX: 10, CON: 14, INT: 8, WIS: 12, CHA: 16 },
		characterLevel: 5,
	});
	useSettingsStore.setState({
		settings: { critRule: "rollTwice", fastRollAutoAdvantage: true, hapticsOnLongPress: false, skillOrder: "alphabetical", ...settings } as AppSettings,
	});
}

/**
 * Makes Math.random roll the given d20 faces in order.
 *
 * @param faces - Faces, in order.
 */
function rollD20(...faces: number[]) {
	const spy = jest.spyOn(Math, "random");
	for (const f of faces) spy.mockReturnValueOnce((f - 1) / 20 + 0.0001);
}

/**
 * Renders the pane in a popup host and waits for its content to load.
 */
async function renderPane() {
	render(
		<PopupProvider>
			<StatsPane />
		</PopupProvider>,
	);
	await screen.findByTestId("stats-pane");
}

/** The skill entries in the store. */
const entries = (): SkillEntry[] => useCharacterStore.getState().activeState!.skillEntries;

/** The last Roll history entry written. */
const lastRoll = () => (charDb.addRollHistoryEntry as jest.Mock).mock.calls.at(-1)[0];

beforeEach(() => {
	jest.clearAllMocks();
	seed();
});

afterEach(() => jest.restoreAllMocks());

describe("proficiency and abilities", () => {
	it("shows the proficiency bonus and explains it on long press", async () => {
		await renderPane();
		expect(screen.getByLabelText("Proficiency bonus +3")).toBeTruthy();
		fireEvent(screen.getByTestId("proficiency-bonus"), "longPress");
		expect(screen.getByTestId("proficiency-explain")).toBeTruthy();
		expect(screen.getByText("Character level 5")).toBeTruthy();
	});

	it("shows each score with its check and save, filling proficient saves", async () => {
		await renderPane();
		expect(screen.getByTestId("ability-STR-score")).toHaveTextContent("18");
		expect(screen.getByLabelText("Strength check +4")).toBeTruthy();
		expect(screen.getByLabelText("Strength save +4")).toBeTruthy();
		expect(screen.getByLabelText("Wisdom save +4, proficient")).toBeTruthy();
		expect(screen.getByLabelText("Intelligence check −1")).toBeTruthy();
	});

	it("explains a score, and opens the feature behind a line in its place", async () => {
		const row = { id: "g", characterId: "c1", grantSource: "manual", sourceContentId: null, grantedById: null, grantedAtLevel: null, isAutomatic: false, chosenOptions: null, snapshot: null, name: "Giant Blood", description: "Big.", mechanicalEffectsOverride: [{ type: "AbilityScoreBonus", id: "s", ability: "STR", amount: 2 }] };
		useCharacterStore.setState({
			activeCharacter: { id: "c1", name: "Drake", raceId: null, baseAbilityScores: { STR: 16, DEX: 10, CON: 14, INT: 8, WIS: 12, CHA: 16 } } as never,
			activeFeatures: [row as never],
			activeRules: [],
			activeSettings: {},
			resolvedEffects: resolveSourcedEffects(characterEffectList([row as never], [], []), 5),
		});
		await renderPane();
		fireEvent(screen.getByTestId("score-STR"), "longPress");
		expect(screen.getByText("Starting score")).toBeTruthy();
		fireEvent.press(screen.getByLabelText("Giant Blood, 2"));
		expect(screen.queryByTestId("score-explain")).toBeNull();
		expect(within(screen.getByTestId("feature-effects")).getByText("+2 Strength")).toBeTruthy();
		// One effect needs only its own switch.
		expect(screen.queryByTestId("feature-effects-all")).toBeNull();
		await act(async () => fireEvent.press(screen.getByTestId("feature-effect-0")));
		expect(useCharacterStore.getState().effectiveScores?.STR).toBe(16);
		useCharacterStore.setState({ activeFeatures: [], activeSettings: {} });
	});

	it("sets a save by hand from its breakdown, marks it, rolls with it and clears it", async () => {
		useCharacterStore.setState({
			activeCharacter: { id: "c1", name: "Drake", raceId: null, baseAbilityScores: { STR: 18, DEX: 10, CON: 14, INT: 8, WIS: 12, CHA: 16 } } as never,
			activeClasses: [{ id: "k1", characterId: "c1", classId: "fig", subclassId: null, level: 5, order: 0 }],
		});
		await renderPane();
		fireEvent(screen.getByTestId("save-STR"), "longPress");
		fireEvent.press(screen.getByTestId("by-hand-save:STR"));
		// The breakdown wouldn't show the new number, so it's gone.
		expect(screen.queryByTestId("save-STR-options")).toBeNull();
		expect(screen.getByText("Worked out: +4")).toBeTruthy();
		expect(screen.getByTestId("set-by-hand-clear")).toBeDisabled();
		fireEvent.press(screen.getByTestId("set-by-hand-value-plus"));
		fireEvent.press(screen.getByTestId("set-by-hand-more"));
		await act(async () => fireEvent.press(screen.getByTestId("set-by-hand-set")));
		expect(screen.getByLabelText("Strength save +15, set by hand")).toHaveTextContent("+15 ✎");
		// The check beside it has its own number.
		expect(screen.getByLabelText("Strength check +4")).toBeTruthy();
		expect((charDb.saveStateWithHistory as jest.Mock).mock.calls.at(-1)[2]).toMatchObject({ rollType: "byHand", label: "Strength save set by hand to +15", context: { undoPatch: { numberOverrides: {} } } });

		rollD20(10);
		fireEvent.press(screen.getByTestId("save-STR"));
		expect(lastRoll()).toMatchObject({ grandTotal: 25 });
		fireEvent.press(screen.getByTestId("save-STR-result-close"));

		fireEvent(screen.getByTestId("save-STR"), "longPress");
		expect(screen.getByTestId("by-hand-note-save:STR")).toHaveTextContent("Strength save is set by hand to +15. Worked out, it would be +4.");
		fireEvent.press(screen.getByTestId("by-hand-save:STR"));
		await act(async () => fireEvent.press(screen.getByTestId("set-by-hand-clear")));
		expect(screen.getByLabelText("Strength save +4")).toBeTruthy();
		expect(useCharacterStore.getState().activeState!.numberOverrides).toEqual({});
	});

	it("lets the proficiency bonus set by hand count everywhere it's used", async () => {
		seed({ skillEntries: [{ id: "athletics", baseKey: "athletics", kind: "skill", name: null, ability: "STR", proficiency: "full", description: null } as SkillEntry] });
		useCharacterStore.setState({
			activeCharacter: { id: "c1", name: "Drake", raceId: null, baseAbilityScores: { STR: 18, DEX: 10, CON: 14, INT: 8, WIS: 12, CHA: 16 } } as never,
			activeClasses: [{ id: "k1", characterId: "c1", classId: "fig", subclassId: null, level: 5, order: 0 }],
		});
		await renderPane();
		fireEvent(screen.getByTestId("proficiency-bonus"), "longPress");
		fireEvent.press(screen.getByTestId("by-hand-proficiencyBonus"));
		fireEvent.press(screen.getByTestId("set-by-hand-value-plus"));
		await act(async () => fireEvent.press(screen.getByTestId("set-by-hand-set")));
		expect(screen.getByLabelText("Proficiency bonus +4, set by hand")).toBeTruthy();
		// Strength +4 and the new +4.
		expect(screen.getByTestId("skill-athletics-bonus")).toHaveTextContent("+8");
	});

	it("fast-rolls a save and logs it", async () => {
		await renderPane();
		rollD20(10);
		fireEvent.press(screen.getByTestId("save-WIS"));
		expect(screen.getByTestId("save-WIS-total")).toHaveTextContent("14");
		expect(lastRoll()).toMatchObject({ rollType: "savingThrow", grandTotal: 14 });
	});

	it("rolls a save that fails by itself, and says what makes it fail", async () => {
		const paralyzed = { kind: "condition" as const, key: "condition:srd-2024_paralyzed", name: "Paralyzed" };
		useCharacterStore.setState({ resolvedEffects: resolveSourcedEffects([{ effect: { type: "SaveFailure", id: "f", abilities: ["STR", "DEX"] }, source: paralyzed }], 5) });
		await renderPane();
		rollD20(18, 18);
		fireEvent.press(screen.getByTestId("save-DEX"));
		expect(screen.getByTestId("save-DEX-total")).toHaveTextContent("18");
		expect(screen.getByTestId("save-DEX-fails")).toHaveTextContent("Fails automatically: Paralyzed");
		expect(lastRoll()).toMatchObject({ grandTotal: 18, context: { fails: ["Paralyzed"] } });
		fireEvent.press(screen.getByTestId("save-DEX-result-close"));
		fireEvent.press(screen.getByTestId("save-WIS"));
		expect(screen.queryByTestId("save-WIS-fails")).toBeNull();
	});

	it("gives advantage only to the skill or ability it's for, and a button to the situation", async () => {
		const cloak = { kind: "item" as const, key: "item:c", name: "Cloak of Elvenkind" };
		const mantle = { kind: "item" as const, key: "item:m", name: "Mantle of Spell Resistance" };
		useCharacterStore.setState({
			resolvedEffects: resolveSourcedEffects(
				[
					{ effect: { type: "Advantage", id: "a", state: "advantage", roll: "check", ability: "DEX", skillKey: "stealth" }, source: cloak },
					{ effect: { type: "Advantage", id: "b", state: "advantage", roll: "save", when: "against spells" }, source: mantle },
				],
				5,
			),
		});
		await renderPane();
		rollD20(5, 15, 7, 8, 19);
		fireEvent.press(screen.getByTestId("skill-stealth-bonus"));
		expect(screen.getByTestId("skill-stealth-reason")).toHaveTextContent(/Cloak of Elvenkind/);
		expect(screen.getByTestId("skill-stealth-total")).toHaveTextContent("15");
		fireEvent.press(screen.getByTestId("skill-stealth-result-close"));
		fireEvent.press(screen.getByTestId("check-DEX"));
		expect(screen.queryByTestId("check-DEX-reason")).toBeNull();
		fireEvent.press(screen.getByTestId("check-DEX-result-close"));

		fireEvent.press(screen.getByTestId("save-CHA"));
		expect(screen.getByText("Mantle of Spell Resistance")).toBeTruthy();
		await act(async () => void fireEvent.press(screen.getByRole("button", { name: "Against spells: Advantage" })));
		expect(screen.getByTestId("save-CHA-total")).toHaveTextContent("22");
		expect(charDb.updateRollHistoryRoll).toHaveBeenCalledWith("roll-id", expect.objectContaining({ grandTotal: 22, rawD20Rolls: [8, 19] }));
	});

	it("offers the breakdown and three ways to roll a check on long press", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("check-CHA"), "longPress");
		expect(screen.getByTestId("check-CHA-options")).toBeTruthy();
		expect(screen.getByText("Charisma modifier")).toBeTruthy();
		expect(screen.getByText("Roll with Advantage")).toBeTruthy();
	});
});

describe("skills", () => {
	it("lists all 18 skills A–Z with bonus, ability and proficiency", async () => {
		await renderPane();
		expect(screen.getAllByTestId(/^skill-row-/)).toHaveLength(18);
		expect(screen.getByLabelText("Athletics (STR) +7, roll")).toBeTruthy();
		expect(screen.getByLabelText("Athletics, Strength, proficient")).toBeTruthy();
		expect(screen.getByLabelText("Arcana (INT) −1, roll")).toBeTruthy();
		const ids = screen.getAllByTestId(/^skill-row-/).map((r) => r.props.testID);
		expect(ids.slice(0, 3)).toEqual(["skill-row-acrobatics", "skill-row-animalHandling", "skill-row-arcana"]);
	});

	it("fast-rolls a skill and logs it", async () => {
		await renderPane();
		rollD20(5);
		fireEvent.press(screen.getByTestId("skill-athletics-bonus"));
		expect(screen.getByTestId("skill-athletics-total")).toHaveTextContent("12");
		expect(lastRoll()).toMatchObject({ rollType: "skillCheck", grandTotal: 12 });
	});

	it("shows what a skill is used for", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("skill-athletics-name"));
		expect(screen.getByTestId("skill-info")).toBeTruthy();
		expect(screen.getByText(/usually strength/i)).toBeTruthy();
		expect(screen.getByText(/Jump farther than normal/)).toBeTruthy();
	});

	it("says so when a skill has no description yet", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("skill-arcana-name"));
		expect(screen.getByText("No description yet.")).toBeTruthy();
	});

	it("sets a skill's proficiency in skill settings", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("skill-athletics-name"), "longPress");
		expect(screen.getByTestId("skill-settings")).toBeTruthy();
		fireEvent.press(screen.getByTestId("skill-proficiency-expertise"));
		fireEvent.press(screen.getByText("Save"));
		await waitFor(() =>
			expect(entries()).toEqual([
				{ id: "athletics", kind: "skill", baseKey: "athletics", name: null, ability: "STR", proficiency: "expertise", description: null },
			]),
		);
		expect(charDb.saveCharacterState).toHaveBeenCalled();
		expect(await screen.findByLabelText("Athletics (STR) +10, roll")).toBeTruthy();
	});

	it("adds a copy with another ability, shown with a filled badge next to the original", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("skill-intimidation-name"), "longPress");
		fireEvent.press(screen.getByTestId("skill-ability-STR"));
		expect(screen.getByText("Charisma → Strength")).toBeTruthy();
		expect(screen.getByText("Keep (CHA) Intimidation and add (STR) Intimidation")).toBeTruthy();
		fireEvent.press(screen.getByText("Save"));
		expect(await screen.findByLabelText("Intimidation, Strength (changed), not proficient")).toBeTruthy();
		expect(screen.getByLabelText("Intimidation, Charisma, not proficient")).toBeTruthy();
		const ids = screen.getAllByTestId(/^skill-row-/).map((r) => r.props.testID);
		expect(ids.indexOf("skill-row-intimidation@STR")).toBe(ids.indexOf("skill-row-intimidation") + 1);
	});

	it("moves a skill to another ability", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("skill-intimidation-name"), "longPress");
		fireEvent.press(screen.getByTestId("skill-ability-STR"));
		fireEvent.press(screen.getByTestId("skill-mode-move"));
		fireEvent.press(screen.getByText("Save"));
		expect(await screen.findByLabelText("Intimidation (STR) +4, roll")).toBeTruthy();
		expect(screen.queryByLabelText("Intimidation (CHA) +3, roll")).toBeNull();
		expect(screen.getAllByTestId(/^skill-row-/)).toHaveLength(18);
	});

	it("deletes a copy, but offers no Delete for a standard skill", async () => {
		seed({ skillEntries: [{ id: "intimidation@STR", kind: "skill", baseKey: "intimidation", name: null, ability: "STR", proficiency: null, description: null }] });
		await renderPane();
		fireEvent(screen.getByTestId("skill-intimidation-name"), "longPress");
		expect(screen.queryByText("Delete")).toBeNull();
		fireEvent.press(screen.getByTestId("skill-settings-close"));
		fireEvent(await screen.findByTestId("skill-intimidation@STR-name"), "longPress");
		fireEvent.press(screen.getByText("Delete"));
		await waitFor(() => expect(entries()).toEqual([]));
	});

	it("switches to By ability order and saves the setting", async () => {
		await renderPane();
		expect(screen.getByTestId("skill-group-all")).toBeTruthy();
		fireEvent.press(screen.getByTestId("skill-order-byAbility"));
		expect(contentDb.updateAppSettings).toHaveBeenCalledWith({ skillOrder: "byAbility" });
		expect(await screen.findByTestId("skill-group-STR")).toBeTruthy();
		expect(screen.getByTestId("skill-group-STR")).toHaveTextContent(/^Strength/);
		expect(screen.queryByTestId("skill-group-CON")).toBeNull();
	});
});

describe("skill order saving", () => {
	it("switches at once while the setting is still being saved", async () => {
		(contentDb.updateAppSettings as jest.Mock).mockReturnValueOnce(new Promise(() => {}));
		await renderPane();
		fireEvent.press(screen.getByTestId("skill-order-byAbility"));
		expect(await screen.findByTestId("skill-group-STR-title")).toBeTruthy();
	});

	it("goes back to the old order and warns when saving fails", async () => {
		const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
		(contentDb.updateAppSettings as jest.Mock).mockRejectedValueOnce(new Error("disk full"));
		await renderPane();
		fireEvent.press(screen.getByTestId("skill-order-byAbility"));
		await waitFor(() => expect(warn).toHaveBeenCalledWith("Saving the skill order failed:", "disk full"));
		expect(screen.getByTestId("skill-group-all")).toBeTruthy();
		expect(useSettingsStore.getState().settings?.skillOrder).toBe("alphabetical");
	});
});

describe("tools and custom skills", () => {
	it("says so when there are no tools", async () => {
		await renderPane();
		expect(screen.getByTestId("tools-none")).toBeTruthy();
	});

	it("lists tools from the inventory with their ability from the rules text", async () => {
		seed({ inventory: [{ id: "i2", itemContentId: "smiths-tools", quantity: 1, equipped: false, attuned: false }] });
		await renderPane();
		expect(screen.getByLabelText("Smith's Tools (STR) +4, roll")).toBeTruthy();
		fireEvent.press(screen.getByTestId("skill-smiths-tools-name"));
		expect(screen.getByText(/Pry open a door/)).toBeTruthy();
	});

	it("adds a custom skill, which shows its own description", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("add-custom-skill"));
		expect(screen.getByTestId("custom-skill")).toBeTruthy();
		fireEvent.changeText(screen.getByTestId("custom-skill-name"), "Carousing");
		fireEvent.press(screen.getByTestId("custom-skill-ability-CON"));
		fireEvent.press(screen.getByTestId("custom-skill-proficiency-full"));
		fireEvent.changeText(screen.getByTestId("custom-skill-description"), "Drinking and making friends.");
		fireEvent.press(screen.getByText("Add skill"));
		await waitFor(() =>
			expect(entries()).toEqual([
				expect.objectContaining({ kind: "custom", name: "Carousing", ability: "CON", proficiency: "full", description: "Drinking and making friends." }),
			]),
		);
		expect(await screen.findByLabelText("Carousing (CON) +5, roll")).toBeTruthy();
		fireEvent.press(screen.getByTestId(`skill-${entries()[0].id}-name`));
		expect(screen.getByText("Drinking and making friends.")).toBeTruthy();
	});

	it("adds nothing when the custom skill has no name", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("add-custom-skill"));
		fireEvent.press(screen.getByText("Add skill"));
		expect(entries()).toEqual([]);
	});
});

describe("proficiencies from content", () => {
	it("counts the first class's saves and the background's skills", async () => {
		seed();
		useCharacterStore.setState({
			activeCharacter: { id: "c1", name: "Elara", raceId: null, backgroundId: "srd-2024_sage" } as never,
			activeClasses: [{ id: "k1", characterId: "c1", classId: "srd-2024_wizard", subclassId: null, level: 5, order: 0 }],
		});
		await renderPane();
		expect(await screen.findByLabelText("Intelligence save +2, proficient")).toBeTruthy();
		expect(screen.getByLabelText("Arcana, Intelligence, proficient")).toBeTruthy();
		expect(screen.getByLabelText("History (INT) +2, roll")).toBeTruthy();
		expect(screen.getByLabelText("Strength save +4")).toBeTruthy();
	});
});
