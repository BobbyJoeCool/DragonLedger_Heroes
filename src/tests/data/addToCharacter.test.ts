/**
 * Unit tests for adding Compendium entries to a character
 * (src/data/addToCharacter.ts): additions to one character run one at a
 * time, so quick repeated adds don't overwrite each other, and an item past
 * the character's drag limit is refused while the over-capacity rule is on.
 */

import { addItemTo, oneAtATime } from "../../data/addToCharacter";
import * as charDb from "../../db/characterDb";
import { useSettingsStore } from "../../store/settingsStore";
import type { CharacterState } from "../../types/character";
import type { ContentItem } from "../../types/content";

let mockSaved: CharacterState;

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
}));

const ROPE = { id: "rope", name: "Rope", type: "adventuring-gear", weight: 5, description: null } as unknown as ContentItem;
const ANVIL = { id: "anvil", name: "Anvil", type: "adventuring-gear", weight: 400, description: null } as unknown as ContentItem;

jest.mock("../../db/contentDb", () => ({ getAll: jest.fn(async () => [ROPE, ANVIL]), getById: jest.fn(), getByIds: jest.fn(async () => []) }));

beforeEach(() => {
	mockSaved = { inventory: [], knownSpells: [] } as unknown as CharacterState;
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

	it("adds it anyway with the over-capacity rule off", async () => {
		useSettingsStore.setState({ settings: { overCapacityRule: false } as never });
		try {
			expect(await addItemTo("c1", "Theron", ANVIL)).toBe("Added Anvil to Theron's inventory.");
		} finally {
			useSettingsStore.setState({ settings: null });
		}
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
