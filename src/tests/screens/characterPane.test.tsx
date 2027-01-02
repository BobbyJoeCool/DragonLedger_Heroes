/**
 * Component tests for the Character pane (CharacterPane and its five boxes):
 * what each box shows, the roll popups (fast roll, automatic disadvantage,
 * roll options, damage, crits and the crit rule), the Hit points and maximum
 * HP popups, death saves, concentration, the Short and Long rest screens,
 * hit dice, conditions, Exhaustion, Inspiration, resources and weapon sets. Content and character tables are mocked; the stores are real.
 */

import React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { PopupProvider } from "../../components/ui/Popup";
import { Button, usePopup } from "../../components/ui";
import { openRestPopup } from "../../components/character/restPopup";
import { RestType } from "../../types/character";
import { pickerConditions } from "../../components/character/ConditionsBox";
import { CharacterPane } from "../../screens/sheet/CharacterPane";
import { useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import { useContentStore } from "../../store/contentStore";
import { resolveMechanicalEffects, resolveSourcedEffects } from "../../engine/mechanicalEffects";
import { conditionEffectList } from "../../engine/conditionEffects";
import type { AppSettings, CharacterState, InventoryEntry, Loadout } from "../../types/character";
import type { ContentClass, ContentCondition, ContentItem, ContentRace } from "../../types/content";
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

const mockClasses: Record<string, Partial<ContentClass>> = {
	"srd-2024_paladin": { id: "srd-2024_paladin", name: "Paladin", hitDie: 10 },
};
const mockRace: Partial<ContentRace> = { id: "srd-2024_human", name: "Human", speed: 30 };
/**
 * Makes a weapon property entry as the content stores it.
 *
 * @param name - Property name.
 * @param type - Property type ("Mastery"), or null.
 * @returns The entry.
 */
const mockProp = (name: string, type: string | null = null) => ({ property: { name, type }, detail: null });
const mockItems: Record<string, Partial<ContentItem>> = {
	greataxe: {
		id: "greataxe",
		name: "Greataxe",
		damageDice: "1d12",
		damageType: "slashing",
		weaponProperties: JSON.stringify([mockProp("Cleave", "Mastery"), mockProp("Heavy")]),
		extraData: JSON.stringify({ isSimple: false }),
		baseAc: null,
	},
	longsword: {
		id: "longsword",
		name: "Longsword",
		damageDice: "1d8",
		damageType: "slashing",
		weaponProperties: JSON.stringify([mockProp("Sap", "Mastery")]),
		extraData: JSON.stringify({ isSimple: false }),
		baseAc: null,
	},
	"chain-mail": { id: "chain-mail", name: "Chain Mail", baseAc: 16, armorType: "heavy", damageDice: null },
	shield: { id: "shield", name: "Shield", baseAc: 2, armorType: "heavy", damageDice: null },
};
const mockPutBack = jest.fn(async (_kind: string, _id: string) => {});
jest.mock("../../data/customEntries", () => ({ putBackEntry: (kind: string, id: string) => mockPutBack(kind, id) }));

const mockConditions: Partial<ContentCondition>[] = [
	{ id: "srd-2024_poisoned", name: "Poisoned", description: "You have Disadvantage on attack rolls and ability checks." },
	{ id: "srd-2024_prone", name: "Prone", description: "Prone rules." },
	{ id: "srd-2024_exhaustion", name: "Exhaustion", description: "Exhaustion rules." },
];

jest.mock("../../db/contentDb", () => ({
	getById: jest.fn(async (table: string, id: string) => {
		if (table === "contentClasses") return mockClasses[id] ?? null;
		if (table === "contentRaces") return id === "srd-2024_human" ? mockRace : null;
		if (table === "contentItems") return mockItems[id] ?? null;
		return null;
	}),
	getAll: jest.fn(async (table: string) => (table === "contentConditions" ? mockConditions : [])),
	updateAppSettings: jest.fn(async () => {}),
}));

/**
 * Makes an inventory entry for one of the test items.
 *
 * @param id - Item id (also the entry id).
 * @param equipped - Whether it's equipped.
 * @returns The entry.
 */
function inv(id: string, equipped = true): InventoryEntry {
	return { id, itemContentId: id, quantity: 1, equipped, attuned: false };
}

/**
 * Builds the test character's state.
 *
 * @param change - Fields to override.
 * @returns The state.
 */
function makeState(change: Partial<CharacterState> = {}): CharacterState {
	return {
		currentHp: 40,
		tempHp: 0,
		exhaustionLevel: 0,
		inventory: [inv("greataxe"), inv("chain-mail"), inv("shield", false)],
		spellSlots: {},
		knownSpells: [],
		classResources: { channelDivinity: { current: 2, max: 2 } },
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
	};
}

/**
 * Puts the test character (a level 5 Paladin with a Greataxe and Chain Mail)
 * and app settings in the stores. The conditions' effects count, read from the rules' short text.
 *
 * @param change - State fields to override.
 * @param settings - App settings to override.
 */
function seed(change: Partial<CharacterState> = {}, settings: Partial<AppSettings> = {}) {
	const resolved = resolveSourcedEffects(conditionEffectList(change.conditions ?? [], {}, [{ level: 5 }]), 5);
	resolved.resources = [
		{ resourceKey: "channelDivinity", displayName: "Channel Divinity", maxFormula: "2", resetOn: "shortRest", scaling: undefined },
		{ resourceKey: "layOnHands", displayName: "Lay on Hands", maxFormula: "25", resetOn: "longRest", scaling: undefined },
	];
	resolved.damageResistances = { fire: "resistance" };
	useCharacterStore.setState({
		activeCharacterId: "c1",
		activeCharacter: { id: "c1", name: "Drake", raceId: "srd-2024_human", baseAbilityScores: { STR: 18, DEX: 10, CON: 14, INT: 8, WIS: 12, CHA: 16 } } as never,
		activeState: makeState(change),
		activeClasses: [{ id: "k1", characterId: "c1", classId: "srd-2024_paladin", subclassId: null, level: 5, order: 0 }],
		// 10 + 4 × 8, and +2 Constitution for each of the 5 levels: 52.
		activeHpRolls: [10, 8, 8, 8, 8].map((rollValue, i) => ({ id: `h${i + 1}`, characterId: "c1", classId: "srd-2024_paladin", characterLevel: i + 1, method: i ? ("rolled" as const) : ("max" as const), rollValue, conModifierSnapshot: 2 })),
		resolvedEffects: resolved,
		effectiveScores: { STR: 18, DEX: 10, CON: 14, INT: 8, WIS: 12, CHA: 16 },
		computedMaxHp: 52,
		activeSettings: {},
		activeConditionRows: Object.fromEntries(mockConditions.map((c) => [c.id, c])) as never,
		characterLevel: 5,
	});
	useSettingsStore.setState({
		settings: { critRule: "rollTwice", fastRollAutoAdvantage: true, hapticsOnLongPress: false, ...settings } as AppSettings,
	});
}

/**
 * Makes Math.random roll the given faces in order for a die size.
 *
 * @param sides - Die size.
 * @param faces - Faces, in order.
 */
function rollFaces(sides: number, ...faces: number[]) {
	const spy = jest.spyOn(Math, "random");
	for (const f of faces) spy.mockReturnValueOnce((f - 1) / sides + 0.0001);
}

/**
 * Renders the pane in a popup host and waits for its content to load.
 */
async function renderPane() {
	render(
		<PopupProvider>
			<CharacterPane />
		</PopupProvider>,
	);
	await screen.findByTestId("character-pane");
}

/** The current character state in the store. */
const current = () => useCharacterStore.getState().activeState!;

/** The last Roll history entry written. */
const lastRoll = () => (charDb.addRollHistoryEntry as jest.Mock).mock.calls.at(-1)[0];

beforeEach(() => {
	jest.clearAllMocks();
	seed();
});

afterEach(() => jest.restoreAllMocks());

describe("numbers set by hand", () => {
	/**
	 * Raises the number in the open Set by hand popup by one step and saves it.
	 */
	const raise = async () => {
		fireEvent.press(screen.getByTestId("set-by-hand-value-plus"));
		await act(async () => fireEvent.press(screen.getByTestId("set-by-hand-set")));
	};

	it("sets Armor Class from its breakdown, and only it", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("stat-armorClass"), "longPress");
		fireEvent.press(screen.getByTestId("by-hand-armorClass"));
		await raise();
		expect(current().numberOverrides).toEqual({ armorClass: 17 });
		expect(screen.getByTestId("stat-armorClass-value")).toHaveTextContent("17 ✎");
		expect(screen.getByLabelText("Armor Class 17, set by hand")).toBeTruthy();
		expect(screen.getByTestId("stat-initiative-value")).toHaveTextContent("+0");
		// The breakdown still lists the armor, and a line for the difference.
		fireEvent(screen.getByTestId("stat-armorClass"), "longPress");
		expect(within(screen.getByTestId("stat-breakdown")).getByText("Set by hand")).toBeTruthy();
		expect(screen.getByTestId("by-hand-note-armorClass")).toHaveTextContent("Armor Class is set by hand to 17. Worked out, it would be 16.");
	});

	it("sets a weapon's attack bonus, and rolls with it", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("attack-greataxe-hit"), "longPress");
		fireEvent.press(screen.getByTestId("by-hand-hit:greataxe"));
		await raise();
		expect(screen.getByLabelText("Greataxe attack, +8, set by hand")).toBeTruthy();
		rollFaces(20, 9);
		fireEvent.press(screen.getByTestId("attack-greataxe-hit"));
		expect(screen.getByTestId("attack-greataxe-total")).toHaveTextContent("17");
	});

	it("says so when saving fails, and keeps the number it had", async () => {
		await renderPane();
		(charDb.saveStateWithHistory as jest.Mock).mockRejectedValueOnce(new Error("locked"));
		fireEvent(screen.getByTestId("stat-armorClass"), "longPress");
		fireEvent.press(screen.getByTestId("by-hand-armorClass"));
		await raise();
		expect(screen.getByTestId("set-by-hand-failed")).toBeTruthy();
		expect(current().numberOverrides).toEqual({});
	});
});

describe("what the pane shows", () => {
	it("shows a spinner until content loads", async () => {
		render(
			<PopupProvider>
				<CharacterPane />
			</PopupProvider>,
		);
		expect(screen.getByTestId("character-pane-loading")).toBeTruthy();
		await screen.findByTestId("character-pane");
	});

	it("fills the five boxes from the character and content", async () => {
		await renderPane();
		expect(screen.getByText("40 / 52")).toBeTruthy();
		expect(screen.getByTestId("hp-temp")).toHaveTextContent("Temp 0");
		expect(screen.getByLabelText("Hit die 5d10, 5 left")).toBeTruthy();
		expect(screen.getByText("Hit Dice · Paladin")).toBeTruthy();
		expect(screen.getByTestId("conditions-none")).toBeTruthy();
		expect(screen.getByTestId("exhaustion-level")).toHaveTextContent("0 / 6");
		expect(screen.getByTestId("stat-armorClass-value")).toHaveTextContent("16");
		expect(screen.getByTestId("stat-initiative-value")).toHaveTextContent("+0");
		expect(screen.getByTestId("stat-speed-value")).toHaveTextContent("30 ft");
		expect(screen.getByTestId("stat-passivePerception-value")).toHaveTextContent("11");
		expect(screen.getByLabelText("Inspiration, off")).toBeTruthy();
		expect(screen.getByText("Channel Divinity")).toBeTruthy();
		expect(screen.getByText("Lay on Hands")).toBeTruthy();
		expect(screen.getByText("Greataxe")).toBeTruthy();
		expect(screen.getByText("Heavy · Mastery: Cleave")).toBeTruthy();
		expect(screen.getByText("EQUIPPED")).toBeTruthy();
		expect(screen.getByLabelText("Greataxe attack, +7")).toBeTruthy();
		expect(screen.getByLabelText("Greataxe damage, 1d12 + 4 slashing")).toBeTruthy();
	});

	it("picks up items that finish importing while the sheet is open", async () => {
		seed({ inventory: [inv("handaxe")] });
		await renderPane();
		expect(screen.getByTestId("attacks-none")).toBeTruthy();
		mockItems.handaxe = { ...mockItems.longsword, id: "handaxe", name: "Handaxe", damageDice: "1d6" };
		await act(async () => {
			useContentStore.getState().bump();
		});
		expect(await screen.findByLabelText("Handaxe attack, +7")).toBeTruthy();
		delete mockItems.handaxe;
	});

	it("says so when no weapon is equipped", async () => {
		seed({ inventory: [inv("chain-mail")] });
		await renderPane();
		expect(screen.getByTestId("attacks-none")).toBeTruthy();
	});
});

describe("attack rolls", () => {
	it("fast-rolls the attack, logs it, then rolls crit damage by the crit rule", async () => {
		await renderPane();
		rollFaces(20, 9);
		fireEvent.press(screen.getByTestId("attack-greataxe-hit"));
		expect(screen.getByTestId("attack-greataxe-total")).toHaveTextContent("16");
		expect(screen.getByText("ATTACK ROLL")).toBeTruthy();
		expect(lastRoll()).toMatchObject({ characterId: "c1", rollType: "attack", grandTotal: 16, rawD20Rolls: [9] });

		rollFaces(12, 7, 5);
		fireEvent.press(screen.getByRole("button", { name: "Roll crit" }));
		expect(screen.getByText("DAMAGE ROLL · CRITICAL")).toBeTruthy();
		expect(screen.getByTestId("attack-greataxe-damage-total")).toHaveTextContent("16");
		expect(lastRoll()).toMatchObject({ rollType: "damage", grandTotal: 16, context: { crit: "rollTwice" } });
	});

	it("applies disadvantage from Poisoned and says why", async () => {
		seed({ conditions: [{ conditionContentId: "srd-2024_poisoned" }] });
		await renderPane();
		rollFaces(20, 14, 6);
		fireEvent.press(screen.getByTestId("attack-greataxe-hit"));
		expect(screen.getByTestId("attack-greataxe-reason")).toHaveTextContent("Rolled with disadvantage: Poisoned.");
		expect(screen.getByText("ATTACK ROLL · DISADVANTAGE")).toBeTruthy();
		expect(screen.getByTestId("attack-greataxe-total")).toHaveTextContent("13");
	});

	it("explains a chosen advantage cancelling Poisoned", async () => {
		seed({ conditions: [{ conditionContentId: "srd-2024_poisoned" }] });
		await renderPane();
		fireEvent(screen.getByTestId("attack-greataxe-hit"), "longPress");
		rollFaces(20, 11);
		fireEvent.press(screen.getByRole("button", { name: "Roll with Advantage" }));
		expect(screen.getByTestId("attack-greataxe-reason")).toHaveTextContent(
			"Advantage and disadvantage cancel: your choice, Poisoned.",
		);
		expect(screen.getByText("ATTACK ROLL")).toBeTruthy();
		expect(screen.getByTestId("attack-greataxe-total")).toHaveTextContent("18");
	});

	it("offers a situation as a button, which adds the second d20 to the same roll and takes it back", async () => {
		seed({ conditions: [{ conditionContentId: "srd-2024_frightened" }] });
		await renderPane();
		rollFaces(20, 14, 6);
		fireEvent.press(screen.getByTestId("attack-greataxe-hit"));
		expect(screen.getByTestId("attack-greataxe-total")).toHaveTextContent("21");
		expect(screen.queryByTestId("attack-greataxe-die-1")).toBeNull();
		expect(screen.getByText(/Frightened/)).toBeTruthy();

		await act(async () => void fireEvent.press(screen.getByTestId("attack-greataxe-situation-0")));
		expect(screen.getByTestId("attack-greataxe-total")).toHaveTextContent("13");
		expect(screen.getByTestId("attack-greataxe-reason")).toHaveTextContent(/Rolled with disadvantage: Frightened/);
		expect(charDb.addRollHistoryEntry).toHaveBeenCalledTimes(1);
		expect(charDb.updateRollHistoryRoll).toHaveBeenLastCalledWith("roll-id", expect.objectContaining({ grandTotal: 13, advantageState: "disadvantage", rawD20Rolls: [14, 6] }));

		await act(async () => void fireEvent.press(screen.getByTestId("attack-greataxe-situation-0")));
		expect(screen.getByTestId("attack-greataxe-total")).toHaveTextContent("21");
		expect(charDb.updateRollHistoryRoll).toHaveBeenLastCalledWith("roll-id", expect.objectContaining({ grandTotal: 21, advantageState: null }));
		// The second d20 was kept: adding the situation again rolls nothing new.
		await act(async () => void fireEvent.press(screen.getByTestId("attack-greataxe-situation-0")));
		expect(screen.getByTestId("attack-greataxe-total")).toHaveTextContent("13");
	});

	it("lists what counts and the situations before rolling", async () => {
		seed({ conditions: [{ conditionContentId: "srd-2024_poisoned" }, { conditionContentId: "srd-2024_frightened" }] });
		await renderPane();
		fireEvent(screen.getByTestId("attack-greataxe-hit"), "longPress");
		expect(screen.getByTestId("attack-greataxe-advantage-note-0")).toHaveTextContent(/Poisoned/);
		expect(screen.getByTestId("attack-greataxe-advantage-note-1")).toHaveTextContent(/Frightened/);
	});

	it("skips automatic disadvantage when the setting is off", async () => {
		seed({ conditions: [{ conditionContentId: "srd-2024_poisoned" }] }, { fastRollAutoAdvantage: false });
		await renderPane();
		rollFaces(20, 14);
		fireEvent.press(screen.getByTestId("attack-greataxe-hit"));
		expect(screen.queryByTestId("attack-greataxe-reason")).toBeNull();
		expect(screen.getByTestId("attack-greataxe-total")).toHaveTextContent("21");
	});

	it("takes Exhaustion off the roll", async () => {
		seed({ exhaustionLevel: 2 });
		await renderPane();
		rollFaces(20, 10);
		fireEvent.press(screen.getByTestId("attack-greataxe-hit"));
		expect(screen.getByTestId("attack-greataxe-total")).toHaveTextContent("13");
	});

	it("takes nothing off an attack bonus set by hand", async () => {
		seed({ exhaustionLevel: 2, numberOverrides: { "hit:greataxe": 9 } });
		useCharacterStore.setState({ resolvedEffects: resolveMechanicalEffects([], 5, { "hit:greataxe": 9 }) });
		await renderPane();
		rollFaces(20, 10);
		fireEvent.press(screen.getByTestId("attack-greataxe-hit"));
		expect(screen.getByTestId("attack-greataxe-total")).toHaveTextContent("19");
	});

	it("long press shows the bonus breakdown and rolls with advantage", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("attack-greataxe-hit"), "longPress");
		const breakdown = screen.getByTestId("attack-greataxe-breakdown");
		expect(within(breakdown).getByText("Strength modifier")).toBeTruthy();
		expect(within(breakdown).getByText("Proficiency: Paladin")).toBeTruthy();
		expect(screen.getByText("ATTACK BONUS · +7")).toBeTruthy();
		rollFaces(20, 4, 15);
		fireEvent.press(screen.getByRole("button", { name: "Roll with Advantage" }));
		expect(screen.getByTestId("attack-greataxe-total")).toHaveTextContent("22");
		expect(lastRoll()).toMatchObject({ advantageState: "advantage", rawD20Rolls: [4, 15] });
	});

	it("taps damage for a normal roll and rolls again", async () => {
		await renderPane();
		rollFaces(12, 11);
		fireEvent.press(screen.getByTestId("attack-greataxe-damage"));
		expect(screen.getByTestId("attack-greataxe-damage-total")).toHaveTextContent("15");
		rollFaces(12, 2);
		fireEvent.press(screen.getByRole("button", { name: "Roll again" }));
		expect(screen.getByTestId("attack-greataxe-damage-total")).toHaveTextContent("6");
	});

	it("long press damage offers crits and changes the crit rule", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("attack-greataxe-damage"), "longPress");
		fireEvent.press(screen.getByTestId("attack-greataxe-crit-rule"));
		expect(screen.getByText("Critical: 12 + 1d12 + 4")).toBeTruthy();
		await act(async () => {
			fireEvent.press(screen.getByTestId("crit-rule-maxPlusRoll"));
		});
		expect(contentDb.updateAppSettings).toHaveBeenCalledWith({ critRule: "maxPlusRoll" });
		expect(useSettingsStore.getState().settings?.critRule).toBe("maxPlusRoll");
	});
});

describe("hit points", () => {
	it("applies damage through the Hit points popup and logs it", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("hp-capsule"));
		fireEvent.press(screen.getByTestId("hp-add-10"));
		fireEvent.press(screen.getByTestId("hp-add-1"));
		expect(screen.getByTestId("hp-preview")).toHaveTextContent("40 → 29");
		await act(async () => {
			fireEvent.press(screen.getByTestId("hp-apply"));
		});
		expect(current().currentHp).toBe(29);
		expect(lastRoll()).toMatchObject({ rollType: "hp", label: "Took 11 damage", context: { before: { currentHp: 40 } } });
		expect(screen.queryByTestId("hp-change")).toBeNull();
	});

	it("halves damage of a resisted type", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("hp-capsule"));
		fireEvent.press(screen.getByTestId("hp-add-10"));
		fireEvent.press(screen.getByTestId("hp-type-fire"));
		expect(screen.getByTestId("hp-resistance-note")).toHaveTextContent("Resistant to fire: halved");
		expect(screen.getByTestId("hp-preview")).toHaveTextContent("40 → 35");
	});

	it("heals to the maximum with Max, and sets temp HP", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("hp-capsule"));
		fireEvent.press(screen.getByTestId("hp-mode-heal"));
		fireEvent.press(screen.getByTestId("hp-add-max"));
		expect(screen.getByTestId("hp-preview")).toHaveTextContent("40 → 52");
		fireEvent.press(screen.getByTestId("hp-mode-temp"));
		fireEvent.press(screen.getByTestId("hp-add-5"));
		await act(async () => {
			fireEvent.press(screen.getByTestId("hp-apply"));
		});
		expect(current().tempHp).toBe(5);
	});

	it("can't apply nothing", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("hp-capsule"));
		expect(screen.getByTestId("hp-apply")).toBeDisabled();
	});

	it("long press shows the maximum's breakdown and sets an override", async () => {
		(charDb.getRollHistory as jest.Mock).mockResolvedValueOnce([
			{ id: "r1", rollType: "hp", label: "Took 12 damage" },
			{ id: "r2", rollType: "attack", label: "Greataxe attack roll" },
		]);
		await renderPane();
		fireEvent(screen.getByTestId("hp-capsule"), "longPress");
		expect(within(screen.getByTestId("hp-max-breakdown")).getByText("Level 1 (Paladin, max, CON +2)")).toBeTruthy();
		expect(await screen.findByText("Took 12 damage")).toBeTruthy();
		expect(screen.queryByText("Greataxe attack roll")).toBeNull();
		fireEvent.press(screen.getByTestId("hp-max-override-plus"));
		await act(async () => {
			fireEvent.press(screen.getByTestId("hp-max-set"));
		});
		expect(current().maxHpOverride).toBe(53);
		expect(screen.getByText("40 / 53 ✎", { includeHiddenElements: true })).toBeTruthy();
	});
});

/** A state at 0 HP, as the store's normalizing leaves it (Unconscious added). */
const atZero = (change: Partial<CharacterState> = {}) =>
	seed({ currentHp: 0, conditions: [{ conditionContentId: "srd-2024_unconscious", source: "0 HP" }], ...change });

describe("death saves", () => {
	it("turns the box into the death-save tracker at 0 HP", async () => {
		atZero({ deathSaveSuccesses: 1, deathSaveFailures: 2 });
		await renderPane();
		expect(screen.getByText("0 / 52 · Unconscious")).toBeTruthy();
		expect(screen.getByLabelText("Successes 1 of 3")).toBeTruthy();
		expect(screen.getByLabelText("Failures 2 of 3")).toBeTruthy();
		expect(screen.queryByTestId("hit-die-d10")).toBeNull();
	});

	it("dropping to 0 adds Unconscious and starts the saves", async () => {
		seed({ currentHp: 5 });
		await renderPane();
		fireEvent.press(screen.getByTestId("hp-capsule"));
		fireEvent.press(screen.getByTestId("hp-add-10"));
		expect(screen.getByTestId("hp-consequence")).toHaveTextContent(/Drops to 0 HP/);
		await act(async () => {
			fireEvent.press(screen.getByTestId("hp-apply"));
		});
		expect(current().currentHp).toBe(0);
		expect(current().conditions.map((c) => c.conditionContentId)).toContain("srd-2024_unconscious");
		expect(screen.getByTestId("death-saves")).toBeTruthy();
		// Undo keeps only what changed: HP, Unconscious; not the inventory.
		expect(lastRoll().context.undoPatch).toMatchObject({ currentHp: 5, conditions: [] });
		expect(lastRoll().context.undoPatch.inventory).toBeUndefined();
	});

	it("rolls a death save: 10 or more is a success, the third makes the character Stable", async () => {
		atZero({ deathSaveSuccesses: 2 });
		await renderPane();
		rollFaces(20, 12);
		await act(async () => {
			fireEvent.press(screen.getByTestId("death-save-roll"));
		});
		expect(screen.getByTestId("death-save-outcome")).toHaveTextContent("Third success: Stable.");
		expect(current().deathSaveSuccesses).toBe(3);
		expect(lastRoll()).toMatchObject({ rollType: "deathSave", grandTotal: 12, context: { result: "stable" } });
		expect(screen.getByTestId("death-save-status", { includeHiddenElements: true })).toHaveTextContent(/Stable/);
	});

	it("rolls a death save with the advantage an effect gives, and names it", async () => {
		atZero();
		const beacon = { kind: "spell" as const, key: "spell:b", name: "Beacon of Hope" };
		useCharacterStore.setState({ resolvedEffects: resolveSourcedEffects([{ effect: { type: "Advantage", id: "a", state: "advantage", roll: "deathSave" }, source: beacon }], 5) });
		await renderPane();
		rollFaces(20, 4, 15);
		await act(async () => void fireEvent.press(screen.getByTestId("death-save-roll")));
		expect(screen.getByTestId("death-save-reason")).toHaveTextContent(/Beacon of Hope/);
		expect(screen.getByTestId("death-save-die-1")).toBeTruthy();
		expect(current()).toMatchObject({ deathSaveSuccesses: 1, deathSaveFailures: 0 });
		expect(lastRoll()).toMatchObject({ grandTotal: 15, advantageState: "advantage" });
	});

	it("takes Exhaustion off the death save", async () => {
		atZero({ exhaustionLevel: 1 });
		await renderPane();
		rollFaces(20, 11);
		await act(async () => {
			fireEvent.press(screen.getByTestId("death-save-roll"));
		});
		expect(screen.getByTestId("death-save-total")).toHaveTextContent("9");
		expect(current().deathSaveFailures).toBe(1);
	});

	it("a natural 20 brings the character back with 1 HP", async () => {
		atZero({ deathSaveFailures: 2 });
		await renderPane();
		rollFaces(20, 20);
		await act(async () => {
			fireEvent.press(screen.getByTestId("death-save-roll"));
		});
		expect(current()).toMatchObject({ currentHp: 1, deathSaveFailures: 0, conditions: [] });
	});

	it("a critical hit at 0 HP adds two failures; the third is death, then Revive", async () => {
		atZero({ deathSaveFailures: 1 });
		await renderPane();
		fireEvent.press(screen.getByTestId("hp-capsule"));
		fireEvent.press(screen.getByTestId("hp-add-1"));
		fireEvent(screen.getByTestId("hp-crit"), "valueChange", true);
		expect(screen.getByTestId("hp-consequence")).toHaveTextContent("This kills the character.");
		await act(async () => {
			fireEvent.press(screen.getByTestId("hp-apply"));
		});
		expect(current().deathSaveFailures).toBe(3);
		expect(lastRoll().label).toBe("Took 1 damage (critical)");
		expect(screen.getByTestId("death-save-status")).toHaveTextContent(/Dead/);
		fireEvent.press(screen.getByTestId("hp-capsule"));
		fireEvent.press(screen.getByTestId("hp-mode-heal"));
		fireEvent.press(screen.getByTestId("hp-add-5"));
		expect(screen.getByTestId("hp-apply")).toBeDisabled();
		fireEvent.press(screen.getByTestId("hp-change-close"));
		await act(async () => {
			fireEvent.press(screen.getByTestId("death-save-revive"));
		});
		expect(current()).toMatchObject({ currentHp: 1, deathSaveFailures: 0 });
	});

	it("hides the Critical hit switch above 0 HP", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("hp-capsule"));
		expect(screen.queryByTestId("hp-crit")).toBeNull();
	});

	it("massive damage kills outright", async () => {
		seed({ currentHp: 10 });
		await renderPane();
		fireEvent.press(screen.getByTestId("hp-capsule"));
		for (let i = 0; i < 7; i++) fireEvent.press(screen.getByTestId("hp-add-10"));
		expect(screen.getByTestId("hp-consequence")).toHaveTextContent("This kills the character.");
		await act(async () => {
			fireEvent.press(screen.getByTestId("hp-apply"));
		});
		expect(current().deathSaveFailures).toBe(3);
	});
});

describe("concentration", () => {
	const concentrating = { concentration: { spellId: "bless", name: "Bless" }, round: 1, initiative: null, actionUsed: false, bonusUsed: false, reactionUsed: false, movementUsed: 0 };

	it("shows the chip in Conditions and drops it with ✕", async () => {
		seed({ combat: concentrating });
		await renderPane();
		expect(screen.getByLabelText("Concentrating on Bless")).toBeTruthy();
		expect(screen.queryByText("No conditions")).toBeNull();
		await act(async () => {
			fireEvent.press(screen.getByTestId("concentration-drop"));
		});
		expect(current().combat.concentration).toBeNull();
		expect(lastRoll()).toMatchObject({ rollType: "concentration", label: "Dropped concentration (Bless)" });
	});

	it("damage opens the Concentration check; a failed save ends it", async () => {
		seed({ combat: concentrating });
		await renderPane();
		fireEvent.press(screen.getByTestId("hp-capsule"));
		fireEvent.press(screen.getByTestId("hp-add-10"));
		fireEvent.press(screen.getByTestId("hp-add-10"));
		fireEvent.press(screen.getByTestId("hp-add-1"));
		expect(screen.getByTestId("hp-consequence")).toHaveTextContent(/Concentration check: DC 10\./);
		await act(async () => {
			fireEvent.press(screen.getByTestId("hp-apply"));
		});
		expect(screen.getByTestId("concentration-check")).toBeTruthy();
		expect(screen.getByTestId("concentration-dc")).toHaveTextContent(/Save DC\s*10/);
		rollFaces(20, 3);
		await act(async () => {
			fireEvent.press(screen.getByRole("button", { name: "Roll save" }));
		});
		expect(screen.getByTestId("concentration-outcome")).toHaveTextContent("Concentration on Bless ends.");
		expect(current().combat.concentration).toBeNull();
	});

	it("rolls the check with advantage on Constitution saves and says so before and after", async () => {
		seed({ combat: concentrating });
		const feat = { kind: "feature" as const, key: "w", name: "War Caster" };
		useCharacterStore.setState({ resolvedEffects: resolveSourcedEffects([{ effect: { type: "Advantage", id: "a", state: "advantage", roll: "save", ability: "CON" }, source: feat }], 5) });
		await renderPane();
		fireEvent.press(screen.getByTestId("hp-capsule"));
		fireEvent.press(screen.getByTestId("hp-add-1"));
		await act(async () => void fireEvent.press(screen.getByTestId("hp-apply")));
		expect(screen.getByTestId("concentration-advantage-note")).toHaveTextContent(/War Caster/);
		rollFaces(20, 3, 16);
		await act(async () => void fireEvent.press(screen.getByRole("button", { name: "Roll save" })));
		expect(screen.getByTestId("concentration-reason")).toHaveTextContent(/War Caster/);
		expect(current().combat.concentration).not.toBeNull();
	});

	it("ends concentration when the save fails by itself, whatever was rolled, and says why", async () => {
		seed({ combat: concentrating });
		const hex = { kind: "condition" as const, key: "condition:dazed", name: "Dazed" };
		useCharacterStore.setState({ resolvedEffects: resolveSourcedEffects([{ effect: { type: "SaveFailure", id: "f", abilities: ["CON"] }, source: hex }], 5) });
		await renderPane();
		fireEvent.press(screen.getByTestId("hp-capsule"));
		fireEvent.press(screen.getByTestId("hp-add-1"));
		await act(async () => void fireEvent.press(screen.getByTestId("hp-apply")));
		rollFaces(20, 19);
		await act(async () => void fireEvent.press(screen.getByRole("button", { name: "Roll save" })));
		expect(screen.getByTestId("concentration-fails")).toHaveTextContent("Fails automatically: Dazed");
		expect(screen.getByTestId("concentration-outcome")).toHaveTextContent("Concentration on Bless ends.");
		expect(current().combat.concentration).toBeNull();
		expect(lastRoll()).toMatchObject({ rollType: "concentration", context: { kept: false, fails: ["Dazed"] } });
	});

	it("opens what gives the save bonus on top of the check, which follows a change made there", async () => {
		const chain = { kind: "item" as const, key: "item:chain-mail", name: "Chain Mail" };
		/**
		 * The character's effects with an item that adds to saves.
		 *
		 * @param amount - What it adds.
		 * @returns The resolved effects.
		 */
		const guarded = (amount: number) => resolveSourcedEffects([{ effect: { type: "FlatBonus", id: "s", target: "savingThrowAll", amount }, source: chain }], 5, {});
		seed({ combat: concentrating });
		useCharacterStore.setState({ resolvedEffects: guarded(1) });
		await renderPane();
		fireEvent.press(screen.getByTestId("hp-capsule"));
		fireEvent.press(screen.getByTestId("hp-add-1"));
		await act(async () => fireEvent.press(screen.getByTestId("hp-apply")));
		/** @returns The check's breakdown, also under another popup. */
		const bonus = () => screen.getByTestId("concentration-bonus", { includeHiddenElements: true });
		expect(bonus()).toHaveTextContent(/\+3/);
		// It reads the character's species first, for the drag limit.
		await act(async () => fireEvent.press(screen.getByLabelText("Chain Mail, +1")));
		expect(screen.getByText("Take off")).toBeTruthy();
		// The check is still there underneath, with the new bonus.
		act(() => useCharacterStore.setState({ resolvedEffects: guarded(4) }));
		expect(bonus()).toHaveTextContent(/\+6/);
	});

	it("opens the check only after the damage is saved, so the save can't undo the damage", async () => {
		seed({ combat: concentrating });
		/** Finishes the save; set when it starts. */
		let finish = () => {};
		(charDb.saveCharacterState as jest.Mock).mockImplementationOnce(() => new Promise<void>((r) => (finish = r)));
		await renderPane();
		fireEvent.press(screen.getByTestId("hp-capsule"));
		fireEvent.press(screen.getByTestId("hp-add-5"));
		await act(async () => {
			fireEvent.press(screen.getByTestId("hp-apply"));
		});
		expect(screen.queryByTestId("concentration-check")).toBeNull();
		await act(async () => finish());
		expect(screen.getByTestId("concentration-check")).toBeTruthy();
		rollFaces(20, 2);
		await act(async () => {
			fireEvent.press(screen.getByRole("button", { name: "Roll save" }));
		});
		expect(current()).toMatchObject({ currentHp: 35 });
		expect(current().combat.concentration).toBeNull();
	});

	it("counts the first class's CON save proficiency", async () => {
		mockClasses["srd-2024_paladin"].savingThrowProficiencies = JSON.stringify(["constitution"]);
		try {
			seed({ combat: concentrating });
			await renderPane();
			fireEvent.press(screen.getByTestId("hp-capsule"));
			fireEvent.press(screen.getByTestId("hp-add-5"));
			await act(async () => {
				fireEvent.press(screen.getByTestId("hp-apply"));
			});
			// CON 14 (+2) and proficiency at level 5 (+3).
			expect(screen.getByTestId("concentration-bonus")).toHaveTextContent(/Total bonus\s*\+5/);
		} finally {
			delete mockClasses["srd-2024_paladin"].savingThrowProficiencies;
		}
	});

	it("a passed save keeps it", async () => {
		seed({ combat: concentrating });
		await renderPane();
		fireEvent.press(screen.getByTestId("hp-capsule"));
		fireEvent.press(screen.getByTestId("hp-add-5"));
		await act(async () => {
			fireEvent.press(screen.getByTestId("hp-apply"));
		});
		rollFaces(20, 15);
		await act(async () => {
			fireEvent.press(screen.getByRole("button", { name: "Roll save" }));
		});
		expect(screen.getByTestId("concentration-outcome")).toHaveTextContent(/holds/);
		expect(current().combat.concentration?.name).toBe("Bless");
	});
});

/**
 * Buttons that open the rest screens, standing in for the ☰ menu.
 *
 * @returns The buttons.
 */
function RestButtons() {
	const popup = usePopup();
	return (
		<>
			<Button label="Short" onPress={() => openRestPopup(popup, RestType.Short)} testID="open-short-rest" />
			<Button label="Long" onPress={() => openRestPopup(popup, RestType.Long)} testID="open-long-rest" />
		</>
	);
}

/**
 * Renders the rest buttons in a popup host.
 */
function renderRest() {
	render(
		<PopupProvider>
			<RestButtons />
		</PopupProvider>,
	);
}

describe("rest screens", () => {
	it("short rest: spends chosen hit dice, recovers short-rest pools, and can roll again", async () => {
		seed({ currentHp: 20, classResources: { channelDivinity: { current: 0, max: 2 }, layOnHands: { current: 5, max: 25 } } });
		renderRest();
		fireEvent.press(screen.getByTestId("open-short-rest"));
		await screen.findByTestId("rest-dice-d10");
		expect(screen.getByTestId("rest-line-resource:channelDivinity")).toHaveTextContent(/0 → 2/);
		expect(screen.queryByTestId("rest-line-resource:layOnHands")).toBeNull();
		fireEvent.press(screen.getByTestId("rest-dice-d10-count-plus"));
		fireEvent.press(screen.getByTestId("rest-dice-d10-count-plus"));
		expect(screen.getByTestId("rest-preview")).toHaveTextContent("Rolls 2d10 + 4. HP 20 / 52 now.");
		rollFaces(10, 3, 5);
		await act(async () => {
			fireEvent.press(screen.getByTestId("rest-confirm"));
		});
		expect(current()).toMatchObject({ currentHp: 32, hitDiceUsed: { d10: 2 } });
		expect(current().classResources.channelDivinity.current).toBe(2);
		expect(screen.getByTestId("rest-result")).toHaveTextContent("Rolled 3 + 5 + 4 → +12 HP. HP 32 / 52.");
		expect(lastRoll()).toMatchObject({ rollType: "rest", label: "Short rest (2d10)", context: { undoPatch: { currentHp: 20, hitDiceUsed: {} } } });
		expect(screen.getByTestId("rest-confirm")).toBeDisabled();
		fireEvent.press(screen.getByTestId("rest-dice-d10-count-plus"));
		rollFaces(10, 4);
		await act(async () => {
			fireEvent.press(screen.getByTestId("rest-confirm"));
		});
		expect(current()).toMatchObject({ currentHp: 38, hitDiceUsed: { d10: 3 } });
	});

	it("a dead character can't short rest", async () => {
		atZero({ deathSaveFailures: 3 });
		renderRest();
		fireEvent.press(screen.getByTestId("open-short-rest"));
		expect(await screen.findByTestId("rest-dead")).toBeTruthy();
		expect(screen.queryByTestId("rest-confirm")).toBeNull();
	});

	it("short rest with nothing to spend or recover says so", async () => {
		seed({ hitDiceUsed: { d10: 5 } });
		renderRest();
		fireEvent.press(screen.getByTestId("open-short-rest"));
		await screen.findByTestId("rest-dice-d10");
		await act(async () => {
			fireEvent.press(screen.getByTestId("rest-confirm"));
		});
		expect(screen.getByTestId("rest-result")).toHaveTextContent("Rested. Nothing else to recover.");
	});

	it("long rest shows every change and applies them", async () => {
		seed({ currentHp: 20, tempHp: 3, exhaustionLevel: 1, hitDiceUsed: { d10: 2 }, deathSaveFailures: 0 });
		renderRest();
		fireEvent.press(screen.getByTestId("open-long-rest"));
		await screen.findByTestId("rest-lines");
		expect(screen.getByTestId("rest-line-hp")).toHaveTextContent(/20 → 52/);
		expect(screen.getByTestId("rest-line-hitDice")).toHaveTextContent(/3 → 5 \(all\)/);
		expect(screen.getByTestId("rest-line-exhaustion")).toHaveTextContent(/1 → 0/);
		await act(async () => {
			fireEvent.press(screen.getByTestId("rest-confirm"));
		});
		expect(current()).toMatchObject({ currentHp: 52, tempHp: 0, hitDiceUsed: {}, exhaustionLevel: 0 });
		expect(lastRoll()).toMatchObject({ rollType: "rest", label: "Long rest" });
		expect(screen.queryByTestId("rest")).toBeNull();
	});

	it("interrupted long rest recovers only what's chosen", async () => {
		seed({ currentHp: 20, hitDiceUsed: { d10: 2 } });
		renderRest();
		fireEvent.press(screen.getByTestId("open-long-rest"));
		await screen.findByTestId("rest-lines");
		fireEvent(screen.getByTestId("rest-interrupted"), "valueChange", true);
		fireEvent(screen.getByTestId("rest-choose-hitDice"), "valueChange", true);
		await act(async () => {
			fireEvent.press(screen.getByTestId("rest-confirm"));
		});
		expect(current()).toMatchObject({ currentHp: 20, hitDiceUsed: {} });
		expect(lastRoll()).toMatchObject({ label: "Long rest (interrupted)", context: { interrupted: true } });
	});

	it("long rest needs at least 1 HP", async () => {
		atZero();
		renderRest();
		fireEvent.press(screen.getByTestId("open-long-rest"));
		expect(await screen.findByTestId("rest-needs-hp")).toHaveTextContent(/needs at least 1 HP/);
		expect(screen.getByTestId("rest-confirm")).toBeDisabled();
	});

	it("says when a long rest has nothing to recover", async () => {
		seed({ currentHp: 52 });
		renderRest();
		fireEvent.press(screen.getByTestId("open-long-rest"));
		expect(await screen.findByTestId("rest-nothing")).toBeTruthy();
	});
});

describe("hit dice", () => {
	it("tapping the die spends one and heals die plus Constitution", async () => {
		await renderPane();
		rollFaces(10, 7);
		await act(async () => {
			fireEvent.press(screen.getByTestId("hit-die-d10"));
		});
		expect(current().currentHp).toBe(49);
		expect(current().hitDiceUsed).toEqual({ d10: 1 });
		expect(screen.getByTestId("hit-dice-result-total")).toHaveTextContent("+9");
		expect(screen.getByTestId("hit-dice-result-summary")).toHaveTextContent("(7) + 2 → HP 49 / 52, 4 hit dice left");
		expect(lastRoll()).toMatchObject({ rollType: "hitDie", grandTotal: 9 });
	});

	it("long press chooses how many, and healing stops at the maximum", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("hit-die-d10"), "longPress");
		fireEvent.press(screen.getByTestId("spend-hit-dice-count-plus"));
		expect(screen.getByText(/Rolls 2d10 \+ 4/)).toBeTruthy();
		rollFaces(10, 6, 8);
		await act(async () => {
			fireEvent.press(screen.getByRole("button", { name: "Roll & heal" }));
		});
		expect(current().currentHp).toBe(52);
		expect(current().hitDiceUsed).toEqual({ d10: 2 });
		// Constitution counts per die, so Roll history adds up.
		expect(lastRoll().modifiers).toEqual([{ label: "Constitution (+2 × 2 dice)", amount: 4 }]);
	});

	it("does nothing on tap when none are left, and explains on long press", async () => {
		seed({ hitDiceUsed: { d10: 5 } });
		await renderPane();
		fireEvent.press(screen.getByTestId("hit-die-d10"));
		expect(charDb.saveCharacterState).not.toHaveBeenCalled();
		fireEvent(screen.getByTestId("hit-die-d10"), "longPress");
		expect(screen.getByText("PALADIN · NONE LEFT")).toBeTruthy();
	});
});

describe("conditions and exhaustion", () => {
	it("adds a condition from the picker, shows its rules, and removes it", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("conditions-add"));
		expect(screen.queryByTestId("condition-pick-exhaustion")).toBeNull();
		await act(async () => {
			fireEvent.press(screen.getByTestId("condition-pick-poisoned"));
		});
		expect(current().conditions).toEqual([{ conditionContentId: "srd-2024_poisoned" }]);

		fireEvent(screen.getByTestId("condition-poisoned"), "longPress");
		expect(screen.getByText("You have Disadvantage on attack rolls and ability checks.")).toBeTruthy();
		fireEvent.press(screen.getByTestId("condition-rules-close"));

		fireEvent.press(screen.getByTestId("condition-poisoned"));
		await act(async () => {
			fireEvent.press(screen.getByRole("button", { name: "Remove" }));
		});
		expect(current().conditions).toEqual([]);
	});

	it("offers the player's own conditions whatever their name, and not the deleted ones", () => {
		/**
		 * A condition row with only what the picker reads: no text or other columns, so it can't be saved.
		 *
		 * @param id - Its id.
		 * @param sourceId - Its source.
		 * @param name - Its name.
		 * @param deletedAt - When it was deleted, or null.
		 * @returns The partial row.
		 */
		const row = (id: string, sourceId: string, name: string, deletedAt: number | null = null) => ({ id, sourceId, name, deletedAt }) as ContentCondition;
		const rows = [row("srd_poisoned", "srd2014", "Poisoned"), row("srd-2024_poisoned", "srd2024", "Poisoned"), row("homebrew_1", "homebrew", "Poisoned"), row("homebrew_2", "homebrew", "Gone", 5)];
		expect(pickerConditions(rows).map((c) => c.id)).toEqual(["srd-2024_poisoned", "homebrew_1"]);
	});

	it("tells the player's own condition from the rules' with the same name", async () => {
		jest.mocked(contentDb.getAll).mockImplementation((async (table: string) => (table === "contentConditions" ? [...mockConditions, { id: "homebrew_1", sourceId: "homebrew", name: "Poisoned", description: "Worse." }] : [])) as never);
		await renderPane();
		fireEvent.press(screen.getByTestId("conditions-add"));
		expect(screen.getByTestId("condition-pick-poisoned")).toHaveTextContent("Poisoned");
		expect(screen.getByTestId("condition-pick-1")).toHaveTextContent("Poisoned · Homebrew");
		jest.mocked(contentDb.getAll).mockImplementation((async (table: string) => (table === "contentConditions" ? mockConditions : [])) as never);
	});

	it("names a deleted condition that another one brings", async () => {
		seed({ conditions: [{ conditionContentId: "homebrew_1" }] });
		const own = { sourceId: "homebrew", featureIds: "[]", extraData: null };
		useCharacterStore.setState({
			activeConditionRows: { homebrew_1: { ...own, id: "homebrew_1", name: "Jinxed", description: "You have the Hexed condition." }, homebrew_2: { ...own, id: "homebrew_2", name: "Hexed", description: null, deletedAt: 5 } },
		});
		await renderPane();
		fireEvent(screen.getByTestId("condition-1"), "longPress");
		expect(screen.getByText("Hexed, which this brings, was deleted from the Compendium. It still works here.")).toBeTruthy();
		await act(async () => void fireEvent.press(screen.getByTestId("deleted-note-put-back")));
		expect(mockPutBack).toHaveBeenLastCalledWith("condition", "homebrew_2");
	});

	it("says when a condition was deleted from the Compendium, and puts it back", async () => {
		seed({ conditions: [{ conditionContentId: "homebrew_1" }] });
		const hexed = { id: "homebrew_1", sourceId: "homebrew", name: "Hexed", featureIds: "[]", description: "Bad luck.", extraData: null };
		useCharacterStore.setState({ activeConditionRows: { homebrew_1: { ...hexed, deletedAt: 5 } } });
		await renderPane();
		fireEvent(screen.getByTestId("condition-1"), "longPress");
		expect(screen.getByText("Deleted from the Compendium. It still works here.")).toBeTruthy();
		mockPutBack.mockRejectedValueOnce(new Error("locked"));
		await act(async () => void fireEvent.press(screen.getByTestId("deleted-note-put-back")));
		expect(screen.getByTestId("deleted-note-failed")).toBeTruthy();
		await act(async () => void fireEvent.press(screen.getByTestId("deleted-note-put-back")));
		expect(mockPutBack).toHaveBeenLastCalledWith("condition", "homebrew_1");
		expect(screen.queryByTestId("deleted-note-failed")).toBeNull();
		// The row is read again after that, and the note goes.
		act(() => useCharacterStore.setState({ activeConditionRows: { homebrew_1: { ...hexed, deletedAt: null } } }));
		expect(screen.queryByTestId("deleted-note")).toBeNull();
		expect(screen.getByText("Bad luck.")).toBeTruthy();
	});

	it("switches one effect of a condition off on its card, and the rolls follow", async () => {
		seed({ conditions: [{ conditionContentId: "srd-2024_poisoned" }] });
		await renderPane();
		fireEvent(screen.getByTestId("condition-poisoned"), "longPress");
		expect(within(screen.getByTestId("condition-rules")).getByText("Disadvantage on attack rolls")).toBeTruthy();
		await act(async () => void fireEvent(screen.getByTestId("feature-effect-0"), "valueChange", false));
		fireEvent.press(screen.getByTestId("condition-rules-close"));
		rollFaces(20, 14);
		fireEvent.press(screen.getByTestId("attack-greataxe-hit"));
		expect(screen.queryByTestId("attack-greataxe-reason")).toBeNull();
		expect(screen.getByTestId("attack-greataxe-total")).toHaveTextContent("21");
		// The condition itself stays.
		expect(current().conditions).toHaveLength(1);
	});

	it("lists attacks against the character under the stats, and opens the condition behind them", async () => {
		seed({ conditions: [{ conditionContentId: "srd-2024_restrained" }] });
		await renderPane();
		expect(screen.getByLabelText("Attacks against you: Advantage (Restrained)")).toBeTruthy();
		expect(screen.getByTestId("stat-speed-value")).toHaveTextContent(/^0/);
		fireEvent.press(screen.getByTestId("trait-attacksAgainst"));
		fireEvent.press(screen.getByLabelText("Advantage, Restrained"));
		expect(screen.queryByTestId("trait-sources")).toBeNull();
		expect(screen.getByTestId("condition-rules")).toBeTruthy();
	});

	it("lists the conditions also when every content source is switched off", async () => {
		seed({}, { contentSources: { srd: false, open5e: false, homebrew: false, legacy2014: false } });
		await renderPane();
		fireEvent.press(screen.getByTestId("conditions-add"));
		await act(async () => {
			fireEvent.press(screen.getByTestId("condition-pick-poisoned"));
		});
		expect(current().conditions).toEqual([{ conditionContentId: "srd-2024_poisoned" }]);
	});

	it("sets Exhaustion from the capsule, slowing Speed", async () => {
		await renderPane();
		await act(async () => {
			fireEvent.press(screen.getByTestId("exhaustion-2"));
		});
		expect(current().exhaustionLevel).toBe(2);
		expect(screen.getByTestId("stat-speed-value")).toHaveTextContent("20 ft");
		await act(async () => {
			fireEvent.press(screen.getByTestId("exhaustion-2"));
		});
		expect(current().exhaustionLevel).toBe(1);
		fireEvent(screen.getByTestId("exhaustion-1"), "longPress");
		expect(screen.getByText(/−2 to d20 Tests and −5 ft Speed/)).toBeTruthy();
	});
});

describe("core stats", () => {
	it("shows climb and swim speeds together, and each one on a long press", async () => {
		/**
		 * A speed that's the same as walking.
		 *
		 * @param mode - The kind of movement.
		 * @returns The effect.
		 */
		const equal = (mode: "climb" | "swim") => ({ type: "SpeedModifier" as const, id: mode, mode, amount: 0, operation: "set" as const, equalsWalk: true });
		useCharacterStore.setState({ resolvedEffects: resolveMechanicalEffects([equal("climb"), equal("swim")], 5) });
		await renderPane();
		expect(screen.getByText("[climb, swim 30 ft]")).toBeTruthy();
		expect(screen.getByLabelText("Speed 30 feet, climb 30 feet, swim 30 feet")).toBeTruthy();
		fireEvent(screen.getByTestId("stat-speed"), "longPress");
		expect(screen.getByText(/Your climb speed is 30 ft\. Your swim speed is 30 ft\./)).toBeTruthy();
	});

	it("lists what gives a speed besides walking, and opens it", async () => {
		const chain = { kind: "item" as const, key: "item:chain-mail", name: "Chain Mail" };
		const fly = { type: "SpeedModifier" as const, id: "f", mode: "fly" as const, amount: 60, operation: "set" as const };
		useCharacterStore.setState({ resolvedEffects: resolveSourcedEffects([{ effect: fly, source: chain }], 5, {}) });
		await renderPane();
		fireEvent(screen.getByTestId("stat-speed"), "longPress");
		fireEvent.press(screen.getByLabelText("Fly speed, Chain Mail"));
		expect(screen.getByText("Take off")).toBeTruthy();
	});

	it("long press explains Armor Class", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("stat-armorClass"), "longPress");
		expect(within(screen.getByTestId("stat-breakdown")).getByText("Chain Mail ›")).toBeTruthy();
	});

	it("opens worn armor's actions from its Armor Class line", async () => {
		await renderPane();
		fireEvent(screen.getByTestId("stat-armorClass"), "longPress");
		fireEvent.press(screen.getByLabelText("Chain Mail, 16"));
		expect(screen.queryByTestId("stat-explain")).toBeNull();
		expect(screen.getByText("Take off")).toBeTruthy();
	});

	it("lists resistances and senses under the stats, and opens what gives them", async () => {
		const poison = { type: "DamageResistance" as const, id: "p", damageTypes: ["poison"], level: "resistance" as const };
		const sight = { type: "SenseGrant" as const, id: "d", sense: "darkvision" as const, range: 60, operation: "max" as const };
		const chain = { kind: "item" as const, key: "item:chain-mail", name: "Chain Mail" };
		useCharacterStore.setState({ resolvedEffects: resolveSourcedEffects([{ effect: poison, source: chain }, { effect: sight, source: null }], 5, {}) });
		await renderPane();
		expect(screen.getByLabelText("Resistances: Poison")).toBeTruthy();
		expect(screen.getByLabelText("Senses: Darkvision 60 ft")).toBeTruthy();
		expect(screen.queryByTestId("trait-immunity")).toBeNull();
		fireEvent.press(screen.getByTestId("trait-resistance"));
		expect(screen.getByTestId("trait-sources")).toBeTruthy();
		fireEvent.press(screen.getByLabelText("Poison, Chain Mail"));
		expect(screen.queryByTestId("trait-sources")).toBeNull();
		expect(screen.getByText("Take off")).toBeTruthy();
	});

	it("has no lines under the stats without resistances or senses", async () => {
		useCharacterStore.setState({ resolvedEffects: resolveMechanicalEffects([], 5) });
		await renderPane();
		expect(screen.queryByTestId("trait-lines")).toBeNull();
	});

	it("tapping Initiative rolls it", async () => {
		await renderPane();
		rollFaces(20, 12);
		fireEvent.press(screen.getByTestId("stat-initiative"));
		expect(screen.getByTestId("initiative-total")).toHaveTextContent("12");
		expect(lastRoll()).toMatchObject({ rollType: "initiative" });
	});

	it("tapping Inspiration toggles it", async () => {
		await renderPane();
		await act(async () => {
			fireEvent.press(screen.getByTestId("stat-inspiration"));
		});
		expect(current().inspiration).toBe(true);
		expect(screen.getByLabelText("Inspiration, on")).toBeTruthy();
	});
});

describe("resources", () => {
	it("spends a pip and sets a big pool by hand", async () => {
		await renderPane();
		await act(async () => {
			fireEvent.press(screen.getByTestId("resource-channelDivinity-1"));
		});
		expect(current().classResources.channelDivinity.current).toBe(1);

		fireEvent.press(screen.getByRole("button", { name: "Set" }));
		fireEvent.press(screen.getByTestId("resource-set-value-minus"));
		await act(async () => {
			fireEvent.press(within(screen.getByTestId("resource-set")).getByRole("button", { name: "Set" }));
		});
		expect(current().classResources.layOnHands).toEqual({ current: 24, max: 25 });
	});
});

describe("weapon sets", () => {
	const loadouts: Loadout[] = [
		{ id: "axe", name: "Big axe", equippedItemIds: ["greataxe"] },
		{ id: "board", name: "Sword and board", equippedItemIds: ["longsword", "shield"] },
	];

	it("gives every weapon in a set its own attack", async () => {
		seed({
			loadouts: [{ id: "two", name: "Two weapons", equippedItemIds: ["greataxe", "longsword"] }],
			inventory: [inv("greataxe"), inv("longsword")],
		});
		await renderPane();
		expect(screen.getByLabelText("Greataxe attack, +7")).toBeTruthy();
		expect(screen.getByLabelText("Longsword attack, +7")).toBeTruthy();
		expect(screen.getAllByText("TWO WEAPONS · EQUIPPED")).toHaveLength(2);
	});

	it("puts the equipped set first and equips a dimmed set after asking", async () => {
		seed({ loadouts, inventory: [inv("greataxe"), inv("longsword", false), inv("shield", false), inv("chain-mail")] });
		await renderPane();
		expect(screen.getByText("BIG AXE · EQUIPPED")).toBeTruthy();
		expect(screen.getByText("Longsword + Shield")).toBeTruthy();
		fireEvent.press(screen.getByTestId("set-board"));
		expect(screen.getByText("Unequips Big axe: Greataxe")).toBeTruthy();
		await act(async () => {
			fireEvent.press(screen.getByRole("button", { name: "Equip" }));
		});
		const equipped = current()
			.inventory.filter((e) => e.equipped)
			.map((e) => e.id);
		expect(equipped).toEqual(["longsword", "shield", "chain-mail"]);
		expect(screen.getByText("SWORD AND BOARD · EQUIPPED")).toBeTruthy();
	});
});
