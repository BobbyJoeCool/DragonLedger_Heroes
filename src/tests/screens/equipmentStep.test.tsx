/**
 * Component tests for the builder's Equipment step: the class's and the
 * background's packages are offered, package A is picked when nothing is,
 * names no item matches are marked custom, and gold can be taken instead.
 */

import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { EquipmentStep, optionText } from "../../screens/wizard/steps/EquipmentStep";
import { initialWizardState } from "../../screens/wizard/WizardState";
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
});
