/**
 * Tests for the choice editor's Weapon Mastery list: it offers kinds of weapon,
 * not their magic versions, and never hides one that's already picked.
 */

import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { ChoiceEditor, choiceOptions } from "../../screens/wizard/ChoiceEditor";
import type { BuilderContent } from "../../data/builder";
import type { ChoiceSlot } from "../../engine/builder";
import type { ContentItem } from "../../types/content";

/**
 * A weapon that has a mastery property.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @param rarity - Its rarity, or null for an ordinary weapon.
 * @returns The item.
 */
function weapon(id: string, name: string, rarity: string | null = null): ContentItem {
	return { id, name, type: "weapon", rarity, weaponProperties: JSON.stringify([{ property: { name: "Sap", type: "Mastery" } }]) } as ContentItem;
}

const CONTENT = {
	items: [
		weapon("spear", "Spear"),
		weapon("longsword-1", "Longsword (+1)", "uncommon"),
		weapon("longsword", "Longsword"),
		weapon("giant-slayer", "Giant Slayer (Longsword)", "rare"),
		// Magic, but served without a rarity: only its attunement value says so.
		{ ...weapon("flame-tongue", "Flame Tongue"), requiresAttunement: true },
		{ ...weapon("net", "Net"), weaponProperties: "[]" },
	],
} as unknown as BuilderContent;
const SLOT: ChoiceSlot = { key: "fighter:weaponMastery:1", kind: "weaponMastery", classId: "fighter", level: 1, count: 2, featureId: null };

describe("Weapon Mastery options", () => {
	it("lists ordinary weapons with a mastery, by name, without magic ones", () => {
		expect(choiceOptions(SLOT, CONTENT, {})).toEqual([
			{ id: "longsword", label: "Longsword", sub: "Sap" },
			{ id: "spear", label: "Spear", sub: "Sap" },
		]);
	});

	it("leaves out weapons other choices took, even magic ones it would otherwise keep", () => {
		expect(choiceOptions(SLOT, CONTENT, { taken: ["spear", "longsword-1"], picked: ["longsword-1"] }).map((o) => o.id)).toEqual(["longsword"]);
	});

	it("keeps a magic weapon an older draft picked, so it can be unpicked", () => {
		const onChange = jest.fn();
		const scores = { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 };
		render(<ChoiceEditor slot={SLOT} value={{ ids: ["longsword-1", "spear"] }} onChange={onChange} content={CONTENT} scores={scores} />);
		expect(screen.getByText("2/2 picked")).toBeTruthy();
		expect(screen.queryByText("Giant Slayer (Longsword)")).toBeNull();
		fireEvent.press(screen.getByText("Longsword (+1)"));
		expect(onChange).toHaveBeenCalledWith({ ids: ["spear"] });
	});
});
