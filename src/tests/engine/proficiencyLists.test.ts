/**
 * Tests for the Notes pane's Proficiencies & Languages lines (engine/proficiencyLists).
 */

import { proficiencyLists } from "../../engine/proficiencyLists";
import { resolveMechanicalEffects, type ResolvedEffects } from "../../engine/mechanicalEffects";

/**
 * Resolved effects with some proficiencies.
 *
 * @param profs - Proficiencies by category and key.
 * @returns The effects.
 */
function effects(profs: { category: ResolvedEffects["proficiencies"][number]["category"]; key: string }[] = []): ResolvedEffects {
	return { ...resolveMechanicalEffects([], 1), proficiencies: profs.map((p) => ({ ...p, level: "full" as const })) };
}

describe("proficiencyLists", () => {
	it("gives a paladin all armor, shields, simple and martial weapons", () => {
		expect(proficiencyLists([{ name: "Paladin", order: 0 }], effects([{ category: "tool", key: "Smith's tools" }, { category: "language", key: "Dwarvish" }]))).toEqual({
			armor: "All armor, shields",
			weapons: "Simple, martial",
			tools: "Smith's tools",
			languages: "Common, Dwarvish",
		});
	});

	it("describes partial armor and martial weapons by property", () => {
		const rogue = proficiencyLists([{ name: "Rogue", order: 0 }], effects());
		expect(rogue.armor).toBe("Light armor");
		expect(rogue.weapons).toBe("Simple, martial with the Finesse or Light property");
		expect(rogue.tools).toBe("—");
		expect(proficiencyLists([{ name: "Cleric", order: 0 }], effects()).armor).toBe("Light and medium armor, shields");
		expect(proficiencyLists([{ name: "Wizard", order: 0 }], effects()).armor).toBe("—");
	});

	it("adds multiclass training and feature proficiencies without duplicates", () => {
		const lists = proficiencyLists(
			[
				{ name: "Fighter", order: 1 },
				{ name: "Wizard", order: 0 },
			],
			effects([
				{ category: "weapon", key: "Longbow" },
				{ category: "armor", key: "Shields" },
				{ category: "language", key: "common" },
			]),
		);
		expect(lists.armor).toBe("Light and medium armor, shields");
		expect(lists.weapons).toBe("Simple, martial, Longbow");
		expect(lists.languages).toBe("Common");
	});

	it("falls back to simple weapons for an unknown class", () => {
		expect(proficiencyLists([{ name: "Artificer", order: 0 }], effects()).weapons).toBe("Simple");
	});
});
