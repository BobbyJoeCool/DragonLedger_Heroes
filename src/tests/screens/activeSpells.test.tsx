/**
 * Component tests for active spells (#98): the Cast popup's "On me" switch
 * and choices, the badges and the picker in the Conditions box, the
 * concentration chip, the card with the switches, the dice rolled along, End
 * turn, and hit points with Aid. Content and character tables are mocked; the stores are real.
 */

import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Button, PopupProvider, usePopup } from "../../components/ui";
import { ConditionsBox } from "../../components/character/ConditionsBox";
import { CombatBar } from "../../components/play/CombatBar";
import { useRoller } from "../../components/rolls/useRoller";
import { openCastSpell } from "../../components/spells/spellPopups";
import { undoChange } from "../../components/character/stateHistory";
import { activeNumbersWith, useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import type { UndoPatch } from "../../engine/undo";
import type { AppSettings, CharacterState, InventoryEntry } from "../../types/character";
import type { ContentCondition, ContentSpell } from "../../types/content";
import * as charDb from "../../db/characterDb";
import { state as freshState } from "../helpers/importFixtures";
import { item } from "../helpers/equipmentItems";
import { SPELLS } from "../helpers/spells";

const mockSpells = SPELLS;
let mockNextId = 0;
jest.mock("../../utils/uuid", () => ({ newId: () => `spell-${++mockNextId}` }));

jest.mock("../../db/characterDb", () => ({
	saveCharacterState: jest.fn(async () => {}),
	saveStateWithHistory: jest.fn(async () => {}),
	saveCharacterSettings: jest.fn(async () => {}),
	getCharacterSettings: jest.fn(async () => ({})),
	addRollHistoryEntry: jest.fn(async () => "roll-id"),
	getRollHistory: jest.fn(async () => []),
	deleteRollHistoryEntry: jest.fn(async () => {}),
}));

jest.mock("../../db/contentDb", () => ({
	getById: jest.fn(async (table: string, id: string) => (table === "contentSpells" ? (Object.values(mockSpells).find((s) => s.id === id) ?? null) : null)),
	getByIds: async (table: string, ids: string[]) => (table === "contentSpells" ? Object.values(mockSpells).filter((s) => ids.includes(s.id)) : []),
	getAll: jest.fn(async (table: string) => (table === "contentSpells" ? [...Object.values(mockSpells), { ...mockSpells.shield, id: "burst", name: "Burst", duration: "instantaneous" }] : [])),
}));

const CONDITIONS = [{ id: "srd-2024_poisoned", name: "Poisoned", description: "Poisoned rules." }] as ContentCondition[];
const SWORD: InventoryEntry = { id: "sword", itemContentId: "longsword", quantity: 1, equipped: true, attuned: false };

/**
 * Puts a level 5 character in the stores: 40 hit points, Dexterity 14, a Longsword and three slots of levels 1 to 3.
 *
 * @param change - State fields that differ.
 */
function seed(change: Partial<CharacterState> = {}): void {
	const slot = { current: 3, max: 3 };
	useCharacterStore.setState({
		activeCharacterId: "c1",
		activeCharacter: { id: "c1", name: "Elara", raceId: null, baseAbilityScores: { STR: 10, DEX: 14, CON: 10, INT: 16, WIS: 12, CHA: 10 } } as never,
		activeState: freshState({ currentHp: 40, inventory: [SWORD], spellSlots: { "1": slot, "2": slot, "3": slot }, ...change }),
		activeClasses: [{ id: "k", characterId: "c1", classId: "wizard", subclassId: null, level: 5, order: 0 }],
		activeFeatures: [],
		activeRules: [],
		activeItems: { longsword: item("Longsword", { id: "longsword", type: "weapon", damageDice: "1d8", damageType: "slashing" }) },
		activeSpellRows: {},
		activeSettings: {},
		activeHpRolls: [8, 8, 8, 8, 8].map((rollValue) => ({ rollValue })) as never,
		characterLevel: 5,
	});
	useCharacterStore.setState(activeNumbersWith({}));
	useSettingsStore.setState({ settings: { critRule: "rollTwice", fastRollAutoAdvantage: true } as AppSettings });
}

/** The saved state of the open character. */
const current = () => useCharacterStore.getState().activeState!;
/** What the store's effects come to. */
const effects = () => useCharacterStore.getState().resolvedEffects!;
/** The active spells by name, with who cast them and the time left. */
const active = () => current().activeSpells.map((s) => [s.name, s.castBy, s.timeLeft?.amount ?? null, s.timeLeft?.unit ?? null]);
/** The latest Roll history entry saved together with the state. */
const lastRoll = () => (charDb.saveStateWithHistory as jest.Mock).mock.calls.at(-1)![2];

/**
 * The Conditions box and combat bar with buttons that open the Cast popup and roll.
 *
 * @param props.spell - The spell to cast.
 * @returns The screen.
 */
function Screen({ spell }: { spell: ContentSpell }) {
	const popup = usePopup();
	const roller = useRoller();
	const request = { title: "Longsword", kindLabel: "Attack roll", bonusLabel: "Attack bonus", kind: "attack" as const, parts: [], rollType: "attack", testID: "hit" };
	return (
		<>
			<ConditionsBox conditions={CONDITIONS} />
			<CombatBar compact popup={popup} controls={{ start: jest.fn(), rollInitiative: jest.fn(), leave: jest.fn(), speed: 30, conditionName: (id) => id }} />
			<Button label="cast" onPress={() => openCastSpell(popup, spell, { pactLevel: null, species: false })} testID="open-cast" />
			<Button label="roll" onPress={() => roller.fastRoll(request)} testID="roll" />
			<Button label="options" onPress={() => roller.rollOptions(request)} testID="options" />
		</>
	);
}

/**
 * Renders the screen.
 *
 * @param spell - The spell its Cast popup is for.
 */
function show(spell: ContentSpell = SPELLS.mageArmor): void {
	render(
		<PopupProvider>
			<Screen spell={spell} />
		</PopupProvider>,
	);
}

/**
 * Presses a button and lets what it saves finish.
 *
 * @param id - The test id.
 * @returns Resolves when done.
 */
const press = (id: string) => act(async () => void fireEvent.press(screen.getByTestId(id)));

/**
 * Opens the + picker on its spells.
 *
 * @returns Resolves when the list is there.
 */
async function openPicker(): Promise<void> {
	await press("conditions-add");
	await press("add-kind-spell");
	await screen.findByTestId("active-spell-search");
}

beforeEach(() => {
	jest.clearAllMocks();
	jest.restoreAllMocks();
	seed();
});

describe("casting with On me", () => {
	it("starts on for a spell with a range of Self", async () => {
		show(SPELLS.shield);
		await press("open-cast");
		expect(screen.getByTestId("spell-cast-on-me")).toBeChecked();
		await press("spell-cast-option-0");
		expect(active()).toEqual([["Shield", "self", 1, "rounds"]]);
		expect(effects().ac.bonuses).toBe(5);
		expect(screen.getByTestId("active-spell-shield")).toHaveTextContent("Shield · 1 round");
	});

	it("starts off for others, and casting then puts nothing on the character", async () => {
		show(SPELLS.bless);
		await press("open-cast");
		expect(screen.getByTestId("spell-cast-on-me")).not.toBeChecked();
		await press("spell-cast-option-0");
		expect(current()).toMatchObject({ activeSpells: [], combat: { concentration: { name: "Bless" } } });
	});

	it("isn't offered for a spell that is over at once", async () => {
		show({ ...SPELLS.shield, duration: "instantaneous" });
		await press("open-cast");
		expect(screen.queryByTestId("spell-cast-on-me")).toBeNull();
	});

	it("waits for the choice, and shows it on the concentration chip with the time", async () => {
		show(SPELLS.protectionFromEnergy);
		await press("open-cast");
		expect(screen.queryByTestId("spell-cast-choice")).toBeNull();
		await press("spell-cast-on-me");
		expect(screen.getByTestId("spell-cast-option-0")).toBeDisabled();
		await press("spell-cast-choice-fire");
		await press("spell-cast-option-0");
		expect(effects().damageResistances).toEqual({ fire: "resistance" });
		expect(screen.getByTestId("concentration-chip-label")).toHaveTextContent("⟳ Concentrating: Protection from Energy (Fire) · 1 h");
		// One badge, not two.
		expect(screen.queryByTestId("active-spell-protection-from-energy")).toBeNull();
		await press("concentration-drop");
		expect(current().activeSpells).toEqual([]);
		expect(effects().damageResistances).toEqual({});
	});

	it("uses the slot's level: Aid from a 3rd-level slot gives 10 hit points, which go when it ends, and Undo brings back", async () => {
		show(SPELLS.aid);
		await press("open-cast");
		await press("spell-cast-on-me");
		await act(async () => void fireEvent.press(screen.getByText("3rd-level slot (3 left)")));
		expect(current()).toMatchObject({ currentHp: 50, spellSlots: { "3": { current: 2 } }, activeSpells: [{ castLevel: 3 }] });
		expect(useCharacterStore.getState().computedMaxHp).toBe(50);
		await press("active-spell-aid");
		await press("active-spell-end-action-1");
		expect(current()).toMatchObject({ currentHp: 40, activeSpells: [] });
		const entry = lastRoll();
		expect(entry).toMatchObject({ rollType: "cast", label: "Aid ended" });
		await act(async () => undoChange({ ...entry, id: "r1" }, entry.context.undoPatch as UndoPatch));
		expect(current()).toMatchObject({ currentHp: 50, activeSpells: [{ name: "Aid" }] });
		// Again after the character was closed and opened, when only rows of spells on them are loaded.
		await press("active-spell-aid");
		await press("active-spell-end-action-1");
		useCharacterStore.setState({ activeSpellRows: {} });
		const again = lastRoll();
		await act(async () => undoChange({ ...again, id: "r2" }, again.context.undoPatch as UndoPatch));
		expect(current()).toMatchObject({ currentHp: 50, activeSpells: [{ name: "Aid" }] });
	});

	it("doesn't raise hit points past a maximum set by hand", async () => {
		seed({ maxHpOverride: 40 });
		show(SPELLS.aid);
		await press("open-cast");
		await press("spell-cast-on-me");
		await press("spell-cast-option-0");
		expect(current()).toMatchObject({ currentHp: 40, activeSpells: [{ name: "Aid" }] });
	});
});

describe("the + in the Conditions box", () => {
	it("still adds conditions first", async () => {
		show();
		await press("conditions-add");
		await press("condition-pick-poisoned");
		expect(current().conditions).toEqual([{ conditionContentId: "srd-2024_poisoned" }]);
		expect(screen.queryByTestId("conditions-none")).toBeNull();
	});

	it("starts a spell someone else cast with one tap, and leaves out instantaneous ones", async () => {
		show();
		await openPicker();
		expect(screen.queryByTestId("active-spell-pick-burst")).toBeNull();
		fireEvent.changeText(screen.getByTestId("active-spell-search"), "faith");
		expect(screen.queryByTestId("active-spell-pick-bless")).toBeNull();
		await press("active-spell-pick-shield-of-faith");
		expect(active()).toEqual([["Shield of Faith", "other", 10, "minutes"]]);
		expect(screen.queryByTestId("condition-picker")).toBeNull();
		expect(lastRoll()).toMatchObject({ label: "Shield of Faith started", context: { undoPatch: { spellChanges: { before: [], started: [current().activeSpells[0].id] } } } });
	});

	it("asks for the level and the choice when they matter", async () => {
		show();
		await openPicker();
		await press("active-spell-pick-magic-weapon");
		expect(screen.getByTestId("active-spell-start")).toBeDisabled();
		await press("active-spell-choice-sword");
		await press("active-spell-level-6");
		await press("active-spell-start");
		expect(current().activeSpells).toMatchObject([{ castLevel: 6, choice: { value: "sword", label: "Longsword" } }]);
		expect(effects().weaponBonuses).toMatchObject([{ target: "attackRoll", amount: 3, weaponId: "sword" }, { target: "damageRoll", amount: 3 }]);
	});

	it("goes back to the list, and says when nothing matches", async () => {
		show();
		await openPicker();
		await press("active-spell-pick-aid");
		await press("active-spell-back");
		fireEvent.changeText(screen.getByTestId("active-spell-search"), "zzz");
		expect(screen.getByTestId("active-spell-none")).toHaveTextContent("No spell that lasts matches “zzz”.");
	});

	it("only offers nonmagical weapons for Magic Weapon", async () => {
		seed({ inventory: [SWORD, { ...SWORD, id: "magic", itemContentId: "longsword-1" }] });
		useCharacterStore.setState((s) => ({ activeItems: { ...s.activeItems, "longsword-1": item("Longsword (+1)", { id: "longsword-1", type: "weapon", damageDice: "1d8", rarity: "uncommon" }) } }));
		show();
		await openPicker();
		await press("active-spell-pick-magic-weapon");
		expect(screen.getByTestId("active-spell-choice-sword")).toBeTruthy();
		expect(screen.queryByTestId("active-spell-choice-magic")).toBeNull();
	});

	it("says so when there's no nonmagical weapon for Magic Weapon, and doesn't start it", async () => {
		seed({ inventory: [] });
		show(SPELLS.magicWeapon);
		await openPicker();
		await press("active-spell-pick-magic-weapon");
		expect(screen.getByText("This character has no nonmagical weapon for this spell.")).toBeTruthy();
		expect(screen.getByTestId("active-spell-start")).toBeDisabled();
	});

	it("casts Magic Weapon without a weapon of the character's own only on someone else's", async () => {
		seed({ inventory: [] });
		show(SPELLS.magicWeapon);
		await press("open-cast");
		expect(screen.getByTestId("spell-cast-on-me")).toBeDisabled();
		expect(screen.getByText("This character has no nonmagical weapon for this spell.")).toBeTruthy();
		await press("spell-cast-option-0");
		expect(current()).toMatchObject({ activeSpells: [], spellSlots: { "2": { current: 2 } } });
	});

	it("asks who cast the spell the character concentrates on, and ties only their own to that concentration", async () => {
		seed({ combat: { ...freshState().combat, concentration: { spellId: SPELLS.bless.id, name: "Bless" } } });
		show();
		await openPicker();
		await press("active-spell-pick-bless");
		expect(screen.getByTestId("active-spell-start")).toBeDisabled();
		await press("active-spell-caster-other");
		await press("active-spell-start");
		await openPicker();
		await press("active-spell-pick-bless");
		await press("active-spell-caster-self");
		await press("active-spell-start");
		expect(current().activeSpells).toMatchObject([{ castBy: "other" }, { castBy: "self", concentration: true }]);
		// Now that their own is there, another one can only be someone else's.
		await openPicker();
		await press("active-spell-pick-bless");
		expect(active().map(([, castBy]) => castBy)).toEqual(["other", "self", "other"]);
		await press("concentration-drop");
		expect(active().map(([, castBy]) => castBy)).toEqual(["other", "other"]);
	});
});

describe("an active spell", () => {
	/** Haste from someone else. */
	const haste = { id: "h", spellId: SPELLS.haste.id, name: "Haste", castBy: "other" as const, timeLeft: { amount: 1, unit: "rounds" as const } };

	/**
	 * Seeds a character with Haste on them.
	 *
	 * @param change - Other state fields.
	 */
	function seedHaste(change: Partial<CharacterState> = {}): void {
		seed({ activeSpells: [haste], ...change });
		useCharacterStore.setState({ activeSpellRows: { [SPELLS.haste.id]: SPELLS.haste } });
		useCharacterStore.setState(activeNumbersWith({}));
	}

	it("opens its card with a switch per effect on a long press, and ends there", async () => {
		seedHaste();
		show();
		fireEvent(screen.getByTestId("active-spell-haste"), "longPress");
		expect(screen.getByText("Speed doubled")).toBeTruthy();
		expect(screen.getByTestId("spell-detail-body")).toBeTruthy();
		await press("feature-effect-1");
		expect(effects()).toMatchObject({ ac: { bonuses: 0 }, speedFactors: [{ factor: 2 }] });
		await press("active-spell-action-1");
		expect(current().activeSpells).toEqual([]);
		expect(effects().speedFactors).toEqual([]);
	});

	it("has its own card for each casting, which says when another one counts instead", async () => {
		seedHaste({ activeSpells: [haste, { ...haste, id: "h2" }] });
		show();
		fireEvent(screen.getAllByTestId("active-spell-haste")[1], "longPress");
		expect(screen.getByTestId("feature-effects-note")).toHaveTextContent(/Another casting of this spell already gives the same/);
		await press("active-spell-action-1");
		expect(current().activeSpells.map((s) => s.id)).toEqual(["h"]);
	});

	it("says so when the spell isn't in the content anymore", async () => {
		seed({ activeSpells: [{ ...haste, spellId: "gone", name: "Gone" }] });
		show();
		fireEvent(screen.getByTestId("active-spell-gone"), "longPress");
		expect(screen.getByTestId("active-spell-missing")).toBeTruthy();
	});

	it("is named by End turn when its time is up", async () => {
		seedHaste({ inCombat: true });
		show();
		await press("combat-end-turn");
		expect(screen.getByText("Haste ended.")).toBeTruthy();
		// The turn and the entry that can undo it are saved together, or neither is.
		expect(charDb.saveStateWithHistory).toHaveBeenCalledTimes(1);
		expect(charDb.saveCharacterState).not.toHaveBeenCalled();
		expect(charDb.addRollHistoryEntry).not.toHaveBeenCalled();
		expect(current().activeSpells).toEqual([]);
		expect(effects().ac.bonuses).toBe(0);
		// Undo brings the spell back, and doesn't go back a turn.
		const entry = lastRoll();
		expect(entry).toMatchObject({ rollType: "cast", label: "Haste ended" });
		await act(async () => undoChange({ ...entry, id: "r1" }, entry.context.undoPatch as UndoPatch));
		expect(current()).toMatchObject({ activeSpells: [haste], combat: { round: 2 } });
	});

	it("undoes an entry from before entries kept only the spells that changed", async () => {
		show();
		await act(async () => undoChange({ id: "old", label: "Haste ended" } as never, { activeSpells: [haste] }));
		expect(current().activeSpells).toEqual([haste]);
		// Its text was read too, so it counts again.
		expect(effects().ac.bonuses).toBe(2);
	});

	it("takes Aid's hit points when End turn ends it, and Undo gives them back with the concentration of another spell left alone", async () => {
		const aid = { ...haste, id: "a", spellId: SPELLS.aid.id, name: "Aid" };
		const concentration = { spellId: SPELLS.fly.id, name: "Fly" };
		seed({ activeSpells: [aid], currentHp: 45, inCombat: true, combat: { ...freshState().combat, concentration } });
		useCharacterStore.setState({ activeSpellRows: { [SPELLS.aid.id]: SPELLS.aid } });
		useCharacterStore.setState(activeNumbersWith({}));
		show();
		await press("combat-end-turn");
		expect(current()).toMatchObject({ currentHp: 40, activeSpells: [], combat: { concentration } });
		const entry = lastRoll();
		await act(async () => undoChange({ ...entry, id: "r1" }, entry.context.undoPatch as UndoPatch));
		expect(current()).toMatchObject({ currentHp: 45, activeSpells: [{ name: "Aid" }], combat: { concentration } });
	});
});

it("rolls Bless's d4 with an attack, and names it before and after", async () => {
	show(SPELLS.bless);
	await press("open-cast");
	await press("spell-cast-on-me");
	await press("spell-cast-option-0");
	await press("options");
	expect(screen.getByTestId("hit-dice-note")).toHaveTextContent("Bless adds 1d4 to this roll.");
	fireEvent.press(screen.getByTestId("hit-options-close"));
	jest.spyOn(Math, "random").mockReturnValueOnce(0.7).mockReturnValueOnce(0.5);
	await press("roll");
	// Exhaustion, conditions and dice are rolled in order: here the d4 comes first.
	expect(screen.getByTestId("hit-bonus-dice")).toHaveTextContent("Bless (1d4): +3");
	expect(screen.getByTestId("hit-total")).toHaveTextContent("14");
	expect((charDb.addRollHistoryEntry as jest.Mock).mock.calls.at(-1)![0].modifiers).toMatchObject([{ label: "Bless (1d4)", amount: 3 }]);
});
