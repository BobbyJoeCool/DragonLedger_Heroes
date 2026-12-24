/**
 * Tests for the choice editor's lists. Weapon Mastery offers kinds of weapon,
 * not their magic versions, and never hides one that's already picked. Cantrips
 * and spells come from a spell list that can be switched, and can be searched.
 */

import React, { useState } from "react";
import { Keyboard } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { ChoiceEditor, choiceOptions } from "../../screens/wizard/ChoiceEditor";
import type { BuilderContent } from "../../data/builder";
import type { ChoiceSlot } from "../../engine/builder";
import { PopupProvider } from "../../components/ui";
import type { ChoiceValue } from "../../screens/wizard/WizardState";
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

const SPELLS = {
	classes: [
		{ id: "wiz", name: "Wizard" },
		{ id: "bard", name: "Bard" },
		{ id: "wiz24", name: "Wizard 2024" },
	],
	spells: [
		{ id: "fire-bolt", name: "Fire Bolt", level: 0, classes: '["wiz"]' },
		{ id: "mage-hand", name: "Mage Hand", level: 0, classes: '["wiz","bard"]' },
		{ id: "mockery", name: "Vicious Mockery", level: 0, classes: '["bard"]' },
		{ id: "guidance", name: "Guidance", level: 0, classes: "[]" },
		{ id: "shield", name: "Shield", level: 1, classes: '["wiz"]' },
		{ id: "healing-word", name: "Healing Word", level: 1, classes: '["bard"]' },
		{ id: "shatter", name: "Shatter", level: 2, classes: '["bard"]' },
	],
} as unknown as BuilderContent;
const CANTRIPS: ChoiceSlot = { key: "wiz24:cantrips:1", kind: "cantrips", classId: "wiz24", level: 1, count: 2, featureId: null };
const LEVEL_1: ChoiceSlot = { ...CANTRIPS, key: "wiz24:spells:1", kind: "spells" };

/**
 * The cantrip editor with its picks and spell list kept in state, as a wizard keeps them.
 *
 * @returns The editor.
 */
function CantripEditor() {
	const [value, setValue] = useState<ChoiceValue>();
	const [lists, setLists] = useState({});
	const scores = { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 };
	return (
		<PopupProvider>
			<ChoiceEditor slot={CANTRIPS} value={value} onChange={setValue} content={SPELLS} scores={scores} spellLists={lists} onSpellList={(id) => setLists({ wiz24: id })} />
		</PopupProvider>
	);
}

describe("spell options", () => {
	/**
	 * The ids offered.
	 *
	 * @param slot - The choice.
	 * @param extra - Extra options for choiceOptions.
	 * @returns The ids.
	 */
	const ids = (slot: ChoiceSlot, extra: Parameters<typeof choiceOptions>[2] = {}) => choiceOptions(slot, SPELLS, { casterType: "FULL", classLevel: 1, ...extra }).map((o) => o.id);

	it("start on the closest class's list and follow the list switched to", () => {
		expect(ids(CANTRIPS)).toEqual(["fire-bolt", "mage-hand"]);
		expect(ids(CANTRIPS, { spellLists: { wiz24: "bard" } })).toEqual(["mage-hand", "mockery"]);
		expect(ids(CANTRIPS, { spellLists: { wiz24: "all" } })).toEqual(["fire-bolt", "guidance", "mage-hand", "mockery"]);
	});

	it("stay within the levels the class can cast, on every list", () => {
		expect(ids(LEVEL_1, { spellLists: { wiz24: "all" } })).toEqual(["healing-word", "shield"]);
		expect(ids(LEVEL_1, { spellLists: { wiz24: "all" }, classLevel: 3 })).toEqual(["healing-word", "shield", "shatter"]);
	});

	it("keep a spell picked from another list, but not one taken elsewhere", () => {
		expect(ids(CANTRIPS, { picked: ["mockery"] })).toEqual(["fire-bolt", "mage-hand", "mockery"]);
		expect(ids(CANTRIPS, { picked: ["mockery"], taken: ["mockery"] })).toEqual(["fire-bolt", "mage-hand"]);
	});
});

describe("the spell editor", () => {
	it("switches the list in a popup, keeping what's picked", () => {
		render(<CantripEditor />);
		expect(screen.getByText("Spell list: Wizard")).toBeTruthy();
		fireEvent.press(screen.getByText("Fire Bolt"));
		fireEvent.press(screen.getByTestId("choice-wiz24-cantrips-1-spell-list"));
		expect(screen.getByLabelText("Wizard, Closest match")).toBeChecked();
		fireEvent.press(screen.getByTestId("choice-wiz24-cantrips-1-spell-list-bard"));
		expect(screen.queryByTestId("spell-list")).toBeNull();
		expect(screen.getByText("Spell list: Bard")).toBeTruthy();
		expect(screen.getByText("1/2 picked")).toBeTruthy();
		fireEvent.press(screen.getByText("Vicious Mockery"));
		expect(screen.getByText("2/2 picked")).toBeTruthy();
		expect(screen.getByLabelText("Fire Bolt")).toBeChecked();
	});

	it("closes the keyboard when the list popup opens, so the first tap picks a list", () => {
		const dismiss = jest.spyOn(Keyboard, "dismiss").mockImplementation(() => {});
		render(<CantripEditor />);
		fireEvent.press(screen.getByTestId("choice-wiz24-cantrips-1-spell-list"));
		expect(dismiss).toHaveBeenCalledTimes(1);
		dismiss.mockRestore();
	});

	it("points to another list once everything on this one is picked", () => {
		const hint = "This list has nothing more to pick. Try another spell list.";
		const scores = { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 };
		/**
		 * The cantrip editor with picks already made.
		 *
		 * @param ids - The cantrips picked.
		 * @param count - How many can be picked.
		 * @returns The editor.
		 */
		const editor = (ids: string[], count: number) => (
			<PopupProvider>
				<ChoiceEditor slot={{ ...CANTRIPS, count }} value={{ ids }} onChange={jest.fn()} content={SPELLS} scores={scores} onSpellList={jest.fn()} />
			</PopupProvider>
		);
		const view = render(editor(["fire-bolt"], 3));
		expect(screen.queryByText(hint)).toBeNull();
		view.rerender(editor(["fire-bolt", "mage-hand"], 3));
		expect(screen.getByText(hint)).toBeTruthy();
		// Nothing left to pick at all: no hint.
		view.rerender(editor(["fire-bolt", "mage-hand"], 2));
		expect(screen.queryByText(hint)).toBeNull();
	});

	it("searches by name and says when nothing matches", () => {
		render(<CantripEditor />);
		const search = screen.getByTestId("choice-wiz24-cantrips-1-search");
		fireEvent.changeText(search, " HAND ");
		expect(screen.getByText("Mage Hand")).toBeTruthy();
		expect(screen.queryByText("Fire Bolt")).toBeNull();
		fireEvent.changeText(search, "xyz");
		expect(screen.getByText("No match for “xyz”.")).toBeTruthy();
	});

	it("keeps picked spells in sight during a search, so one can be swapped for a match", () => {
		render(<CantripEditor />);
		fireEvent.press(screen.getByText("Fire Bolt"));
		const search = screen.getByTestId("choice-wiz24-cantrips-1-search");
		fireEvent.changeText(search, "xyz");
		expect(screen.getByText("No match for “xyz”.")).toBeTruthy();
		expect(screen.getByText("Fire Bolt")).toBeTruthy();
		fireEvent.changeText(search, "hand");
		fireEvent.press(screen.getByText("Fire Bolt"));
		expect(screen.queryByText("Fire Bolt")).toBeNull();
		fireEvent.press(screen.getByText("Mage Hand"));
		expect(screen.getByText("1/2 picked")).toBeTruthy();
	});
});
