/**
 * Unit tests for adding Compendium entries to a character
 * (src/data/addToCharacter.ts): additions to one character run one at a
 * time, so quick repeated adds don't overwrite each other, and an item past
 * the character's drag limit is refused while the over-capacity rule is on.
 * A sheet that loads during an addition loads after it's saved, and a feat
 * the background grants isn't added again. Neither is a spell the class or
 * subclass always has prepared.
 */

import { getById, getByIds } from "../../db/contentDb";
import { addFeatTo, addItemTo, addSpellTo, oneAtATime } from "../../data/addToCharacter";
import { useCharacterStore } from "../../store/characterStore";
import * as charDb from "../../db/characterDb";
import { useSettingsStore } from "../../store/settingsStore";
import { loadRuleFeatures } from "../../data/ruleFeatures";
import type { CharacterState } from "../../types/character";
import type { ContentItem, ContentSpell } from "../../types/content";

let mockSaved: CharacterState;

jest.mock("../../data/ruleFeatures", () => ({ loadRuleFeatures: jest.fn(async () => []) }));

jest.mock("../../db/characterDb", () => ({
	getCharacterState: jest.fn(async () => {
		// A tick of delay, like a real read, so overlapping adds would read the same state.
		await new Promise((r) => setTimeout(r, 5));
		return mockSaved;
	}),
	saveCharacterState: jest.fn(async (_id: string, state: CharacterState) => {
		await new Promise((r) => setTimeout(r, 5));
		mockSaved = state;
	}),
	getAllCharacters: jest.fn(async () => []),
	getCharacter: jest.fn(async (id: string) => ({ id, raceId: null, baseAbilityScores: { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 } })),
	getCharacterClasses: jest.fn(async () => []),
	getCharacterFeatures: jest.fn(async () => []),
	getCharacterSettings: jest.fn(async () => ({})),
	getCharacterHpRolls: jest.fn(async () => []),
	getCharacterCompanions: jest.fn(async () => []),
	getCharacterTransforms: jest.fn(async () => []),
	getCharacterNotes: jest.fn(async () => []),
	addCharacterFeature: jest.fn(async () => "f1"),
}));

const ROPE = { id: "rope", name: "Rope", type: "adventuring-gear", weight: 5, description: null } as unknown as ContentItem;
const ANVIL = { id: "anvil", name: "Anvil", type: "adventuring-gear", weight: 400, description: null } as unknown as ContentItem;

jest.mock("../../db/contentDb", () => ({
	getAll: jest.fn(async () => [ROPE, ANVIL]),
	getById: jest.fn(async (table: string) => (table === "contentBackgrounds" ? { id: "criminal", featureIds: '["criminal_feat"]' } : null)),
	getByIds: jest.fn(async (table: string) => (table === "contentFeatures" ? [{ id: "criminal_feat", name: "Feat", description: "Alert" }] : [])),
}));

beforeEach(() => {
	mockSaved = { inventory: [], knownSpells: [], numberOverrides: {} } as unknown as CharacterState;
	jest.clearAllMocks();
});

describe("addItemTo", () => {
	it("keeps both of two adds started together", async () => {
		const [a, b] = await Promise.all([addItemTo("c1", "Theron", ROPE), addItemTo("c1", "Theron", ROPE)]);
		expect(a).toBe("Added Rope to Theron's inventory.");
		expect(b).toBe("Added Rope to Theron's inventory.");
		const total = mockSaved.inventory.filter((e) => e.itemContentId === "rope").reduce((n, e) => n + e.quantity, 0);
		expect(total).toBe(2);
		expect(charDb.saveCharacterState).toHaveBeenCalledTimes(2);
	});
});

describe("addItemTo and the drag limit", () => {
	it("refuses an item past the drag limit (Strength 10: 300 lb) and saves nothing", async () => {
		const msg = await addItemTo("c1", "Theron", ANVIL);
		expect(msg).toBe("Too heavy: that would take Theron past their 300 lb drag limit.");
		expect(charDb.saveCharacterState).not.toHaveBeenCalled();
	});

	it("counts Strength from the rules text of the character's class", async () => {
		// Strength 10 and 4 more: 420 lb, so the anvil that was too heavy fits.
		jest.mocked(loadRuleFeatures).mockResolvedValueOnce([{ id: "srd_primal-champion", name: "Primal Champion", text: "Your Strength and Constitution scores increase by 4, to a maximum of 25.", classLevel: 20, gainedAt: 20, tableValue: null }]);
		expect(await addItemTo("c1", "Theron", ANVIL)).toBe("Added Anvil to Theron's inventory.");
	});

	it("adds it anyway with the over-capacity rule off", async () => {
		useSettingsStore.setState({ settings: { overCapacityRule: false } as never });
		try {
			expect(await addItemTo("c1", "Theron", ANVIL)).toBe("Added Anvil to Theron's inventory.");
		} finally {
			useSettingsStore.setState({ settings: null });
		}
	});
});

describe("a sheet opened during an addition", () => {
	it("loads after the addition is saved, so it shows the new item", async () => {
		const adding = addItemTo("c1", "Theron", ROPE);
		const loading = useCharacterStore.getState().loadCharacter("c1");
		await Promise.all([adding, loading]);
		expect(useCharacterStore.getState().activeState?.inventory.some((e) => e.itemContentId === "rope")).toBe(true);
		useCharacterStore.getState().clearActiveCharacter();
	});
});

describe("addSpellTo and spells the class grants", () => {
	const PALADIN = { id: "pal", kind: "class" as const, name: "Paladin" };
	const SMITE = { id: "smite", name: "Divine Smite", level: 1 } as ContentSpell;
	const SHIELD = { id: "shield", name: "Shield of Faith", level: 1 } as ContentSpell;

	/**
	 * Makes the character a Paladin (Oath of Devotion) of a level, with Paladin's Smite at 2 and an oath spell at 3.
	 *
	 * @param level - The level.
	 */
	function paladin(level: number): void {
		jest.mocked(charDb.getCharacterClasses).mockResolvedValueOnce([{ id: "k", characterId: "c1", classId: "pal", subclassId: "devotion", level, order: 0 }]);
		jest.mocked(getById)
			.mockResolvedValueOnce({ id: "pal", progression: '[{"level":2,"featureId":"f_smite"}]' } as never)
			.mockResolvedValueOnce({ id: "devotion", progression: '[{"level":3,"featureId":"f_oath"}]' } as never);
		const rows = [
			{ id: "f_smite", name: "Paladin's Smite", description: "You always have the *Divine Smite* spell prepared." },
			{ id: "f_oath", name: "Oath Spells", description: "You always have the *Shield of Faith* spell prepared." },
		];
		// Once per read: at level 1 there are no features to read.
		if (level > 1) jest.mocked(getByIds).mockImplementationOnce(async (_table, ids) => rows.filter((r) => ids.includes(r.id)) as never);
	}

	it("says a class feature already gives it, and saves nothing", async () => {
		paladin(2);
		expect(await addSpellTo("c1", "Theron", SMITE, PALADIN)).toBe("Divine Smite is already in Theron's Paladin spells, always prepared through Paladin's Smite.");
		expect(charDb.saveCharacterState).not.toHaveBeenCalled();
	});

	it("checks the subclass too", async () => {
		paladin(3);
		expect(await addSpellTo("c1", "Theron", SHIELD, PALADIN)).toMatch(/always prepared through Oath Spells/);
		expect(charDb.saveCharacterState).not.toHaveBeenCalled();
	});

	it("adds it before the level that grants it", async () => {
		paladin(1);
		expect(await addSpellTo("c1", "Theron", SMITE, PALADIN)).toBe("Added Divine Smite to Theron's Paladin spells.");
		expect(mockSaved.knownSpells).toEqual([expect.objectContaining({ contentId: "smite", sourceClassId: "pal" })]);
	});

	it("still adds it to the species, which has its own free cast", async () => {
		expect(await addSpellTo("c1", "Theron", SMITE, { id: "species", kind: "species", name: "Human" })).toBe("Added Divine Smite to Theron's species spells.");
		expect(mockSaved.knownSpells).toHaveLength(1);
	});
});

describe("addFeatTo", () => {
	it("won't add a feat the character's background already grants", async () => {
		jest.mocked(charDb.getCharacter).mockResolvedValueOnce({ id: "c1", backgroundId: "criminal" } as never);
		const ALERT = { id: "srd-2024_alert", name: "Alert", description: null, mechanicalEffects: "[]" } as never;
		expect(await addFeatTo("c1", "Lyra", ALERT)).toBe("Lyra already has Alert.");
		expect(charDb.addCharacterFeature).not.toHaveBeenCalled();
	});

	it("adds one the background doesn't grant", async () => {
		jest.mocked(charDb.getCharacter).mockResolvedValueOnce({ id: "c1", backgroundId: "criminal" } as never);
		const LUCKY = { id: "srd-2024_lucky", name: "Lucky", description: "Luck.", mechanicalEffects: "[]" } as never;
		expect(await addFeatTo("c1", "Lyra", LUCKY)).toBe("Added Lucky to Lyra's feats.");
		expect(charDb.addCharacterFeature).toHaveBeenCalledWith(expect.objectContaining({ grantSource: "feat", sourceContentId: "srd-2024_lucky" }));
	});
});

describe("oneAtATime", () => {
	it("runs work for one character in order, and keeps going after a failure", async () => {
		const order: string[] = [];
		/**
		 * Work that records when it starts and ends.
		 *
		 * @param name - Its name.
		 * @param fail - Throw at the end.
		 * @returns The work.
		 */
		const step = (name: string, fail = false) => async () => {
			order.push(`${name} start`);
			await new Promise((r) => setTimeout(r, 5));
			order.push(`${name} end`);
			if (fail) throw new Error(name);
			return name;
		};
		const first = oneAtATime("c1", step("a", true));
		const second = oneAtATime("c1", step("b"));
		await expect(first).rejects.toThrow("a");
		await expect(second).resolves.toBe("b");
		expect(order).toEqual(["a start", "a end", "b start", "b end"]);
	});
});
