/**
 * Component tests for the tools a class lets the player pick in the builder: the
 * Bard's instruments on the Details step, and Review's row for them.
 */

import React, { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { PopupProvider } from "../../components/ui";
import { DetailsStep } from "../../screens/wizard/steps/DetailsStep";
import { reviewRows } from "../../screens/wizard/steps/ReviewStep";
import { initialWizardState, type WizardState } from "../../screens/wizard/WizardState";
import type { BuilderContent } from "../../data/builder";
import { CHOICE_CONTENT } from "../helpers/choiceFixtures";
import { EQUIPMENT_ITEMS, item } from "../helpers/equipmentItems";

const CONTENT: BuilderContent = {
	...CHOICE_CONTENT,
	features: {
		...CHOICE_CONTENT.features,
		"bard_core-traits": { ...CHOICE_CONTENT.features["rogue_core-traits"], description: "|Skill Proficiencies|Choose any 3 skills|\n|Tool Proficiencies|Choose 3 Musical Instruments|" },
	},
	items: [...EQUIPMENT_ITEMS, item("Musical Instrument, Drum"), item("Musical Instrument, Horn"), item("Musical Instrument, Viol")],
	ownedOnlyItems: ["musical-instrument-viol"],
};

/** The draft as last changed by the step. */
let latest: WizardState;

/**
 * The Details step with a level 1 Bard, keeping its own draft.
 *
 * @param props.content - The builder content.
 * @param props.start - Draft fields to start with.
 * @returns The step.
 */
function Harness({ content = CONTENT, start = {} }: { content?: BuilderContent; start?: Partial<WizardState> }) {
	const [state, setState] = useState<WizardState>({ ...initialWizardState(), classes: [{ classId: "bard", level: 1, subclassId: null }], ...start });
	latest = state;
	return (
		<PopupProvider>
			<DetailsStep state={state} update={(change) => setState((s) => ({ ...s, ...change }))} content={content} />
		</PopupProvider>
	);
}

/**
 * Review's row for the instruments.
 *
 * @param content - The builder content.
 * @returns The row.
 */
const row = (content = CONTENT) => reviewRows(latest, content).find((r) => r.label === "Bard 1 · Musical Instruments");

it("picks a Bard's three instruments under the class skills, and flags them on Review until done", () => {
	render(<Harness />);
	expect(screen.getByText("Class skills · choose 3")).toBeTruthy();
	fireEvent.press(screen.getByText("Class tools · choose 3"));
	expect(screen.getByText("Musical Instruments: 0/3 picked")).toBeTruthy();
	// Its source is switched off.
	expect(screen.queryByText("Viol")).toBeNull();
	fireEvent.press(screen.getByText("Lute"));
	fireEvent.press(screen.getByText("Drum"));
	expect(row()).toMatchObject({ value: "Not chosen", missing: "Choose" });
	fireEvent.press(screen.getByText("Horn"));
	expect(screen.getByText("Musical Instruments: 3/3 picked")).toBeTruthy();
	expect(row()).toMatchObject({ value: "Lute, Drum, Horn", missing: null });
	// Full: a fourth doesn't count.
	fireEvent.press(screen.getByText("Flute"));
	expect(latest.choices["bard:tools:1"].ids).toHaveLength(3);
});

it("asks for no more than the character can still learn", () => {
	const background = { id: "minstrel", name: "Minstrel", featureIds: "[]", skillProficiencies: "[]", toolProficiencies: '["Musical Instrument, Lute"]', equipment: null } as unknown as BuilderContent["backgrounds"][number];
	const content = { ...CONTENT, backgrounds: [background], items: CONTENT.items.filter((i) => !/Drum/.test(i.name)) };
	render(<Harness content={content} start={{ backgroundId: "minstrel" }} />);
	fireEvent.press(screen.getByText("Class tools · choose 2"));
	expect(screen.queryByText("Lute")).toBeNull();
	fireEvent.press(screen.getByText("Flute"));
	fireEvent.press(screen.getByText("Horn"));
	expect(screen.getByText("Musical Instruments: 2/2 picked")).toBeTruthy();
	expect(row(content)).toMatchObject({ value: "Flute, Horn", missing: null });
});

it("lists an instrument two sources have only once", () => {
	const content = { ...CONTENT, items: [...CONTENT.items, item("Musical Instrument, Lute", { id: "other-lute" })] };
	render(<Harness content={content} />);
	fireEvent.press(screen.getByText("Class tools · choose 3"));
	expect(screen.getAllByText("Lute")).toHaveLength(1);
});
