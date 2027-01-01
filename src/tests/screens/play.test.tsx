/**
 * Component tests for turn-by-turn play (Phase 9.7b): the combat bar (start,
 * action chips, movement, End turn with expiring conditions, Leave combat),
 * the dice roller (counts, modifier, advantage, presets) and Roll history
 * (filters, Undo stepping back). Character and content tables are mocked;
 * the stores are real.
 */

import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { PopupProvider } from "../../components/ui/Popup";
import { Button, usePopup } from "../../components/ui";
import { CombatBar, useCombatControls } from "../../components/play/CombatBar";
import { openDiceRoller } from "../../components/play/diceRoller";
import { recordStateChange } from "../../components/character/stateHistory";
import { openRollHistory, rollDetail } from "../../components/play/rollHistory";
import { useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import { resolveMechanicalEffects, resolveSourcedEffects } from "../../engine/mechanicalEffects";
import { EMPTY_COMBAT } from "../../engine/vitals";
import type { AppSettings, CharacterState, RollHistoryEntry } from "../../types/character";
import * as charDb from "../../db/characterDb";

jest.mock("../../db/characterDb", () => ({
	saveCharacterState: jest.fn(async () => {}),
	saveCharacterSettings: jest.fn(async () => {}),
	addRollHistoryEntry: jest.fn(async () => "roll-id"),
	getRollHistory: jest.fn(async () => []),
	deleteRollHistoryEntry: jest.fn(async () => {}),
}));

jest.mock("../../data/levelUp", () => ({
	latestUndoableLevelUp: jest.fn(async () => null),
	undoLevelUp: jest.fn(async () => true),
}));

jest.mock("../../data/openChoices", () => ({
	latestUndoableChoice: jest.fn(async () => null),
	undoOpenChoice: jest.fn(async () => true),
}));

jest.mock("../../db/contentDb", () => ({
	getById: jest.fn(async (table: string, id: string) => {
		if (table === "contentClasses" && id === "srd-2024_paladin") return { id, name: "Paladin", hitDie: 10, savingThrowProficiencies: "[]" };
		if (table === "contentRaces" && id === "srd-2024_human") return { id, name: "Human", speed: 30 };
		return null;
	}),
	getAll: jest.fn(async (table: string) => (table === "contentConditions" ? [{ id: "srd-2024_prone", name: "Prone", description: "" }] : [])),
}));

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
		inventory: [],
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
		combat: EMPTY_COMBAT,
		...change,
	};
}

/**
 * Puts a level 5 Paladin (DEX 12, human, speed 30) in the stores.
 *
 * @param change - State fields to override.
 */
function seed(change: Partial<CharacterState> = {}) {
	useCharacterStore.setState({
		activeCharacterId: "c1",
		activeCharacter: { id: "c1", name: "Drake", raceId: "srd-2024_human", baseAbilityScores: { STR: 16, DEX: 12, CON: 14, INT: 8, WIS: 10, CHA: 16 } } as never,
		activeState: makeState(change),
		activeClasses: [{ id: "k1", characterId: "c1", classId: "srd-2024_paladin", subclassId: null, level: 5, order: 0 }],
		resolvedEffects: resolveMechanicalEffects([], 5),
		effectiveScores: { STR: 16, DEX: 12, CON: 14, INT: 8, WIS: 10, CHA: 16 },
		computedMaxHp: 44,
		characterLevel: 5,
		activeSettings: {},
	});
	useSettingsStore.setState({ settings: { fastRollAutoAdvantage: true, hapticsOnLongPress: false, overCapacityRule: true } as AppSettings });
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

/** The current character state in the store. */
const current = () => useCharacterStore.getState().activeState!;

/** The last Roll history entry written. */
const lastRoll = () => (charDb.addRollHistoryEntry as jest.Mock).mock.calls.at(-1)[0];

/**
 * The combat bar with a Start button standing in for ☰ → In combat, plus buttons for the
 * dice roller and Roll history.
 *
 * @param props.compact - Phone layout.
 * @returns The harness.
 */
function Harness({ compact = false }: { compact?: boolean }) {
	const popup = usePopup();
	const controls = useCombatControls();
	return (
		<>
			<Button label="Start" onPress={controls.start} testID="start-combat" />
			<Button label="Dice" onPress={() => openDiceRoller(popup)} testID="open-dice" />
			<Button label="History" onPress={() => openRollHistory(popup)} testID="open-history" />
			<CombatBar controls={controls} compact={compact} popup={popup} />
		</>
	);
}

/**
 * Renders the harness in a popup host and lets content load.
 *
 * @param compact - Phone layout.
 */
async function renderHarness(compact = false) {
	render(
		<PopupProvider>
			<Harness compact={compact} />
		</PopupProvider>,
	);
	await act(async () => {});
}

beforeEach(() => {
	jest.clearAllMocks();
	seed();
});

afterEach(() => jest.restoreAllMocks());

describe("combat bar", () => {
	it("shows nothing out of combat; starting rolls initiative and begins round 1", async () => {
		await renderHarness();
		expect(screen.queryByTestId("combat-bar")).toBeNull();
		rollFaces(20, 14);
		await act(async () => {
			fireEvent.press(screen.getByTestId("start-combat"));
		});
		expect(current()).toMatchObject({ inCombat: true, combat: { round: 1, initiative: 15 } });
		expect(lastRoll()).toMatchObject({ rollType: "initiative", grandTotal: 15 });
		fireEvent.press(screen.getByTestId("combat-initiative-roll-result-close"));
		expect(screen.getByTestId("combat-round")).toHaveTextContent("Round 1");
		expect(screen.getByLabelText("Initiative 15, roll again")).toBeTruthy();
	});

	it("changes the Initiative when a situation is added to the roll, and nothing else", async () => {
		const gift = { kind: "feature" as const, key: "g", name: "Forest Born" };
		useCharacterStore.setState({ resolvedEffects: resolveSourcedEffects([{ effect: { type: "Advantage", id: "a", state: "advantage", roll: "initiative", when: "in a forest" }, source: gift }], 5) });
		await renderHarness();
		rollFaces(20, 4, 17);
		await act(async () => void fireEvent.press(screen.getByTestId("start-combat")));
		expect(current().combat!.initiative).toBe(5);
		await act(async () => void fireEvent.press(screen.getByRole("button", { name: "In a forest: Advantage" })));
		expect(current()).toMatchObject({ inCombat: true, combat: { round: 1, initiative: 18 } });
	});

	it("takes Exhaustion off the Initiative it rolls, but not off one set by hand", async () => {
		/**
		 * Starts combat with a 14 on the die and two levels of Exhaustion.
		 *
		 * @param byHand - The numbers set by hand.
		 * @returns The Initiative rolled.
		 */
		const start = async (byHand: Record<string, number>) => {
			// The button uses the numbers it was drawn with, so the new ones are drawn first.
			act(() => {
				seed({ exhaustionLevel: 2, numberOverrides: byHand });
				useCharacterStore.setState({ resolvedEffects: resolveMechanicalEffects([], 5, byHand) });
			});
			rollFaces(20, 14);
			await act(async () => void fireEvent.press(screen.getByTestId("start-combat")));
			fireEvent.press(screen.getByTestId("combat-initiative-roll-result-close"));
			return current().combat!.initiative;
		};
		await renderHarness();
		expect(await start({})).toBe(11);
		expect(await start({ initiative: 6 })).toBe(20);
	});

	it("marks actions used, spends movement, and End turn resets them", async () => {
		seed({ inCombat: true, combat: { ...EMPTY_COMBAT, initiative: 12 } });
		await renderHarness();
		await act(async () => {
			fireEvent.press(screen.getByTestId("combat-action"));
		});
		expect(current().combat.actionUsed).toBe(true);
		await act(async () => {
			fireEvent.press(screen.getByTestId("combat-move-minus"));
			fireEvent.press(screen.getByTestId("combat-move-minus"));
		});
		expect(screen.getByTestId("combat-movement-left")).toHaveTextContent("20 / 30 ft");
		await act(async () => {
			fireEvent.press(screen.getByTestId("combat-move-plus"));
		});
		expect(screen.getByTestId("combat-movement-left")).toHaveTextContent("25 / 30 ft");
		await act(async () => {
			fireEvent.press(screen.getByTestId("combat-end-turn"));
		});
		expect(current().combat).toMatchObject({ round: 2, actionUsed: false, movementUsed: 0 });
		expect(screen.queryByTestId("combat-expired")).toBeNull();
	});

	it("End turn names conditions whose rounds ran out", async () => {
		seed({ inCombat: true, conditions: [{ conditionContentId: "srd-2024_prone", duration: { amount: 1, unit: "rounds" } }] });
		await renderHarness();
		await act(async () => {
			fireEvent.press(screen.getByTestId("combat-end-turn"));
		});
		expect(screen.getByTestId("combat-expired")).toBeTruthy();
		expect(screen.getByText("Prone ended.")).toBeTruthy();
		expect(current().conditions).toEqual([]);
	});

	it("shows concentration with ✕, and Leave combat keeps it", async () => {
		seed({ inCombat: true, combat: { ...EMPTY_COMBAT, round: 3, concentration: { spellId: "bless", name: "Bless" } } });
		await renderHarness(true);
		expect(within(screen.getByTestId("combat-bar")).getByLabelText("Concentrating on Bless")).toBeTruthy();
		await act(async () => {
			fireEvent.press(screen.getByTestId("combat-leave"));
		});
		expect(current().inCombat).toBe(false);
		expect(current().combat.concentration?.name).toBe("Bless");
		expect(screen.queryByTestId("combat-bar")).toBeNull();
	});
});

describe("dice roller", () => {
	it("builds the expression from taps, long presses and the modifier, then rolls", async () => {
		await renderHarness();
		fireEvent.press(screen.getByTestId("open-dice"));
		expect(screen.getByTestId("dice-roll")).toBeDisabled();
		fireEvent.press(screen.getByTestId("dice-d6"));
		fireEvent.press(screen.getByTestId("dice-d6"));
		fireEvent.press(screen.getByTestId("dice-d8"));
		fireEvent(screen.getByTestId("dice-d6"), "longPress");
		fireEvent.press(screen.getByTestId("dice-modifier-plus"));
		fireEvent.press(screen.getByTestId("dice-modifier-plus"));
		expect(screen.getByTestId("dice-expression")).toHaveTextContent("1d6 + 1d8 + 2");
		expect(screen.getByLabelText("d8, 1 chosen")).toBeTruthy();
		rollFaces(6, 4);
		rollFaces(8, 7);
		await act(async () => {
			fireEvent.press(screen.getByTestId("dice-roll"));
		});
		expect(screen.getByTestId("dice-result-total")).toHaveTextContent("13");
		expect(lastRoll()).toMatchObject({ rollType: "free", label: "Free roll: 1d6 + 1d8 + 2", grandTotal: 13 });
		// Roll again replaces the result, so Done goes straight back to the roller.
		rollFaces(6, 1);
		rollFaces(8, 1);
		await act(async () => {
			fireEvent.press(screen.getByRole("button", { name: "Roll again" }));
		});
		expect(screen.getAllByTestId("dice-result-total")).toHaveLength(1);
		expect(screen.getByTestId("dice-result-total")).toHaveTextContent("4");
		fireEvent.press(screen.getByRole("button", { name: "Done" }));
		expect(screen.queryByTestId("dice-result-total")).toBeNull();
		expect(screen.getByTestId("dice-expression")).toHaveTextContent("1d6 + 1d8 + 2");
	});

	it("rolls d20s with advantage and Clear empties it", async () => {
		await renderHarness();
		fireEvent.press(screen.getByTestId("open-dice"));
		fireEvent.press(screen.getByTestId("dice-d20"));
		fireEvent.press(screen.getByTestId("dice-advantage-advantage"));
		rollFaces(20, 4, 17);
		await act(async () => {
			fireEvent.press(screen.getByTestId("dice-roll"));
		});
		expect(screen.getByTestId("dice-result-total")).toHaveTextContent("17");
		expect(lastRoll()).toMatchObject({ advantageState: "advantage", rawD20Rolls: [4, 17] });
		fireEvent.press(screen.getByTestId("dice-result-close"));
		fireEvent.press(screen.getByTestId("dice-clear"));
		expect(screen.getByTestId("dice-expression")).toHaveTextContent("Tap a die to add it");
	});

	it("saves a preset, rolls it from its chip, and deletes it with a long press", async () => {
		await renderHarness();
		fireEvent.press(screen.getByTestId("open-dice"));
		fireEvent.press(screen.getByTestId("dice-d6"));
		fireEvent.press(screen.getByTestId("dice-d6"));
		fireEvent.press(screen.getByTestId("dice-d6"));
		fireEvent.press(screen.getByTestId("dice-save-preset"));
		expect(screen.getByTestId("dice-preset-confirm")).toBeDisabled();
		fireEvent.changeText(screen.getByTestId("dice-preset-name"), " Sneak attack ");
		await act(async () => {
			fireEvent.press(screen.getByTestId("dice-preset-confirm"));
		});
		expect(charDb.saveCharacterSettings).toHaveBeenCalledWith("c1", {
			dicePresets: [{ name: "Sneak attack", counts: { 6: 3 }, modifier: 0, advantage: null }],
		});
		const chip = screen.getByTestId("dice-preset-0");
		expect(chip).toHaveTextContent("Sneak attack 3d6");
		rollFaces(6, 1, 2, 3);
		await act(async () => {
			fireEvent.press(chip);
		});
		expect(lastRoll()).toMatchObject({ label: "Sneak attack: 3d6", grandTotal: 6 });
		fireEvent.press(screen.getByTestId("dice-result-close"));
		fireEvent(screen.getByTestId("dice-preset-0"), "longPress");
		await act(async () => {
			fireEvent.press(screen.getByRole("button", { name: "Delete" }));
		});
		expect(useCharacterStore.getState().activeSettings.dicePresets).toEqual([]);
		expect(screen.queryByTestId("dice-preset-0")).toBeNull();
	});
});

/**
 * Makes a Roll history entry.
 *
 * @param id - Its id.
 * @param rollType - Its type.
 * @param label - Its label.
 * @param extra - Other fields.
 * @returns The entry.
 */
function entry(id: string, rollType: string, label: string, extra: Partial<RollHistoryEntry> = {}): RollHistoryEntry {
	return {
		id,
		characterId: "c1",
		createdAt: new Date(2026, 11, 19, 9, 42).getTime(),
		rollType,
		label,
		components: [],
		grandTotal: null,
		advantageState: null,
		rawD20Rolls: null,
		modifiers: null,
		context: null,
		...extra,
	};
}

describe("roll history", () => {
	it("logs the maximum with HP changes only", async () => {
		useCharacterStore.setState({ activeCharacterId: "c1", computedMaxHp: 52 });
		const entry = { rollType: "healing" as const, label: "Healed", components: [], grandTotal: null, advantageState: null, rawD20Rolls: null, modifiers: null };
		/** @returns The context of every entry written so far. */
		const contexts = () => jest.mocked(charDb.addRollHistoryEntry).mock.calls.map(([e]) => e.context);
		jest.mocked(charDb.addRollHistoryEntry).mockClear();
		await recordStateChange(entry, makeState(), makeState({ currentHp: 45 }));
		await recordStateChange(entry, makeState({ maxHpOverride: 50 }), makeState({ maxHpOverride: 50, currentHp: 45 }));
		await recordStateChange(entry, makeState(), makeState({ tempHp: 5 }));
		expect(contexts()).toEqual([
			{ undoPatch: { currentHp: 40 }, maxHp: { computed: 52, byHand: null } },
			{ undoPatch: { currentHp: 40 }, maxHp: { computed: 52, byHand: 50 } },
			{ undoPatch: { tempHp: 0 } },
		]);
	});

	it("shows each damage type's total for a roll of several types", () => {
		const entry = {
			rollType: "damage",
			components: [
				{ label: "Rend (slashing)", formula: "2d4 + 4 slashing", rolls: [3, 2], subtotal: 9 },
				{ label: "Rend (acid)", formula: "1d6 acid", rolls: [4], subtotal: 4 },
			],
			modifiers: [{ label: "Damage bonus", amount: 4 }],
			advantageState: null,
			context: { crit: null, parts: [{ damageType: "slashing", total: 9 }, { damageType: "acid", total: 4 }] },
		} as unknown as RollHistoryEntry;
		expect(rollDetail(entry)).toBe("2d4 (3, 2) + 1d6 (4) + 4 · 9 slashing + 4 acid");
		const favored = { ...entry, context: { crit: null, parts: [{ damageType: "slashing", total: 9 }, { damageType: "radiant", total: 4, from: "Divine Favor" }] } };
		expect(rollDetail(favored)).toContain("9 slashing + 4 radiant (Divine Favor)");
	});

	const attack = entry("r1", "attack", "Greataxe attack roll", {
		components: [{ label: "d20", formula: "1d20", rolls: [9], subtotal: 9 }],
		modifiers: [{ label: "STR", amount: 3 }],
		grandTotal: 12,
	});
	const damage = entry("r2", "hp", "Took 12 damage", {
		grandTotal: -12,
		context: { before: { currentHp: 40 }, after: { currentHp: 28 }, undoPatch: { currentHp: 40 } },
	});
	const potion = entry("r3", "healing", "Drink: Potion", { context: { undoPatch: { currentHp: 20 } } });

	it("lists rolls with their dice, and filters by kind", async () => {
		(charDb.getRollHistory as jest.Mock).mockResolvedValue([attack, damage]);
		await renderHarness();
		await act(async () => {
			fireEvent.press(screen.getByTestId("open-history"));
		});
		expect(screen.getByText("Greataxe attack roll")).toBeTruthy();
		expect(screen.getByText("1d20 (9) + 3")).toBeTruthy();
		expect(screen.getByText("HP 40 → 28")).toBeTruthy();
		expect(screen.getAllByText("9:42")).toHaveLength(2);
		fireEvent.press(screen.getByTestId("roll-filter-hp"));
		expect(screen.queryByText("Greataxe attack roll")).toBeNull();
		expect(screen.getByText("Took 12 damage")).toBeTruthy();
		fireEvent.press(screen.getByTestId("roll-filter-saves"));
		expect(screen.getByTestId("roll-history-empty")).toHaveTextContent("No rolls of this kind yet.");
	});

	it("undoes the latest HP change, then steps back to the one before", async () => {
		seed({ currentHp: 28 });
		const history = jest.fn<Promise<RollHistoryEntry[]>, []>().mockResolvedValue([attack, damage, potion]);
		(charDb.getRollHistory as jest.Mock).mockImplementation(history);
		await renderHarness();
		await act(async () => {
			fireEvent.press(screen.getByTestId("open-history"));
		});
		// It names what it does, since not every change it undoes is to HP.
		expect(screen.getByTestId("roll-undo")).toHaveTextContent("Undo last change");
		fireEvent.press(screen.getByTestId("roll-undo"));
		expect(screen.getByTestId("roll-undo-fields")).toHaveTextContent("Puts back HP as it was before “Took 12 damage”.");
		history.mockResolvedValue([attack, potion]);
		await act(async () => {
			fireEvent.press(screen.getByRole("button", { name: "Undo" }));
		});
		expect(current().currentHp).toBe(40);
		expect(charDb.deleteRollHistoryEntry).toHaveBeenCalledWith("r2");
		expect(screen.queryByText("Took 12 damage")).toBeNull();
		fireEvent.press(screen.getByTestId("roll-undo"));
		expect(screen.getByTestId("roll-undo-fields")).toHaveTextContent(/“Drink: Potion”/);
	});

	it("shows a damage modifier once, though the formula includes it", async () => {
		const hit = entry("r4", "damage", "Longsword damage", {
			components: [{ label: "Longsword", formula: "1d8 + 3", rolls: [4], subtotal: 4 }],
			modifiers: [{ label: "STR", amount: 3 }],
			grandTotal: 7,
		});
		(charDb.getRollHistory as jest.Mock).mockResolvedValue([hit]);
		await renderHarness();
		await act(async () => {
			fireEvent.press(screen.getByTestId("open-history"));
		});
		expect(screen.getByText("1d8 (4) + 3")).toBeTruthy();
	});

	it("shows which d20 counted on rolls with advantage or disadvantage", async () => {
		const save = entry("r6", "savingThrow", "Dexterity saving throw", {
			components: [{ label: "d20", formula: "2d20", rolls: [4, 18], subtotal: 18 }],
			modifiers: [{ label: "DEX", amount: 3 }],
			grandTotal: 21,
			advantageState: "advantage",
		});
		const free = entry("r7", "free", "Free roll: 2d20", {
			components: [{ label: "d20", formula: "2d20", rolls: [7, 2, 11, 15], subtotal: 13 }],
			grandTotal: 13,
			advantageState: "disadvantage",
		});
		(charDb.getRollHistory as jest.Mock).mockResolvedValue([save, free]);
		await renderHarness();
		await act(async () => {
			fireEvent.press(screen.getByTestId("open-history"));
		});
		expect(screen.getByText("1d20 with advantage (4 | 18 → 18) + 3")).toBeTruthy();
		expect(screen.getByText("2d20 with disadvantage (7 | 2 → 2, 11 | 15 → 11)")).toBeTruthy();
	});

	it("says what made a save fail by itself", () => {
		const save = entry("r8", "savingThrow", "Dexterity saving throw", { components: [{ label: "d20", formula: "1d20", rolls: [18], subtotal: 18 }], grandTotal: 18, context: { fails: ["Paralyzed"] } });
		expect(rollDetail(save)).toBe("1d20 (18) · fails automatically: Paralyzed");
	});

	it("shows the doubled dice of a double-damage crit", async () => {
		const crit = entry("r5", "damage", "Longsword damage (critical)", {
			components: [{ label: "Longsword", formula: "Roll once and double: (1d8 × 2) + 3", rolls: [4], subtotal: 4 }],
			modifiers: [{ label: "STR", amount: 3 }],
			grandTotal: 11,
			context: { crit: "double" },
		});
		(charDb.getRollHistory as jest.Mock).mockResolvedValue([crit]);
		await renderHarness();
		await act(async () => {
			fireEvent.press(screen.getByTestId("open-history"));
		});
		expect(screen.getByText("(1d8 (4)) × 2 + 3")).toBeTruthy();
	});

	it("undoes a level-up from its own button until a long rest", async () => {
		const levelUp = entry("r8", "levelUp", "Level up: Paladin 7 (level 7)", { grandTotal: 8, context: { levelUp: { classId: "srd-2024_paladin" } } });
		const { latestUndoableLevelUp, undoLevelUp } = jest.requireMock("../../data/levelUp") as { latestUndoableLevelUp: jest.Mock; undoLevelUp: jest.Mock };
		latestUndoableLevelUp.mockResolvedValue(levelUp);
		(charDb.getRollHistory as jest.Mock).mockResolvedValue([levelUp]);
		await renderHarness();
		await act(async () => {
			fireEvent.press(screen.getByTestId("open-history"));
		});
		expect(screen.getByText("Level")).toBeTruthy();
		fireEvent.press(screen.getByTestId("roll-undo-level"));
		expect(screen.getByTestId("level-undo-text")).toHaveTextContent(/until the next long rest/);
		latestUndoableLevelUp.mockResolvedValue(null);
		await act(async () => {
			fireEvent.press(screen.getByTestId("level-undo-confirm-action-1"));
		});
		await waitFor(() => expect(undoLevelUp).toHaveBeenCalledWith("c1", levelUp, { classes: [] }));
		expect(screen.queryByTestId("roll-undo-level")).toBeNull();
	});

	it("says when a level-up can no longer be undone", async () => {
		const levelUp = entry("r9", "levelUp", "Level up: Paladin 7 (level 7)", {});
		const { latestUndoableLevelUp, undoLevelUp } = jest.requireMock("../../data/levelUp") as { latestUndoableLevelUp: jest.Mock; undoLevelUp: jest.Mock };
		latestUndoableLevelUp.mockResolvedValue(levelUp);
		undoLevelUp.mockResolvedValueOnce(false);
		(charDb.getRollHistory as jest.Mock).mockResolvedValue([levelUp]);
		await renderHarness();
		await act(async () => {
			fireEvent.press(screen.getByTestId("open-history"));
		});
		fireEvent.press(screen.getByTestId("roll-undo-level"));
		await act(async () => {
			fireEvent.press(screen.getByTestId("level-undo-confirm-action-1"));
		});
		expect(await screen.findByText("A long rest or another level-up came after it.")).toBeTruthy();
		latestUndoableLevelUp.mockResolvedValue(null);
	});

	it("undoes a choice made later from its own button, and says when it can't", async () => {
		const made = entry("r10", "choice", "Subclass: Champion", {});
		const { latestUndoableChoice, undoOpenChoice } = jest.requireMock("../../data/openChoices") as { latestUndoableChoice: jest.Mock; undoOpenChoice: jest.Mock };
		latestUndoableChoice.mockResolvedValue(made);
		undoOpenChoice.mockResolvedValueOnce(false);
		(charDb.getRollHistory as jest.Mock).mockResolvedValue([made]);
		await renderHarness();
		await act(async () => {
			fireEvent.press(screen.getByTestId("open-history"));
		});
		expect(screen.getByText("Choice")).toBeTruthy();
		fireEvent.press(screen.getByTestId("roll-undo-choice"));
		expect(screen.getByTestId("choice-undo-text")).toHaveTextContent(/open again/);
		await act(async () => {
			fireEvent.press(screen.getByTestId("choice-undo-confirm-action-1"));
		});
		expect(undoOpenChoice).toHaveBeenCalledWith("c1", made);
		expect(await screen.findByText("A long rest, a level-up or another choice came after it.")).toBeTruthy();
		latestUndoableChoice.mockResolvedValue(null);
	});

	it("has nothing to undo with only rolls", async () => {
		(charDb.getRollHistory as jest.Mock).mockResolvedValue([attack]);
		await renderHarness();
		await act(async () => {
			fireEvent.press(screen.getByTestId("open-history"));
		});
		expect(screen.getByTestId("roll-undo")).toBeDisabled();
	});
});
