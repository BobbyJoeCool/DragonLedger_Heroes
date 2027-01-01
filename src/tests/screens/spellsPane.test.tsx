/**
 * Component tests for the Spells pane: the source header and its stats,
 * spell states, preparing and unpreparing (with the limit), starring by long
 * press, the detail card and Remove, the View and Filter switches, the
 * "+ N more" control, slot pips, species free casts, the empty state, and
 * adding a spell through the picker. Content tables are mocked; the stores
 * are real.
 */

import React from "react";
import { useSettingsStore } from "../../store/settingsStore";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { PopupProvider } from "../../components/ui/Popup";
import { SpellsPane } from "../../screens/sheet/SpellsPane";
import { useCharacterStore } from "../../store/characterStore";
import { resolveMechanicalEffects } from "../../engine/mechanicalEffects";
import * as charDb from "../../db/characterDb";
import type { CharacterClass, CharacterState, KnownSpellEntry } from "../../types/character";
import type { ContentSpell } from "../../types/content";

jest.mock("../../db/characterDb", () => ({
	saveCharacterState: jest.fn(async () => {}),
	saveStateWithHistory: jest.fn(async () => {}),
	addRollHistoryEntry: jest.fn(async () => "roll-id"),
	getRollHistory: jest.fn(async () => []),
}));

const PALADIN = "srd-2024_paladin";

/**
 * A spell row for the mocked content table.
 *
 * @param id - Spell id.
 * @param name - Name.
 * @param level - Spell level.
 * @param classes - Class ids whose list has it.
 * @returns The spell.
 */
function mockSpell(id: string, name: string, level: number, classes: string[] = ["srd-2024_paladin"]): ContentSpell {
	return {
		id,
		sourceId: "srd2024",
		name,
		level,
		school: "evocation",
		castingTime: "1 action",
		range: "60 feet",
		duration: "Instantaneous",
		concentration: false,
		ritual: false,
		components: JSON.stringify({ v: true, s: true, m: false, mDesc: null }),
		classes: JSON.stringify(classes),
		description: `${name} text.`,
		extraData: null,
	};
}

const mockSpells = [
	{ ...mockSpell("bless", "Bless", 1), concentration: true },
	mockSpell("command", "Command", 1),
	mockSpell("cure-wounds", "Cure Wounds", 1),
	mockSpell("heroism", "Heroism", 1),
	mockSpell("searing-smite", "Searing Smite", 1),
	mockSpell("divine-smite", "Divine Smite", 1),
	mockSpell("aid", "Aid", 2),
	mockSpell("fire-bolt", "Fire Bolt", 0, ["srd-2024_wizard"]),
	mockSpell("hellish-rebuke", "Hellish Rebuke", 1, []),
	mockSpell("fireball", "Fireball", 3, ["srd-2024_wizard"]),
	mockSpell("wish", "Wish", 9, ["srd-2024_wizard"]),
];

const mockPaladin = {
	id: "srd-2024_paladin",
	name: "Paladin",
	casterType: "HALF",
	savingThrowProficiencies: "[]",
	progression: JSON.stringify([{ level: 2, featureId: "smite" }]),
};

const mockFeatures: Record<string, unknown> = {
	discoveries: {
		id: "discoveries",
		name: "Magical Discoveries",
		description: "You learn two spells of your choice. These spells can come from the Cleric, Druid, or Wizard spell list or any combination thereof.",
		extraData: null,
	},
	smite: { id: "smite", name: "Paladin's Smite", description: "You always have the *Divine Smite* spell prepared.", extraData: null },
	"srd-2024_paladin_prepared-spells": {
		id: "srd-2024_paladin_prepared-spells",
		name: "Prepared Spells",
		description: null,
		extraData: JSON.stringify({ classTableData: [{ level: 3, column_value: "2" }] }),
	},
};

const mockBard = { id: "srd-2024_bard", name: "Bard", casterType: "FULL", savingThrowProficiencies: "[]", progression: "[]" };
const mockLore = { id: "lore", name: "College of Lore", classId: "srd-2024_bard", progression: JSON.stringify([{ level: 6, featureId: "discoveries" }]) };

const mockWarlock = { id: "srd-2024_warlock", name: "Warlock", casterType: "PACT", savingThrowProficiencies: "[]", progression: "[]" };

jest.mock("../../db/contentDb", () => ({
	getById: jest.fn(async (table: string, id: string) => {
		if (table === "contentClasses") return id === mockPaladin.id ? mockPaladin : id === mockWarlock.id ? mockWarlock : id === mockBard.id ? mockBard : null;
		if (table === "contentSubclasses") return id === mockLore.id ? mockLore : null;
		if (table === "contentFeatures") return mockFeatures[id] ?? null;
		if (table === "contentRaces") return id === "tiefling" ? { id, name: "Tiefling" } : null;
		return null;
	}),
	getAll: jest.fn(async (table: string) => (table === "contentSpells" ? mockSpells : [])),
	getByIds: jest.fn(async (_table: string, ids: string[]) => [mockPaladin, mockWarlock, mockBard].filter((c) => ids.includes(c.id))),
}));

const PALADIN_CLASS: CharacterClass = { id: "k1", characterId: "c1", classId: PALADIN, subclassId: null, level: 3, order: 0 };

/**
 * A known class spell for the Paladin.
 *
 * @param id - Spell id.
 * @param prepared - Whether it's prepared.
 * @returns The entry.
 */
function paladinSpell(id: string, prepared = false): KnownSpellEntry {
	return { contentId: id, isPrepared: prepared, source: "class", sourceClassId: PALADIN, usesSlot: true };
}

/**
 * Puts a Paladin 3 Tiefling (CHA 16, proficiency +2) in the store.
 *
 * @param change - State fields to override.
 * @param classes - Classes (default: Paladin 3).
 */
function seed(change: Partial<CharacterState> = {}, classes: CharacterClass[] = [PALADIN_CLASS]) {
	useCharacterStore.setState({
		activeCharacterId: "c1",
		activeCharacter: { id: "c1", name: "Theron", raceId: "tiefling" } as never,
		activeState: {
			currentHp: 30,
			tempHp: 0,
			exhaustionLevel: 0,
			inventory: [],
			spellSlots: { "1": { current: 3, max: 3 } },
			knownSpells: [paladinSpell("bless", true)],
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
		activeClasses: classes,
		resolvedEffects: resolveMechanicalEffects([], 3),
		effectiveScores: { STR: 16, DEX: 10, CON: 14, INT: 8, WIS: 12, CHA: 16 },
		characterLevel: 3,
	});
}

/**
 * Renders the pane in a popup host and waits for its content to load.
 */
async function renderPane() {
	render(
		<PopupProvider>
			<SpellsPane />
		</PopupProvider>,
	);
	await screen.findByTestId("spells-pane");
	// The pane shows before everything is in: the classes load first, then the features they point to.
	// Each turn finishes one round of the mocked reads, so a slow computer can't change what a test sees.
	for (let i = 0; i < 3; i++) await act(async () => void (await new Promise((done) => setTimeout(done, 0))));
}

/** The known spells in the store. */
const known = (): KnownSpellEntry[] => useCharacterStore.getState().activeState!.knownSpells;

/** Queries that see under an open popup. */
const hidden = { includeHiddenElements: true };

beforeEach(() => {
	jest.clearAllMocks();
	seed();
});

describe("numbers set by hand", () => {
	beforeEach(() =>
		useCharacterStore.setState({ activeCharacter: { id: "c1", name: "Theron", raceId: "tiefling", baseAbilityScores: { STR: 16, DEX: 10, CON: 14, INT: 8, WIS: 12, CHA: 16 } } as never }),
	);

	/** Raises the number in the open Set by hand popup by one and saves it. */
	const raise = async () => {
		fireEvent.press(screen.getByTestId("set-by-hand-value-plus"));
		await act(async () => fireEvent.press(screen.getByTestId("set-by-hand-set")));
	};

	it("sets the save DC and how many spells can be prepared", async () => {
		await renderPane();
		fireEvent(screen.getByTestId(`spell-source-${PALADIN}-dc`), "longPress");
		expect(screen.getByTestId("spell-number-breakdown")).toBeTruthy();
		fireEvent.press(screen.getByTestId(`by-hand-spellDc:${PALADIN}`));
		await raise();
		expect(screen.getByLabelText("Save DC 14, set by hand")).toBeTruthy();
		expect(screen.getByLabelText("Attack +5")).toBeTruthy();
		fireEvent(screen.getByTestId(`spell-source-${PALADIN}-prepared`), "longPress");
		fireEvent.press(screen.getByTestId(`by-hand-prepared:${PALADIN}`));
		await raise();
		expect(screen.getByLabelText("Prepared 1 / 3, set by hand")).toBeTruthy();
	});

	it("adds a spell slot, and clears it back to what the class gives", async () => {
		await renderPane();
		/** @returns The 1st Level title. */
		const title = () => screen.getByTestId(/^spell-level-.*1-title$/);
		await act(async () => fireEvent(title(), "longPress"));
		fireEvent.press(screen.getByTestId("by-hand-slots:1"));
		await raise();
		/** @returns The saved 1st Level slots. */
		const slots = () => useCharacterStore.getState().activeState!.spellSlots["1"];
		expect(slots()).toEqual({ current: 4, max: 4, own: 3 });
		expect(screen.getByLabelText("Set by hand")).toBeTruthy();
		await act(async () => fireEvent(title(), "longPress"));
		fireEvent.press(screen.getByTestId("by-hand-slots:1"));
		expect(screen.getByTestId("set-by-hand-worked")).toHaveTextContent("Worked out: 3");
		await act(async () => fireEvent.press(screen.getByTestId("set-by-hand-clear")));
		expect(slots()).toEqual({ current: 3, max: 3 });
	});
});

describe("the Paladin source", () => {
	it("shows the header stats and the prepared count", async () => {
		await renderPane();
		const header = screen.getByTestId(`spell-source-${PALADIN}`);
		expect(within(header).getByText("Paladin")).toBeTruthy();
		expect(within(header).getByText("CHA")).toBeTruthy();
		expect(within(header).getByText("Save DC 13")).toBeTruthy();
		expect(within(header).getByText("Attack +5")).toBeTruthy();
		expect(within(header).getByText("Prepared 1 / 2")).toBeTruthy();
	});

	it("shows states: prepared, always (granted) and unprepared class-list spells", async () => {
		await renderPane();
		expect(screen.getByLabelText("Bless, prepared")).toBeTruthy();
		expect(screen.getByLabelText("Divine Smite, always prepared")).toBeTruthy();
		expect(screen.getByLabelText("Command, not prepared")).toBeTruthy();
		// Paladin 3 casts up to 1st level; Fire Bolt isn't on the Paladin list.
		expect(screen.queryByTestId(`spell-${PALADIN}-aid`)).toBeNull();
		expect(screen.queryByTestId(`spell-${PALADIN}-fire-bolt`)).toBeNull();
	});

	it("collapses extra unprepared spells behind + N more", async () => {
		await renderPane();
		// Command, Cure Wounds, Heroism show; Searing Smite is hidden.
		expect(screen.queryByTestId(`spell-${PALADIN}-searing-smite`)).toBeNull();
		fireEvent.press(screen.getByTestId(`spell-more-${PALADIN}-1`));
		expect(screen.getByTestId(`spell-${PALADIN}-searing-smite`)).toBeTruthy();
	});

	it("prepares and unprepares with a tap", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId(`spell-${PALADIN}-command-state`));
		await waitFor(() => expect(known()).toContainEqual(paladinSpell("command", true)));
		expect(await screen.findByText("Prepared 2 / 2")).toBeTruthy();
		fireEvent.press(screen.getByTestId(`spell-${PALADIN}-command-state`));
		await waitFor(() => expect(known().map((k) => k.contentId)).toEqual(["bless"]));
	});

	it("explains the limit instead of preparing past it", async () => {
		seed({ knownSpells: [paladinSpell("bless", true), paladinSpell("command", true)] });
		await renderPane();
		fireEvent.press(screen.getByTestId(`spell-${PALADIN}-heroism-state`));
		expect(await screen.findByTestId("spell-limit")).toBeTruthy();
		expect(screen.getByText(/2 of 2 spells prepared/)).toBeTruthy();
		expect(known()).toHaveLength(2);
	});

	it("stars a spell with a long press, outside the prepared count", async () => {
		await renderPane();
		fireEvent(screen.getByTestId(`spell-${PALADIN}-bless-state`), "longPress");
		await waitFor(() => expect(known()[0]).toMatchObject({ contentId: "bless", alwaysPrepared: true, isPrepared: false }));
		expect(await screen.findByText("Prepared 0 / 2")).toBeTruthy();
		expect(screen.getByLabelText("Bless, always prepared")).toBeTruthy();
	});

	it("opens the detail card from the name, and Remove takes the spell off", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId(`spell-${PALADIN}-bless-name`));
		expect(await screen.findByTestId("spell-detail")).toBeTruthy();
		expect(screen.getByText("Bless text.")).toBeTruthy();
		fireEvent.press(screen.getByText("Remove"));
		await waitFor(() => expect(known()).toEqual([]));
	});

	it("casts from the detail card: spends the chosen slot and starts concentration", async () => {
		seed({ spellSlots: { "1": { current: 0, max: 3 }, "2": { current: 1, max: 2 } } });
		await renderPane();
		fireEvent.press(screen.getByTestId(`spell-${PALADIN}-bless-name`));
		await screen.findByTestId("spell-detail");
		fireEvent.press(screen.getByText("Cast"));
		expect(screen.getByTestId("spell-cast-option-0")).toBeDisabled();
		expect(screen.getByText("1st-level slot (0 left)")).toBeTruthy();
		fireEvent.press(screen.getByText("2nd-level slot (1 left)"));
		await waitFor(() => expect(useCharacterStore.getState().activeState!.spellSlots["2"]).toEqual({ current: 0, max: 2 }));
		expect(useCharacterStore.getState().activeState!.combat.concentration).toEqual({ spellId: "bless", name: "Bless" });
		expect(screen.queryByTestId("spell-cast")).toBeNull();
	});

	it("won't cast an unprepared spell", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId(`spell-${PALADIN}-command-name`));
		await screen.findByTestId("spell-detail");
		fireEvent.press(screen.getByText("Cast"));
		expect(screen.getByTestId("spell-cast-none")).toHaveTextContent("Prepare this spell to cast it.");
		expect(screen.queryByTestId("spell-cast-option-0")).toBeNull();
	});

	it("warns that casting replaces the concentration held", async () => {
		seed({
			combat: { concentration: { spellId: "aid", name: "Aid" }, round: 1, initiative: null, actionUsed: false, bonusUsed: false, reactionUsed: false, movementUsed: 0 },
		});
		await renderPane();
		fireEvent.press(screen.getByTestId(`spell-${PALADIN}-bless-name`));
		await screen.findByTestId("spell-detail");
		fireEvent.press(screen.getByText("Cast"));
		expect(screen.getByTestId("spell-cast-replaces")).toHaveTextContent(/ends your concentration on Aid/);
	});

	it("notes where a granted spell comes from, with no Remove", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId(`spell-${PALADIN}-divine-smite-name`));
		expect(await screen.findByText(/Always prepared: Paladin's Smite/i)).toBeTruthy();
		expect(screen.queryByText("Remove")).toBeNull();
	});

	it("spends a slot from the level line", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId(`spell-slots-${PALADIN}-1-2`));
		await waitFor(() => expect(useCharacterStore.getState().activeState!.spellSlots["1"]).toEqual({ current: 2, max: 3 }));
	});
	it("keeps a slot level with no spells, and its slots, under a filter that hides them", async () => {
		seed({ knownSpells: [], spellSlots: { "1": { current: 3, max: 3 } } });
		await renderPane();
		fireEvent.press(screen.getByTestId("spells-filter-known"));
		fireEvent.press(screen.getByTestId(`spell-slots-${PALADIN}-1-2`));
		await waitFor(() => expect(useCharacterStore.getState().activeState!.spellSlots["1"]).toEqual({ current: 2, max: 3 }));
	});
});

describe("views and filters", () => {
	it("Prepared shows only prepared and always-prepared spells", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("spells-filter-prepared"));
		expect(screen.getByTestId(`spell-${PALADIN}-bless`)).toBeTruthy();
		expect(screen.getByTestId(`spell-${PALADIN}-divine-smite`)).toBeTruthy();
		expect(screen.queryByTestId(`spell-${PALADIN}-command`)).toBeNull();
	});

	it("All together pins the stats and labels each row with its source", async () => {
		seed({
			knownSpells: [
				paladinSpell("bless", true),
				{ contentId: "hellish-rebuke", isPrepared: false, source: "racial", usesSlot: false, freeCasts: [{ used: 0, max: 1 }] },
			],
		});
		await renderPane();
		fireEvent.press(screen.getByTestId("spells-view-together"));
		expect(screen.getByTestId("spells-pinned")).toBeTruthy();
		expect(screen.queryByTestId(`spell-source-${PALADIN}`)).toBeNull();
		const rebuke = screen.getByTestId("spell-species-hellish-rebuke");
		expect(within(rebuke).getByText("Tiefling")).toBeTruthy();
		// The pinned numbers open the same breakdowns as a source's own header.
		fireEvent(screen.getByTestId(`spell-pinned-${PALADIN}-dc`), "longPress");
		expect(screen.getByTestId(`by-hand-spellDc:${PALADIN}`)).toBeTruthy();
	});

	it("All together puts pact slots on the Warlock's line in the pinned bar", async () => {
		seed({ knownSpells: [], spellSlots: { pact: { current: 2, max: 2 } } }, [{ ...PALADIN_CLASS, classId: "srd-2024_warlock" }]);
		await renderPane();
		fireEvent.press(screen.getByTestId("spells-view-together"));
		fireEvent.press(screen.getByTestId("spell-slots-pact-1"));
		await waitFor(() => expect(useCharacterStore.getState().activeState!.spellSlots.pact).toEqual({ current: 1, max: 2 }));
	});
});

describe("species spells", () => {
	it("shows the species source and spends its free cast", async () => {
		seed({
			knownSpells: [{ contentId: "hellish-rebuke", isPrepared: false, source: "racial", usesSlot: false, freeCasts: [{ used: 0, max: 1 }] }],
		});
		await renderPane();
		expect(screen.getByTestId("spell-source-species")).toBeTruthy();
		expect(screen.getByText("1 free cast per long rest")).toBeTruthy();
		fireEvent.press(screen.getByTestId("spell-species-hellish-rebuke-free-0"));
		await waitFor(() => expect(known()[0].freeCasts).toEqual([{ used: 1, max: 1 }]));
	});
});

describe("feat spells", () => {
	const rebuke = { contentId: "hellish-rebuke", isPrepared: true, source: "racial" as const, usesSlot: true };

	it("gives a feat its own source, and spends its free cast on its own", async () => {
		seed({
			knownSpells: [
				{ ...rebuke, castingAbility: "WIS", freeCasts: [{ used: 0, max: 1 }] },
				{ ...rebuke, sourceName: "Fey Touched", castingAbility: "CHA", freeCasts: [{ name: "Fey Touched", used: 0, max: 1 }] },
			],
		});
		await renderPane();
		expect(within(screen.getByTestId("spell-source-species")).getByText("WIS")).toBeTruthy();
		const feat = within(screen.getByTestId("spell-source-feat:Fey Touched"));
		expect(feat.getByText("FEAT")).toBeTruthy();
		expect(feat.getByText("CHA")).toBeTruthy();
		fireEvent.press(screen.getByTestId("spell-feat:Fey Touched-hellish-rebuke-free-0"));
		await waitFor(() => expect(known().map((k) => k.freeCasts![0].used)).toEqual([0, 1]));
	});

	it("lets the player choose which free cast to spend, and logs it", async () => {
		seed({
			knownSpells: [
				{ ...rebuke, freeCasts: [{ used: 0, max: 2 }] },
				{ ...rebuke, sourceName: "Fey Touched", freeCasts: [{ name: "Fey Touched (Lost)", used: 0, max: 1 }] },
			],
		});
		await renderPane();
		fireEvent.press(screen.getByTestId("spell-species-hellish-rebuke-name"));
		fireEvent.press(screen.getByText("Cast"));
		// The first was saved without a name, so it has the species'.
		expect(screen.getByText("Free cast · Tiefling (2 left)")).toBeTruthy();
		fireEvent.press(screen.getByText("Free cast · Fey Touched (Lost) (1 left)"));
		await waitFor(() => expect(known().map((k) => k.freeCasts![0].used)).toEqual([0, 1]));
	});

	it("says to prepare a class's copy once the feat's free casts are spent", async () => {
		const feat = { ...rebuke, contentId: "bless", sourceName: "Fey Touched" };
		seed({ knownSpells: [paladinSpell("bless", false), { ...feat, freeCasts: [{ used: 0, max: 1 }] }] });
		await renderPane();
		/** Opens the Cast window from the Paladin's copy. */
		const open = () => {
			fireEvent.press(screen.getByTestId(`spell-${PALADIN}-bless-name`));
			fireEvent.press(screen.getByText("Cast"));
		};
		open();
		expect(screen.queryByTestId("spell-cast-none")).toBeNull();
		fireEvent.press(screen.getByText("Free cast · Fey Touched (1 left)"));
		await waitFor(() => expect(known()[1].freeCasts![0].used).toBe(1));
		open();
		expect(screen.getByText("Free cast · Fey Touched (0 left)")).toBeTruthy();
		expect(screen.getByText("Prepare this spell to cast it.")).toBeTruthy();
	});

	it("keeps several named free casts out of the row's tags, under the spell's name", async () => {
		seed({ knownSpells: [{ ...rebuke, freeCasts: [{ name: "Lineage", used: 0, max: 5 }, { name: "Legacy", used: 0, max: 1 }] }] });
		await renderPane();
		expect(screen.getByText("Lineage")).toBeTruthy();
		// Not beside the name, and not part of it either: the name stays a separate thing to tap.
		for (const part of ["tags", "name"]) expect(within(screen.getByTestId(`spell-species-hellish-rebuke-${part}`)).queryByText("Lineage")).toBeNull();
	});

	it("names each set of pips when a row has several, and spends the one tapped", async () => {
		seed({ knownSpells: [{ ...rebuke, freeCasts: [{ name: "Lineage", used: 0, max: 1 }, { name: "Legacy", used: 0, max: 1 }] }] });
		await renderPane();
		expect(screen.getByText("Lineage")).toBeTruthy();
		expect(screen.getByText("Legacy")).toBeTruthy();
		fireEvent.press(screen.getByTestId("spell-species-hellish-rebuke-free-1-0"));
		await waitFor(() => expect(known()[0].freeCasts!.map((c) => c.used)).toEqual([0, 1]));
	});

	it("only notes free casts the spells have", async () => {
		const feat = { ...rebuke, sourceName: "Fey Touched" };
		seed({ knownSpells: [feat] });
		await renderPane();
		expect(screen.getByTestId("spell-feat:Fey Touched-hellish-rebuke")).toBeTruthy();
		expect(screen.queryByText(/per long rest/)).toBeNull();
		act(() => seed({ knownSpells: [{ ...feat, freeCasts: [{ used: 0, max: 2 }] }] }));
		expect(await screen.findByText("2 free casts per long rest")).toBeTruthy();
	});

	it("shows a spell's own numbers when its source mixes abilities", async () => {
		seed({ knownSpells: [{ ...rebuke, contentId: "bless", castingAbility: "WIS" }, { ...rebuke, castingAbility: "CHA" }] });
		await renderPane();
		expect(within(screen.getByTestId("spell-species-hellish-rebuke")).getByText(/CHA DC \d+, \+\d/)).toBeTruthy();
	});
});

describe("empty and adding", () => {
	it("shows the empty state for a character with no spellcasting", async () => {
		seed({ knownSpells: [] }, []);
		await renderPane();
		expect(screen.getByTestId("spells-empty")).toBeTruthy();
		expect(screen.getByText("No spells yet")).toBeTruthy();
	});

	it("leaves spells from a source switched off out of the picker", async () => {
		const settings = useSettingsStore.getState().settings;
		useSettingsStore.setState({ settings: { ...(settings ?? ({} as never)), contentSources: { srd: false, open5e: true, homebrew: true, legacy2014: false } } });
		await renderPane();
		fireEvent.press(screen.getByTestId("spells-add"));
		fireEvent.changeText(await screen.findByTestId("add-spell-search"), "hero");
		expect(screen.queryByTestId("add-spell-row-heroism")).toBeNull();
		expect(screen.getByTestId("add-spell-none")).toBeTruthy();
		useSettingsStore.setState({ settings });
	});

	it("shows a spell the class grants as known in the picker", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("spells-add"));
		fireEvent.changeText(await screen.findByTestId("add-spell-search"), "smite");
		expect(screen.getByTestId("add-spell-row-divine-smite-known")).toBeTruthy();
		expect(screen.getByTestId("add-spell-row-searing-smite-add")).toBeTruthy();
	});

	it("adds a spell from the picker", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("spells-add"));
		expect(await screen.findByTestId("add-spell")).toBeTruthy();
		fireEvent.changeText(screen.getByTestId("add-spell-search"), "hero");
		expect(screen.queryByTestId("add-spell-row-bless")).toBeNull();
		fireEvent.press(screen.getByTestId("add-spell-row-heroism-add"));
		await waitFor(() => expect(known()).toContainEqual(paladinSpell("heroism")));
		expect(await screen.findByTestId("add-spell-row-heroism-known")).toBeTruthy();
		fireEvent.press(screen.getByTestId("add-spell-close"));
		await waitFor(() => expect(screen.queryByTestId("add-spell")).toBeNull());
		expect(screen.getByTestId(`spell-${PALADIN}-heroism`, hidden)).toBeTruthy();
	});
});

describe("spells picked for Magical Discoveries", () => {
	const BARD = "srd-2024_bard";
	const LORE_BARD: CharacterClass = { id: "k2", characterId: "c1", classId: BARD, subclassId: "lore", level: 6, order: 0 };

	/**
	 * A spell the Bard picked for the feature.
	 *
	 * @param contentId - The spell.
	 * @param featureId - The feature.
	 * @param first - The spell picked first, when this one was swapped in for it.
	 * @returns The entry.
	 */
	const picked = (contentId: string, featureId = "discoveries", first?: string): KnownSpellEntry => ({
		contentId,
		isPrepared: false,
		alwaysPrepared: true,
		source: "class",
		sourceClassId: BARD,
		usesSlot: true,
		pickedFor: { featureId, name: "Magical Discoveries", ...(first ? { first } : {}) },
	});

	/** Opens the Swap window from a spell's card. */
	const openSwap = async () => {
		fireEvent.press(screen.getByTestId(`spell-${BARD}-hellish-rebuke-name`));
		fireEvent.press(await screen.findByLabelText("Swap"));
		await screen.findByTestId("swap-spell");
	};

	it("says where the spell comes from, and a long press opens its card instead of dropping the star", async () => {
		seed({ knownSpells: [picked("hellish-rebuke")] }, [LORE_BARD]);
		await renderPane();
		fireEvent(screen.getByTestId(`spell-${BARD}-hellish-rebuke-state`), "longPress");
		expect(await screen.findByTestId("spell-detail")).toBeTruthy();
		expect(screen.getByText(/ALWAYS PREPARED: MAGICAL DISCOVERIES/)).toBeTruthy();
		expect(screen.queryByLabelText("Remove")).toBeNull();
		expect(known()).toEqual([picked("hellish-rebuke")]);
		// Screen readers hear what the long press really does.
		expect(screen.getByTestId(`spell-${BARD}-hellish-rebuke-state`, hidden).props.accessibilityActions).toEqual(expect.arrayContaining([expect.objectContaining({ label: "Show spell details" })]));
	});

	it("swaps it for a spell from the feature's lists, of a level the Bard can cast", async () => {
		seed({ knownSpells: [picked("hellish-rebuke"), picked("fire-bolt")] }, [LORE_BARD]);
		await renderPane();
		await openSwap();
		// Bless is only on the Paladin's list here, and Wish needs level 9 slots.
		expect(screen.queryByTestId("add-spell-row-bless")).toBeNull();
		expect(screen.queryByTestId("add-spell-row-wish")).toBeNull();
		expect(screen.getByTestId("add-spell-row-fire-bolt-known")).toBeTruthy();
		fireEvent.press(screen.getByTestId("add-spell-row-fireball-add"));
		await waitFor(() => expect(known()).toEqual([picked("fireball", undefined, "hellish-rebuke"), picked("fire-bolt")]));
		await waitFor(() => expect(screen.queryByTestId("swap-spell")).toBeNull());
		expect(screen.getByLabelText("Fireball, always prepared")).toBeTruthy();
	});

	it("lets the player go past the feature's lists with All spells", async () => {
		seed({ knownSpells: [picked("hellish-rebuke")] }, [LORE_BARD]);
		await renderPane();
		await openSwap();
		fireEvent.press(screen.getByTestId("add-spell-scope-all"));
		expect(within(screen.getByTestId("add-spell-row-wish")).getByText("off-list")).toBeTruthy();
		// From the new spell's own card too.
		fireEvent.press(screen.getByTestId("add-spell-row-bless-name"));
		fireEvent.press(within(await screen.findByTestId("spell-detail")).getByLabelText("Swap in"));
		await waitFor(() => expect(known()).toEqual([picked("bless", undefined, "hellish-rebuke")]));
	});

	it("keeps the window open and says so when a swap or removal can't be saved", async () => {
		seed({ knownSpells: [picked("hellish-rebuke")] }, [LORE_BARD]);
		await renderPane();
		await openSwap();
		jest.mocked(charDb.saveCharacterState).mockRejectedValueOnce(new Error("locked"));
		await act(async () => fireEvent.press(screen.getByTestId("add-spell-row-fireball-add")));
		expect(screen.getByTestId("swap-spell-error")).toBeTruthy();
		expect(screen.getByTestId("swap-spell", hidden)).toBeTruthy();
		expect(known()).toEqual([picked("hellish-rebuke")]);
	});

	it("can remove it, and Cancel changes nothing", async () => {
		seed({ knownSpells: [picked("hellish-rebuke")] }, [LORE_BARD]);
		await renderPane();
		await openSwap();
		fireEvent.press(screen.getByLabelText("Cancel"));
		expect(known()).toEqual([picked("hellish-rebuke")]);
		await waitFor(() => expect(screen.queryByTestId("swap-spell")).toBeNull());
		await openSwap();
		fireEvent.press(screen.getByLabelText("Remove"));
		await waitFor(() => expect(known()).toEqual([]));
	});

	it("offers every spell when the feature isn't in the content", async () => {
		seed({ knownSpells: [picked("hellish-rebuke", "gone")] }, [LORE_BARD]);
		await renderPane();
		await openSwap();
		expect(screen.queryByTestId("add-spell-scope-list")).toBeNull();
		expect(screen.getByTestId("add-spell-row-wish-add")).toBeTruthy();
		expect(screen.queryByText("off-list")).toBeNull();
	});
});
