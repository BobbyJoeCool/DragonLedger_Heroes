/**
 * Unit tests for adding Compendium entries to a character
 * (src/data/addToCharacter.ts): additions to one character run one at a
 * time, so quick repeated adds don't overwrite each other.
 */

import { addItemTo, oneAtATime } from "../../data/addToCharacter";
import * as charDb from "../../db/characterDb";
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
}));

jest.mock("../../db/contentDb", () => ({ getAll: jest.fn(async () => []), getById: jest.fn(), getByIds: jest.fn(async () => []) }));

const ROPE = { id: "rope", name: "Rope", type: "adventuring-gear", description: null } as unknown as ContentItem;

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
