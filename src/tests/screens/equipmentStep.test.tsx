/**
 * Component tests for the builder's Equipment step: the class's and the
 * background's packages are offered, package A is picked when nothing is,
 * names no item matches are marked custom, gold can be taken instead, and a
 * button asks which item where the text fits several. Also Review's row for it.
 */

import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { EquipmentStep, optionText } from "../../screens/wizard/steps/EquipmentStep";
import { initialWizardState, type WizardState } from "../../screens/wizard/WizardState";
import { reviewRows } from "../../screens/wizard/steps/ReviewStep";
import { PopupProvider } from "../../components/ui/Popup";
import { EQUIPMENT_ITEMS } from "../helpers/equipmentItems";
import type { BuilderContent } from "../../data/builder";
import type { ContentBackground, ContentClass, ContentItem } from "../../types/content";

const CONTENT = {
	classes: [{ id: "pal", name: "Paladin" } as ContentClass],
	backgrounds: [{ id: "soldier", name: "Soldier", equipment: "Choose A or B: (A) Spear, 14 GP; or (B) 50 GP" } as ContentBackground],
	features: {
		"pal_core-traits": { description: "|Starting Equipment|Choose A or B: (A) Longsword, 6 Javelins, Holy Symbol, and 9 GP; or (B) 150 GP|" },
	},
	items: [{ id: "longsword", name: "Longsword" } as ContentItem, { id: "javelin", name: "Javelin" } as ContentItem, { id: "spear", name: "Spear" } as ContentItem],
} as unknown as BuilderContent;

const STATE = { ...initialWizardState(), classes: [{ classId: "pal", level: 1, subclassId: null }], backgroundId: "soldier" };

it("offers both packages, picks A for each, and switches to gold", () => {
	const update = jest.fn();
	const { rerender } = render(<EquipmentStep state={STATE} update={update} content={CONTENT} />);
	expect(update).toHaveBeenCalledWith({ classEquipment: "A", backgroundEquipment: "A" });
	expect(screen.getByText("Longsword, 6 Javelins, Holy Symbol (custom), 9 GP")).toBeTruthy();
	expect(screen.getByText("150 GP instead")).toBeTruthy();
	rerender(<EquipmentStep state={{ ...STATE, classEquipment: "A", backgroundEquipment: "A" }} update={update} content={CONTENT} />);
	fireEvent.press(screen.getByTestId("builder-equipment-background-B"));
	expect(update).toHaveBeenLastCalledWith({ backgroundEquipment: "B" });
});

it("says so when a class lists no starting equipment", () => {
	render(<EquipmentStep state={{ ...STATE, backgroundId: null }} update={() => {}} content={{ ...CONTENT, features: {} }} />);
	expect(screen.getAllByText("No starting equipment listed.").length).toBe(2);
});

it("writes an option's items with counts and gold", () => {
	expect(optionText({ key: "A", items: [{ quantity: 2, name: "Spear" }], gp: 5 }, CONTENT.items)).toBe("2 Spear, 5 GP");
	expect(optionText({ key: "A", items: [{ quantity: 1, name: "longsword", note: "if proficient" }], gp: 0 }, CONTENT.items)).toBe("longsword (if proficient)");
});

describe("picking items", () => {
	/** A class with Fight Club style choices and a background whose tool comes with a proficiency. */
	const content = {
		...CONTENT,
		subclasses: [],
		races: [],
		feats: [],
		spells: [],
		backgrounds: [{ id: "soldier", name: "Soldier", featureIds: "[]", skillProficiencies: "[]", toolProficiencies: '["Choose one kind of Gaming Set"]', equipment: "Choose A or B: (A) Spear, Gaming Set (same as above), 14 GP; or (B) 50 GP" }],
		features: { "pal_core-traits": { description: "|Starting Equipment|• (a) a greataxe or (b) any martial melee weapon<br>• (a) a shield or (b) a quiver<br>• a holy symbol|" } },
		items: EQUIPMENT_ITEMS,
	} as unknown as BuilderContent;
	const state: WizardState = { ...STATE, classEquipment: "B,A,A", backgroundEquipment: "B", equipmentPicks: { "soldier:tool": "gaming-set-dice" } };

	it("shows each choice on its own and keeps the others when one changes", () => {
		const update = jest.fn();
		render(<PopupProvider><EquipmentStep state={state} update={update} content={content} /></PopupProvider>);
		expect(screen.getAllByText("Option A").length).toBe(2);
		fireEvent.press(screen.getByTestId("builder-equipment-class-2-B"));
		expect(update).toHaveBeenLastCalledWith({ classEquipment: "B,B,A" });
	});

	it("opens the list for an item and saves the pick beside the others", () => {
		const update = jest.fn();
		render(<PopupProvider><EquipmentStep state={state} update={update} content={content} /></PopupProvider>);
		expect(screen.getByText("Gaming Set: Dice")).toBeTruthy();
		fireEvent.press(screen.getByText("Holy symbol: choose one"));
		fireEvent.press(screen.getByTestId("builder-equipment-pick-pal:2:A:0:0-holy-symbol-emblem"));
		expect(update).toHaveBeenLastCalledWith({ equipmentPicks: { "soldier:tool": "gaming-set-dice", "pal:2:A:0:0": "holy-symbol-emblem" } });
		expect(screen.queryByTestId("equipment-pick")).toBeNull();
	});

	it("says the gold gives only the tool's proficiency, and the package both", () => {
		const { rerender } = render(<PopupProvider><EquipmentStep state={state} update={() => {}} content={content} /></PopupProvider>);
		expect(screen.getByText("This gives proficiency with it, not the item.")).toBeTruthy();
		rerender(<PopupProvider><EquipmentStep state={{ ...state, backgroundEquipment: "A" }} update={() => {}} content={content} /></PopupProvider>);
		expect(screen.getByText("This also gives proficiency with it.")).toBeTruthy();
	});

	it("doesn't offer an item whose source is switched off, except where it's picked", () => {
		const off = { ...content, ownedOnlyItems: ["gaming-set-dice", "holy-symbol-emblem"] };
		render(<PopupProvider><EquipmentStep state={state} update={() => {}} content={off} /></PopupProvider>);
		fireEvent.press(screen.getByText("Holy symbol: choose one"));
		expect(screen.queryByText("Holy Symbol, Emblem")).toBeNull();
		fireEvent.press(screen.getByTestId("builder-equipment-pick-pal:2:A:0:0-holy-symbol-amulet"));
		fireEvent.press(screen.getByText("Gaming Set: Dice"));
		expect(screen.getByText("Gaming Set, Dice")).toBeTruthy();
	});

	it("flags items not picked on Review, and lists the picked ones", () => {
		const row = (s: WizardState) => reviewRows(s, content).find((r) => r.label === "Equipment");
		expect(row(state)).toMatchObject({ value: "Class options B, A · Background package B · Gaming Set, Dice", missing: "Choose Martial melee weapon, Holy symbol" });
		expect(row({ ...state, equipmentPicks: { "soldier:tool": "gaming-set-dice", "pal:0:B:0:0": "greataxe", "pal:2:A:0:0": "holy-symbol-emblem" } })?.missing).toBeNull();
	});
});
