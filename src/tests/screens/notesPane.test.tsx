/**
 * Component tests for the Notes pane (Phase 9.6d): Features & Traits (groups,
 * expanding, pin, own text, tracked uses shared with Resources, hide, custom
 * features), Proficiencies & Languages, the Character box (inline details and
 * cards) and the Journal (new note, search, tags, pin, delete). Character and
 * content tables are mocked; the stores are real.
 */

import React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { PopupProvider } from "../../components/ui/Popup";
import { NotesPane } from "../../screens/sheet/NotesPane";
import { saveDetail } from "../../components/notes/CharacterBox";
import { addCustomFeature, saveFeatureOverride } from "../../components/notes/featurePopups";
import { activeNumbersWith, useCharacterStore } from "../../store/characterStore";
import { resolveMechanicalEffects } from "../../engine/mechanicalEffects";
import { EMPTY_COMBAT } from "../../engine/vitals";
import type { CharacterFeature, CharacterNote, CharacterState } from "../../types/character";
import * as charDb from "../../db/characterDb";

const mockNavigate = jest.fn();
jest.mock("@react-navigation/native", () => ({ ...jest.requireActual("@react-navigation/native"), useNavigation: () => ({ navigate: mockNavigate }) }));

jest.mock("../../db/characterDb", () => ({
	saveCharacterState: jest.fn(async () => {}),
	saveCharacterSettings: jest.fn(async () => {}),
	getCharacterSettings: jest.fn(async () => ({ cardTint: "blue" })),
	getCharacterState: jest.fn(async () => ({ currentHp: 9, classResources: { other: { current: 1, max: 2 } } })),
	updateCharacterIdentity: jest.fn(async () => {}),
	upsertNote: jest.fn(async () => {}),
	removeNote: jest.fn(async () => {}),
	getCharacterNotes: jest.fn(async () => []),
	addCharacterFeature: jest.fn(async () => "f-new"),
	removeCharacterFeature: jest.fn(async () => {}),
}));

jest.mock("../../db/contentDb", () => {
	const rows: Record<string, Record<string, unknown>> = {
		"contentClasses:paladin": {
			id: "paladin",
			name: "Paladin",
			hitDie: 10,
			savingThrowProficiencies: '["wisdom","charisma"]',
			progression: JSON.stringify([
				{ level: 1, featureId: "loh" },
				{ level: 6, featureId: "aura" },
				{ level: 10, featureId: "courage" },
			]),
		},
		"contentSubclasses:devotion": { id: "devotion", name: "Oath of Devotion", progression: '[{"level":3,"featureId":"sacred"}]' },
		"contentRaces:dwarf": { id: "dwarf", name: "Mountain Dwarf", speed: 30, size: "medium", featureIds: '["size","dark"]' },
		"contentBackgrounds:soldier": {
			id: "soldier",
			name: "Soldier",
			skillProficiencies: "[]",
			toolProficiencies: '["Gaming set"]',
			featureIds: '["alert"]',
		},
		"contentFeatures:loh": { id: "loh", name: "Lay On Hands", description: "Your blessed touch can heal wounds. More text." },
		"contentFeatures:aura": { id: "aura", name: "Aura of Protection", description: "Allies add your Charisma modifier to saves." },
		"contentFeatures:courage": { id: "courage", name: "Aura of Courage", description: "Not yet." },
		"contentFeatures:sacred": { id: "sacred", name: "Sacred Weapon", description: "Imbue a weapon." },
		"contentFeatures:size": { id: "size", name: "Size", description: "Medium." },
		"contentFeatures:dark": { id: "dark", name: "Darkvision", description: "You see in the dark." },
		"contentFeatures:alert": { id: "alert", name: "Alert", description: "Add your proficiency bonus to initiative." },
	};
	return {
		getById: jest.fn(async (table: string, id: string) => rows[`${table}:${id}`] ?? null),
		getAll: jest.fn(async () => []),
	};
});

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
 * A journal note.
 *
 * @param id - Id.
 * @param extra - Fields to change.
 * @returns The note.
 */
function note(id: string, extra: Partial<CharacterNote> = {}): CharacterNote {
	return { id, characterId: "c1", title: id, body: "", sortOrder: 0, updatedAt: 0, tags: [], pinned: false, noteDate: null, sessionNumber: null, ...extra };
}

/**
 * Puts a level 6 Oath of Devotion paladin (Mountain Dwarf, Soldier) in the store.
 * Reloading the character (after adding a feature) reads the mocked feature rows.
 *
 * @param notes - Journal notes.
 * @param features - Custom feature rows.
 */
function seed(notes: CharacterNote[] = [], features: CharacterFeature[] = []) {
	useCharacterStore.setState({
		activeCharacterId: "c1",
		activeCharacter: {
			id: "c1",
			name: "Drake",
			raceId: "dwarf",
			subraceId: null,
			backgroundId: "soldier",
			baseAbilityScores: { STR: 16, DEX: 10, CON: 14, INT: 8, WIS: 10, CHA: 16 },
			details: { alignment: "Lawful Good" },
		} as never,
		activeState: makeState(),
		activeClasses: [{ id: "k1", characterId: "c1", classId: "paladin", subclassId: "devotion", level: 6, order: 0 }],
		activeFeatures: features,
		// With +2 Constitution a level, the 52 below.
		activeHpRolls: [10, 6, 6, 6, 6, 6].map((rollValue, i) => ({ id: `h${i}`, characterId: "c1", classId: "paladin", characterLevel: i + 1, method: "average", rollValue, conModifierSnapshot: 2 })),
		activeNotes: notes,
		resolvedEffects: resolveMechanicalEffects([], 6),
		effectiveScores: { STR: 16, DEX: 10, CON: 14, INT: 8, WIS: 10, CHA: 16 },
		computedMaxHp: 52,
		characterLevel: 6,
		activeSettings: {},
		loadCharacter: jest.fn(async () => {
			const added = (charDb.addCharacterFeature as jest.Mock).mock.calls.map(([f], i) => ({ ...f, id: i === 0 ? "f-new" : `f-${i}` }));
			useCharacterStore.setState({ activeFeatures: added });
		}),
	});
}

/** The current state and settings in the store. */
const store = () => useCharacterStore.getState();

/**
 * Renders the pane in a popup host and lets content load.
 */
async function renderPane() {
	render(
		<PopupProvider>
			<NotesPane />
		</PopupProvider>,
	);
	await act(async () => {});
	await act(async () => {});
}

/**
 * Long-presses an element and lets the popup open.
 *
 * @param testID - The element.
 */
function longPress(testID: string) {
	fireEvent(screen.getByTestId(testID), "longPress");
}

beforeEach(() => {
	jest.clearAllMocks();
	seed();
});

describe("Features & Traits", () => {
	it("groups features by source with levels, badges and summaries, leaving out stat traits", async () => {
		await renderPane();
		expect(screen.getByTestId("feature-group-class-paladin")).toHaveTextContent(/Paladin · Oath of Devotion.*CLASS 6/);
		expect(screen.getByTestId("feature-group-species")).toHaveTextContent(/Mountain Dwarf/);
		expect(screen.getByTestId("feature-group-background")).toHaveTextContent(/Soldier · Alert/);
		expect(screen.getByTestId("feature-sacred")).toHaveTextContent(/L3.*Sacred Weapon.*Imbue a weapon\..*Oath/);
		expect(screen.getByTestId("feature-loh")).toHaveTextContent(/L1.*Lay On Hands.*Your blessed touch can heal wounds\./);
		expect(screen.queryByTestId("feature-courage")).toBeNull();
		expect(screen.queryByTestId("feature-size")).toBeNull();
		expect(screen.getByTestId("feature-dark")).toBeTruthy();
	});

	it("expands a row to its full text and closes it again", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("feature-loh"));
		expect(screen.getByTestId("feature-loh-detail")).toHaveTextContent("Your blessed touch can heal wounds. More text.");
		fireEvent.press(screen.getByTestId("feature-loh"));
		expect(screen.queryByTestId("feature-loh-detail")).toBeNull();
	});

	it("pins a feature to the top and unpins it", async () => {
		await renderPane();
		longPress("feature-aura");
		await act(async () => fireEvent.press(screen.getByTestId("feature-action-pin")));
		expect(store().activeSettings.featureOverrides).toEqual({ aura: { pinned: true } });
		expect(charDb.saveCharacterSettings).toHaveBeenCalledWith("c1", { featureOverrides: { aura: { pinned: true } } });
		expect(within(screen.getByTestId("feature-group-pinned")).getByText("Pinned")).toBeTruthy();
		longPress("feature-aura");
		expect(screen.getByTestId("feature-action-pin")).toHaveTextContent(/Unpin/);
		await act(async () => fireEvent.press(screen.getByTestId("feature-action-pin")));
		expect(store().activeSettings.featureOverrides).toEqual({});
		expect(screen.queryByTestId("feature-group-pinned")).toBeNull();
	});

	it("saves the player's own text and restores the rules text", async () => {
		await renderPane();
		longPress("feature-aura");
		fireEvent.press(screen.getByTestId("feature-action-edit"));
		fireEvent.changeText(screen.getByTestId("feature-edit-text"), "My allies get +3 on saves.");
		await act(async () => fireEvent.press(screen.getByTestId("feature-edit-save")));
		fireEvent.press(screen.getByTestId("feature-aura"));
		expect(screen.getByTestId("feature-aura-detail")).toHaveTextContent(/My allies get \+3 on saves\..*Your own wording\./);
		longPress("feature-aura");
		await act(async () => fireEvent.press(screen.getByTestId("feature-action-restore")));
		expect(screen.getByTestId("feature-aura-detail")).toHaveTextContent("Allies add your Charisma modifier to saves.");
	});

	it("tracks uses as a resource, spends them here, and stops tracking", async () => {
		await renderPane();
		longPress("feature-loh");
		fireEvent.press(screen.getByTestId("feature-action-uses"));
		fireEvent.press(screen.getByTestId("feature-uses-max-plus"));
		fireEvent.press(screen.getByTestId("feature-uses-reset-shortRest"));
		await act(async () => fireEvent.press(screen.getByTestId("feature-uses-save")));
		expect(store().activeSettings.featureOverrides).toEqual({ loh: { uses: { name: "Lay On Hands", max: 2, resetOn: "shortRest" } } });
		expect(store().resolvedEffects!.resources).toEqual([
			expect.objectContaining({ resourceKey: "feature:loh", displayName: "Lay On Hands", maxFormula: "2", resetOn: "shortRest" }),
		]);
		expect(store().activeState!.classResources["feature:loh"]).toEqual({ current: 2, max: 2 });
		expect(screen.getByTestId("feature-loh")).toHaveTextContent(/Resource/);

		fireEvent.press(screen.getByTestId("feature-loh"));
		await act(async () => fireEvent.press(screen.getByTestId("feature-loh-uses-1")));
		expect(store().activeState!.classResources["feature:loh"].current).toBeLessThan(2);

		longPress("feature-loh");
		fireEvent.press(screen.getByTestId("feature-action-uses"));
		await act(async () => fireEvent.press(screen.getByTestId("feature-uses-stop")));
		expect(store().activeSettings.featureOverrides).toEqual({});
		expect(store().activeState!.classResources["feature:loh"]).toBeUndefined();
		expect(store().resolvedEffects!.resources).toEqual([]);
	});

	it("hides a feature and shows it again from Show hidden", async () => {
		await renderPane();
		longPress("feature-dark");
		await act(async () => fireEvent.press(screen.getByTestId("feature-action-hide")));
		expect(screen.queryByTestId("feature-dark")).toBeNull();
		fireEvent.press(screen.getByTestId("feature-show-hidden"));
		expect(screen.getByTestId("feature-dark")).toBeTruthy();
		longPress("feature-dark");
		await act(async () => fireEvent.press(screen.getByTestId("feature-action-hide")));
		expect(store().activeSettings.featureOverrides).toEqual({});
		expect(screen.queryByTestId("feature-show-hidden")).toBeNull();
	});

	it("adds a custom feature with uses, then deletes it", async () => {
		await renderPane();
		fireEvent.press(screen.getByTestId("feature-add"));
		expect(screen.getByTestId("feature-new-add")).toBeDisabled();
		fireEvent.changeText(screen.getByTestId("feature-new-name"), "Blessing of the Forge");
		fireEvent.changeText(screen.getByTestId("feature-new-source"), "Boon (DM)");
		fireEvent(screen.getByTestId("feature-new-uses"), "press");
		fireEvent.changeText(screen.getByTestId("feature-new-description"), "Once per day, mend an item.");
		await act(async () => fireEvent.press(screen.getByTestId("feature-new-add")));
		await act(async () => {});
		expect(charDb.addCharacterFeature).toHaveBeenCalledWith(
			expect.objectContaining({ grantSource: "manual", name: "Blessing of the Forge", description: "Once per day, mend an item.", chosenOptions: { customSource: "Boon (DM)" } }),
		);
		expect(store().activeSettings.featureOverrides).toEqual({
			"custom:f-new": { uses: { name: "Blessing of the Forge", max: 1, resetOn: "longRest" } },
		});
		expect(screen.getByTestId("feature-custom:f-new")).toHaveTextContent(/Blessing of the Forge.*Boon \(DM\) · Once per day, mend an item\..*Resource/);

		longPress("feature-custom:f-new");
		fireEvent.press(screen.getByTestId("feature-action-delete"));
		await act(async () => fireEvent.press(within(screen.getByTestId("feature-delete")).getByText("Delete")));
		await act(async () => {});
		expect(charDb.removeCharacterFeature).toHaveBeenCalledWith("f-new");
		expect(store().activeSettings.featureOverrides).toEqual({});
	});
});

describe("Switching effects off", () => {
	const BLESSED = {
		id: "b1", characterId: "c1", grantSource: "manual", sourceContentId: null, grantedById: null, grantedAtLevel: null, isAutomatic: false, chosenOptions: null, snapshot: null, name: "Blessed", description: "Lucky you.",
		mechanicalEffectsOverride: [
			{ type: "AbilityScoreBonus", id: "s", ability: "STR", amount: 2 },
			{ type: "FlatBonus", id: "i", target: "initiative", amount: 5 },
		],
	} as never;

	it("switches one effect or the whole feature off and on, and marks the row", async () => {
		seed([], [BLESSED]);
		await renderPane();
		longPress("feature-custom:b1");
		fireEvent.press(screen.getByTestId("feature-action-effects"));
		const popup = screen.getByTestId("feature-effects");
		expect(within(popup).getByText("+2 Strength")).toBeTruthy();
		expect(within(popup).getByText("Lucky you.")).toBeTruthy();

		await act(async () => fireEvent.press(screen.getByTestId("feature-effect-0")));
		expect(store().activeSettings.featureOverrides).toEqual({ "custom:b1": { effectsOff: ["score:STR"] } });
		expect(store().effectiveScores?.STR).toBe(16);
		expect(screen.getByText("Some effects off", { includeHiddenElements: true })).toBeTruthy();

		await act(async () => fireEvent.press(screen.getByTestId("feature-effects-all")));
		expect(store().resolvedEffects?.flatBonuses.initiative).toBe(0);
		expect(screen.getByText("Effects off", { includeHiddenElements: true })).toBeTruthy();

		// The single switch keeps its place while the whole feature is off.
		await act(async () => fireEvent.press(screen.getByTestId("feature-effects-all")));
		expect(store().activeSettings.featureOverrides).toEqual({ "custom:b1": { effectsOff: ["score:STR"] } });
		await act(async () => fireEvent.press(screen.getByTestId("feature-effect-0")));
		expect(store().activeSettings.featureOverrides).toEqual({});
		expect(store().effectiveScores?.STR).toBe(18);
	});

	it("keeps both of two quick switches", async () => {
		seed([], [BLESSED]);
		await renderPane();
		longPress("feature-custom:b1");
		fireEvent.press(screen.getByTestId("feature-action-effects"));
		await act(async () => {
			fireEvent.press(screen.getByTestId("feature-effect-0"));
			fireEvent.press(screen.getByTestId("feature-effect-1"));
		});
		expect(store().activeSettings.featureOverrides?.["custom:b1"].effectsOff).toEqual(["score:STR", "flat:initiative:"]);
	});

	it("says so when a switch can't be saved, and leaves it as it was", async () => {
		seed([], [BLESSED]);
		// The numbers with Blessed counted, as opening the character works them out.
		useCharacterStore.setState(activeNumbersWith({}));
		await renderPane();
		longPress("feature-custom:b1");
		fireEvent.press(screen.getByTestId("feature-action-effects"));
		jest.mocked(charDb.saveCharacterSettings).mockRejectedValueOnce(new Error("locked"));
		await act(async () => fireEvent.press(screen.getByTestId("feature-effect-0")));
		expect(screen.getByTestId("feature-effects-failed")).toBeTruthy();
		expect(store().activeSettings.featureOverrides ?? {}).toEqual({});
		expect(store().effectiveScores?.STR).toBe(18);
		// The next one that works takes the message away.
		await act(async () => fireEvent.press(screen.getByTestId("feature-effect-0")));
		expect(screen.queryByTestId("feature-effects-failed")).toBeNull();
		expect(store().effectiveScores?.STR).toBe(16);
	});

	it("has no Effects action for a feature that changes nothing", async () => {
		await renderPane();
		longPress("feature-loh");
		expect(screen.queryByTestId("feature-action-effects")).toBeNull();
	});
});

describe("Added feats", () => {
	it("removes a feat added from the Compendium, after asking", async () => {
		const added = { id: "fa", characterId: "c1", grantSource: "feat", sourceContentId: "gwm", grantedById: null, grantedAtLevel: 6, isAutomatic: false, chosenOptions: null, mechanicalEffectsOverride: null, snapshot: { name: "Great Weapon Master", text: "Heavy hits.", mechanicalEffects: null }, name: "Great Weapon Master", description: "Heavy hits." };
		seed([], [added as never]);
		await renderPane();
		longPress("feature-saved:fa");
		expect(screen.queryByTestId("feature-action-hide")).toBeNull();
		fireEvent.press(screen.getByTestId("feature-action-remove"));
		await act(async () => fireEvent.press(within(screen.getByTestId("feature-remove")).getByText("Remove")));
		await act(async () => {});
		expect(charDb.removeCharacterFeature).toHaveBeenCalledWith("fa");
	});

	it("keeps the feat's settings and says so when removing fails", async () => {
		const added = { id: "fa", characterId: "c1", grantSource: "feat", sourceContentId: "gwm", grantedById: null, grantedAtLevel: 6, isAutomatic: false, chosenOptions: null, mechanicalEffectsOverride: null, snapshot: { name: "Great Weapon Master", text: "Heavy hits.", mechanicalEffects: null }, name: "Great Weapon Master", description: "Heavy hits." };
		seed([], [added as never]);
		useCharacterStore.setState({ activeSettings: { featureOverrides: { "saved:fa": { pinned: true } } } as never });
		jest.mocked(charDb.removeCharacterFeature).mockRejectedValueOnce(new Error("locked"));
		await renderPane();
		longPress("feature-saved:fa");
		fireEvent.press(screen.getByTestId("feature-action-remove"));
		await act(async () => fireEvent.press(within(screen.getByTestId("feature-remove")).getByText("Remove")));
		await act(async () => {});
		expect(await screen.findByTestId("feature-remove-failed")).toBeTruthy();
		expect(store().activeSettings.featureOverrides).toEqual({ "saved:fa": { pinned: true } });
	});

	it("leads from a feat picked for a level to the choices window, where it can be taken back", async () => {
		const picked = { id: "fa", characterId: "c1", grantSource: "feat", sourceContentId: "gwm", grantedById: null, grantedAtLevel: 4, isAutomatic: true, chosenOptions: { via: "asi", slotKey: "paladin:asi:4", summary: "Great Weapon Master" }, mechanicalEffectsOverride: null, snapshot: null, name: "Great Weapon Master", description: "Heavy hits." };
		seed([], [picked as never]);
		await renderPane();
		longPress("feature-loh");
		expect(screen.queryByTestId("feature-action-take-back")).toBeNull();
		fireEvent.press(screen.getByTestId("feature-actions-close"));
		longPress("feature-saved:fa");
		fireEvent.press(screen.getByTestId("feature-action-take-back"));
		expect(mockNavigate).toHaveBeenCalledWith("OpenChoices", { characterId: "c1" });
	});

	it("offers only Hide, not Remove, for a background's feat", async () => {
		await renderPane();
		longPress("feature-dark");
		expect(screen.getByTestId("feature-action-hide")).toBeTruthy();
		expect(screen.queryByTestId("feature-action-remove")).toBeNull();
	});
});

describe("Proficiencies and Character", () => {
	it("lists armor, weapons, tools and languages", async () => {
		await renderPane();
		expect(screen.getByTestId("proficiency-armor")).toHaveTextContent(/All armor, shields/);
		expect(screen.getByTestId("proficiency-weapons")).toHaveTextContent(/Simple, martial/);
		expect(screen.getByTestId("proficiency-tools")).toHaveTextContent(/Gaming set/);
		expect(screen.getByTestId("proficiency-languages")).toHaveTextContent(/Common/);
	});

	it("edits a detail inline and a card in its editor", async () => {
		await renderPane();
		expect(screen.getByTestId("character-background")).toHaveTextContent("Soldier");
		expect(screen.getByTestId("character-detail-alignment").props.value).toBe("Lawful Good");
		fireEvent.changeText(screen.getByTestId("character-detail-age"), "52");
		await act(async () => fireEvent(screen.getByTestId("character-detail-age"), "endEditing"));
		expect(charDb.updateCharacterIdentity).toHaveBeenCalledWith("c1", { details: { alignment: "Lawful Good", age: "52" } });

		expect(screen.getByTestId("character-card-appearance")).toHaveTextContent(/\[Tap to write how Drake looks\]/);
		fireEvent.press(screen.getByTestId("character-card-bonds"));
		expect(screen.getByTestId("card-editor-text").props.placeholder).toBe("[Write what ties Drake to the world]");
		fireEvent.changeText(screen.getByTestId("card-editor-text"), "My clan's honor.");
		await act(async () => fireEvent.press(screen.getByTestId("card-editor-save")));
		expect(store().activeCharacter!.details).toEqual({ alignment: "Lawful Good", age: "52", bonds: "My clan's honor." });
		expect(screen.getByTestId("character-card-bonds")).toHaveTextContent(/My clan's honor\./);
	});
});

describe("saveDetail", () => {
	it("keeps both fields when two saves overlap", async () => {
		let release = () => {};
		(charDb.updateCharacterIdentity as jest.Mock).mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
		const first = saveDetail("age", "52");
		const second = saveDetail("faith", "Moradin");
		await act(async () => {
			// Wait for the first (queued) save to start writing, then let it finish.
			while (!(charDb.updateCharacterIdentity as jest.Mock).mock.calls.length) await Promise.resolve();
			expect(charDb.updateCharacterIdentity).toHaveBeenCalledTimes(1);
			release();
			await Promise.all([first, second]);
		});
		expect(charDb.updateCharacterIdentity).toHaveBeenCalledTimes(2);
		expect(charDb.updateCharacterIdentity).toHaveBeenLastCalledWith("c1", { details: { alignment: "Lawful Good", age: "52", faith: "Moradin" } });
		expect(store().activeCharacter!.details).toEqual({ alignment: "Lawful Good", age: "52", faith: "Moradin" });
	});
});

describe("saveDetail across characters", () => {
	it("writes a queued edit to the character it was made on, after switching", async () => {
		let release = () => {};
		(charDb.updateCharacterIdentity as jest.Mock).mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
		const first = saveDetail("age", "52");
		const second = saveDetail("faith", "Moradin");
		useCharacterStore.setState({ activeCharacter: { ...store().activeCharacter!, id: "c2", details: { age: "19" } } });
		await act(async () => {
			while (!(charDb.updateCharacterIdentity as jest.Mock).mock.calls.length) await Promise.resolve();
			release();
			await Promise.all([first, second]);
		});
		expect((charDb.updateCharacterIdentity as jest.Mock).mock.calls).toEqual([
			["c1", { details: { alignment: "Lawful Good", age: "52" } }],
			["c1", { details: { alignment: "Lawful Good", age: "52", faith: "Moradin" } }],
		]);
		expect(store().activeCharacter!.details).toEqual({ age: "19" });
	});
});

describe("saveFeatureOverride", () => {
	it("keeps both changes when two saves overlap", async () => {
		let release = () => {};
		(charDb.saveCharacterSettings as jest.Mock).mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
		const first = saveFeatureOverride("aura", { pinned: true });
		const second = saveFeatureOverride("loh", { pinned: true });
		await act(async () => {
			while (!(charDb.saveCharacterSettings as jest.Mock).mock.calls.length) await Promise.resolve();
			release();
			await Promise.all([first, second]);
		});
		expect(store().activeSettings.featureOverrides).toEqual({ aura: { pinned: true }, loh: { pinned: true } });
		expect(charDb.saveCharacterSettings).toHaveBeenLastCalledWith("c1", { featureOverrides: { aura: { pinned: true }, loh: { pinned: true } } });
	});

	it("saves a queued change to the character it was made on, after switching", async () => {
		let release = () => {};
		(charDb.saveCharacterSettings as jest.Mock).mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
		const first = saveFeatureOverride("aura", { pinned: true });
		const second = saveFeatureOverride("loh", { hidden: true });
		useCharacterStore.setState({ activeCharacterId: "c2", activeSettings: { cardTint: "red" } });
		await act(async () => {
			while (!(charDb.saveCharacterSettings as jest.Mock).mock.calls.length) await Promise.resolve();
			release();
			await Promise.all([first, second]);
		});
		expect((charDb.saveCharacterSettings as jest.Mock).mock.calls.at(-1)).toEqual([
			"c1",
			{ cardTint: "blue", featureOverrides: { aura: { pinned: true }, loh: { hidden: true } } },
		]);
		expect(store().activeSettings).toEqual({ cardTint: "red" });
	});
});

describe("saveSettings", () => {
	it("updates the store before writing, so another settings change keeps a pending pin", async () => {
		let release = () => {};
		(charDb.saveCharacterSettings as jest.Mock).mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
		const pinning = saveFeatureOverride("aura", { pinned: true });
		await act(async () => {
			while (!(charDb.saveCharacterSettings as jest.Mock).mock.calls.length) await Promise.resolve();
		});
		// A pane layout change copies the settings while the pin is still being written.
		const layout = store().saveSettings({ ...store().activeSettings, paneLayout: { phone: ["notes"] } });
		await act(async () => {
			release();
			await Promise.all([pinning, layout]);
		});
		expect((charDb.saveCharacterSettings as jest.Mock).mock.calls.at(-1)).toEqual([
			"c1",
			{ featureOverrides: { aura: { pinned: true } }, paneLayout: { phone: ["notes"] } },
		]);
	});
});

describe("addCustomFeature", () => {
	it("tracks the new feature's uses on the character it was added to, after switching", async () => {
		let release = (_id: string) => {};
		(charDb.addCharacterFeature as jest.Mock).mockImplementationOnce(() => new Promise<string>((r) => (release = r)));
		const adding = addCustomFeature({ name: "Lucky", source: "", description: "", uses: { max: 3, resetOn: "longRest" } });
		useCharacterStore.setState({ activeCharacterId: "c2", activeSettings: { cardTint: "red" } });
		await act(async () => {
			release("f9");
			await adding;
		});
		expect((charDb.saveCharacterSettings as jest.Mock).mock.calls.at(-1)).toEqual([
			"c1",
			{ cardTint: "blue", featureOverrides: { "custom:f9": { uses: { name: "Lucky", max: 3, resetOn: "longRest" } } } },
		]);
		expect(store().activeSettings).toEqual({ cardTint: "red" });
		// The pool goes on c1's saved state, not the open character's.
		expect(charDb.saveCharacterState).toHaveBeenCalledWith("c1", {
			currentHp: 9,
			classResources: { other: { current: 1, max: 2 }, "feature:custom:f9": { current: 3, max: 3 } },
		});
		expect(store().activeState!.classResources).toEqual({});
	});
});

describe("Journal", () => {
	it("shows the empty state, and a new note fills in the date, session and Session tag", async () => {
		(charDb.getCharacterNotes as jest.Mock).mockImplementation(async () =>
			(charDb.upsertNote as jest.Mock).mock.calls.map(([n]) => ({ ...n, updatedAt: 1 })),
		);
		await renderPane();
		expect(screen.getByTestId("journal-empty")).toBeTruthy();
		fireEvent.press(screen.getByTestId("journal-new"));
		expect(screen.getByTestId("note-title").props.value).toBe("Session 1 · ");
		expect(screen.getByTestId("note-session").props.value).toBe("1");
		expect(screen.getByTestId("note-date")).toHaveTextContent(/\(today\)/);
		fireEvent.changeText(screen.getByTestId("note-title"), "Session 1 · Phandalin");
		fireEvent.press(screen.getByTestId("note-tag-NPC"));
		fireEvent.press(screen.getByTestId("note-tag-add"));
		fireEvent.changeText(screen.getByTestId("note-tag-input"), "Zhentarim");
		fireEvent(screen.getByTestId("note-tag-input"), "submitEditing");
		fireEvent.changeText(screen.getByTestId("note-body"), "Met Sister Garaele.");
		await act(async () => fireEvent.press(screen.getByTestId("note-save")));
		expect(charDb.upsertNote).toHaveBeenCalledWith(
			expect.objectContaining({ title: "Session 1 · Phandalin", body: "Met Sister Garaele.", tags: ["Session", "NPC", "Zhentarim"], sessionNumber: 1, pinned: false }),
		);
		const saved = (charDb.upsertNote as jest.Mock).mock.calls[0][0];
		expect(screen.getByTestId(`journal-note-${saved.id}`)).toHaveTextContent(/Session 1 · Phandalin.*S1.*Met Sister Garaele\./);
		expect(screen.getByTestId("journal-tag-Zhentarim")).toBeTruthy();
	});

	it("searches and filters by tag, pinned notes first", async () => {
		seed([
			note("n1", { title: "Session 12 · The flooded mine", body: "A sealed door", tags: ["Session", "Place"], noteDate: 2 }),
			note("n2", { title: "The debt", body: "Owe Davil 200 gp", tags: ["Quest"], pinned: true, noteDate: 1 }),
		]);
		await renderPane();
		/**
		 * The listed notes' test ids, in order.
		 *
		 * @returns The ids.
		 */
		const titles = () => screen.getAllByTestId(/^journal-note-/).map((n) => n.props.testID);
		expect(titles()).toEqual(["journal-note-n2", "journal-note-n1"]);
		expect(screen.getByTestId("journal-note-n2")).toHaveTextContent(/pinned/);
		fireEvent.changeText(screen.getByTestId("journal-search"), "door");
		expect(titles()).toEqual(["journal-note-n1"]);
		fireEvent.press(screen.getByTestId("journal-tag-Quest"));
		expect(screen.getByTestId("journal-no-match")).toBeTruthy();
		fireEvent.changeText(screen.getByTestId("journal-search"), "");
		expect(titles()).toEqual(["journal-note-n2"]);
		fireEvent.press(screen.getByTestId("journal-tag-all"));
		expect(titles()).toHaveLength(2);
	});

	it("opens a note, pins it from the long press, and deletes it", async () => {
		seed([note("n1", { title: "The debt", body: "Owe Davil 200 gp", tags: ["Quest"], noteDate: 0, sessionNumber: 3 })]);
		await renderPane();
		fireEvent.press(screen.getByTestId("journal-note-n1"));
		expect(screen.getByTestId("note-view-body")).toHaveTextContent("Owe Davil 200 gp");
		fireEvent.press(screen.getByTestId("note-view-close"));

		longPress("journal-note-n1");
		await act(async () => fireEvent.press(screen.getByTestId("note-action-pin")));
		expect(charDb.upsertNote).toHaveBeenCalledWith(expect.objectContaining({ id: "n1", pinned: true, tags: ["Quest"], sessionNumber: 3 }));

		longPress("journal-note-n1");
		fireEvent.press(screen.getByTestId("note-action-delete"));
		await act(async () => fireEvent.press(within(screen.getByTestId("note-delete")).getByText("Delete")));
		expect(charDb.removeNote).toHaveBeenCalledWith("n1");
	});
});
