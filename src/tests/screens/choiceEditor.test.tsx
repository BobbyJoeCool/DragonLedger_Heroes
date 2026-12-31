/**
 * Tests for the choice editor's lists. Weapon Mastery offers kinds of weapon,
 * not their magic versions, and never hides one that's already picked. Cantrips
 * and spells come from a spell list that can be switched, and can be searched.
 */

import React, { useState } from "react";
import { Keyboard } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { choiceOptions } from "../../data/choiceOptions";
import { ChoiceEditor } from "../../screens/wizard/ChoiceEditor";
import type { BuilderContent } from "../../data/builder";
import type { ChoiceSlot } from "../../engine/builder";
import { PopupProvider } from "../../components/ui";
import type { ChoiceValue } from "../../screens/wizard/WizardState";
import type { ContentItem } from "../../types/content";
import { CHOICE_CONTENT } from "../helpers/choiceFixtures";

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

const TENS = { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 };

describe("feats whose requirements aren't met", () => {
	const ASI: ChoiceSlot = { key: "fig:asi:4", kind: "asi", classId: "fig", level: 4, count: 1, featureId: "fig_asi" };
	const blocks = { grappler: "Needs Strength or Dexterity 13" };

	it("are greyed out with the reason and can't be picked, while the others can", () => {
		const onChange = jest.fn();
		render(<ChoiceEditor slot={ASI} value={{ featId: "" }} onChange={onChange} content={CHOICE_CONTENT} scores={TENS} featBlocks={blocks} />);
		expect(screen.getByText("Needs Strength or Dexterity 13")).toBeTruthy();
		// Screen readers hear the reason too.
		const row = screen.getByLabelText("Grappler, Needs Strength or Dexterity 13");
		expect(row).toBeDisabled();
		fireEvent.press(row);
		expect(onChange).not.toHaveBeenCalled();
		fireEvent.press(screen.getByText("Alert"));
		expect(onChange).toHaveBeenCalledWith({ featId: "alert" });
	});

	it("can be unpicked when already picked", () => {
		const onChange = jest.fn();
		render(<ChoiceEditor slot={ASI} value={{ featId: "grappler" }} onChange={onChange} content={CHOICE_CONTENT} scores={TENS} featBlocks={blocks} />);
		fireEvent.press(screen.getByTestId("choice-fig-asi-4-feats-grappler"));
		expect(onChange).toHaveBeenCalledWith({ featId: "" });
	});
});

describe("spellbook, prepared and extra spells", () => {
	const base = { classId: "wiz", level: 3, featureId: null };
	/**
	 * The names offered.
	 *
	 * @param slot - The choice.
	 * @param extra - Extra options for choiceOptions.
	 * @returns The names.
	 */
	const names = (slot: ChoiceSlot, extra: Parameters<typeof choiceOptions>[2] = {}) => choiceOptions(slot, CHOICE_CONTENT, { casterType: "FULL", ...extra }).map((o) => o.label);

	it("offer an Evoker's free spells from one school, up to level 2", () => {
		const slot: ChoiceSlot = { ...base, key: "s", kind: "spellbook", count: 2, school: "evocation", spellLevelCap: 2 };
		expect(names(slot)).toEqual(["Burning Hands", "Magic Missile", "Shatter"]);
		// The cap holds even when the class could cast higher.
		expect(names(slot, { classLevel: 5 })).not.toContain("Fireball");
	});

	it("keep an Evoker's free spells to the Wizard list, whatever list is switched to", () => {
		const slot: ChoiceSlot = { ...base, key: "s", kind: "spellbook", count: 2, school: "abjuration" };
		const spellLists = { wiz: "cleric" };
		expect(names(slot, { spellLists })).toEqual(["Alarm", "Mage Armor", "Shield"]);
		// Ordinary spellbook picks still follow the switched list.
		expect(names({ ...slot, school: undefined }, { spellLists })).toEqual(["Bless"]);
		render(<ChoiceEditor slot={slot} value={undefined} onChange={jest.fn()} content={CHOICE_CONTENT} scores={TENS} casterType="FULL" classLevel={3} onSpellList={jest.fn()} />);
		expect(screen.queryByTestId("choice-s-spell-list")).toBeNull();
	});

	it("don't offer to prepare a spell in the book the class has no slots for", () => {
		const slot: ChoiceSlot = { ...base, key: "p", kind: "prepared", count: 2 };
		expect(names(slot, { classLevel: 2, book: ["Alarm", "Fireball"] })).toEqual(["Alarm"]);
		expect(names(slot, { classLevel: 5, book: ["Alarm", "Fireball"] })).toEqual(["Alarm", "Fireball"]);
	});

	it("stop at the room left under the prepared limit, and say why", () => {
		const slot: ChoiceSlot = { ...base, key: "p", kind: "prepared", count: 3 };
		const onChange = jest.fn();
		/**
		 * The editor with some room left.
		 *
		 * @param room - How many more spells can be prepared.
		 * @param ids - The spells picked.
		 * @returns The editor.
		 */
		const editor = (room: number, ids: string[] = []) => (
			<ChoiceEditor slot={slot} value={{ ids }} onChange={onChange} content={CHOICE_CONTENT} scores={TENS} casterType="FULL" classLevel={3} book={["Alarm", "Shield", "Sleep"]} room={room} />
		);
		const view = render(editor(1));
		expect(screen.getByTestId("choice-p-room")).toHaveTextContent(/Only 1 more spell can be prepared now/);
		fireEvent.press(screen.getByTestId("choice-p-list-Alarm"));
		expect(onChange).toHaveBeenLastCalledWith({ ids: ["Alarm"] });
		onChange.mockClear();
		view.rerender(editor(1, ["Alarm"]));
		fireEvent.press(screen.getByTestId("choice-p-list-Sleep"));
		expect(onChange).not.toHaveBeenCalledWith({ ids: ["Alarm", "Sleep"] });
		view.rerender(editor(0));
		expect(screen.getByTestId("choice-p-room")).toHaveTextContent(/No more spells can be prepared now/);
		view.rerender(editor(3));
		expect(screen.queryByTestId("choice-p-room")).toBeNull();
	});

	it("offer only the spellbook's spells to prepare", () => {
		const slot: ChoiceSlot = { ...base, key: "p", kind: "prepared", count: 2 };
		expect(names(slot, { book: ["Shield", "Alarm"] })).toEqual(["Alarm", "Shield"]);
		expect(names(slot)).toEqual([]);
		render(<ChoiceEditor slot={slot} value={undefined} onChange={jest.fn()} content={CHOICE_CONTENT} scores={TENS} />);
		expect(screen.getByText("Pick spells for the spellbook first.")).toBeTruthy();
	});

	it("offer Magical Discoveries from its own lists, cantrips included, without a list to switch", () => {
		const slot: ChoiceSlot = { ...base, classId: "bard", level: 6, key: "m", kind: "bonusSpells", count: 2, title: "Magical Discoveries", spellListNames: ["Cleric", "Druid", "Wizard"] };
		expect(names(slot)).toEqual(expect.arrayContaining(["Light", "Bless", "Fireball"]));
		expect(names(slot)).not.toContain("Banishment");
		render(
			<PopupProvider>
				<ChoiceEditor slot={slot} value={undefined} onChange={jest.fn()} content={CHOICE_CONTENT} scores={TENS} casterType="FULL" classLevel={6} onSpellList={jest.fn()} />
			</PopupProvider>,
		);
		expect(screen.queryByTestId("choice-m-spell-list")).toBeNull();
		expect(screen.getByTestId("choice-m-search")).toBeTruthy();
	});

	it("offer any skill when the feature doesn't limit them", () => {
		const slot: ChoiceSlot = { ...base, key: "k", kind: "skills", count: 3 };
		expect(names(slot, { taken: ["Arcana"] })).toHaveLength(17);
		expect(names({ ...slot, skillOptions: ["Stealth", "Insight"] }, { taken: ["Insight"] })).toEqual(["Stealth"]);
	});
});
