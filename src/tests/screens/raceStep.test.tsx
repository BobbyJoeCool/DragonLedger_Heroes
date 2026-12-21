/**
 * Component tests for the builder's Species step: picking a species shows its
 * size, speed and traits (size and speed aren't repeated as traits), and an
 * empty list says why instead of showing nothing.
 */

import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { RaceStep } from "../../screens/wizard/steps/RaceStep";
import { initialWizardState } from "../../screens/wizard/WizardState";
import type { BuilderContent } from "../../data/builder";
import type { ContentFeature, ContentRace } from "../../types/content";

/**
 * A species trait row.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @param description - Its text.
 * @returns The row.
 */
function trait(id: string, name: string, description: string): ContentFeature {
	return { id, sourceId: "srd2024", name, featureType: "RACE", prerequisite: null, mechanicalEffects: null, description, extraData: null };
}

const CONTENT = {
	races: [{ id: "dwarf", sourceId: "srd2024", name: "Dwarf", size: "medium", speed: 30, featureIds: '["d_size","d_dark"]' } as unknown as ContentRace],
	features: { d_size: trait("d_size", "Size", "Medium"), d_dark: trait("d_dark", "Darkvision", "You see in the dark. Out to 120 feet.") },
	totals: { classes: 0, races: 1, backgrounds: 0 },
} as unknown as BuilderContent;

it("picks a species and shows its size, speed and traits", () => {
	const update = jest.fn();
	const { rerender } = render(<RaceStep state={initialWizardState()} update={update} content={CONTENT} />);
	expect(screen.getByLabelText("Dwarf, Medium · 30 ft")).toBeTruthy();
	fireEvent.press(screen.getByTestId("builder-species-dwarf"));
	expect(update).toHaveBeenCalledWith({ raceId: "dwarf" });
	rerender(<RaceStep state={{ ...initialWizardState(), raceId: "dwarf" }} update={update} content={CONTENT} />);
	expect(screen.getByTestId("builder-species-panel")).toBeTruthy();
	expect(screen.getByText("Darkvision")).toBeTruthy();
	expect(screen.getByText("You see in the dark.")).toBeTruthy();
	expect(screen.queryByText("Medium")).toBeTruthy();
});

it("says nothing has downloaded yet when there are no species at all", () => {
	render(<RaceStep state={initialWizardState()} update={() => {}} content={{ ...CONTENT, races: [], totals: { classes: 0, races: 0, backgrounds: 0 } }} />);
	expect(screen.getByText(/No species have downloaded yet/)).toBeTruthy();
});

it("points to Content sources when the species are switched off", () => {
	render(<RaceStep state={initialWizardState()} update={() => {}} content={{ ...CONTENT, races: [] }} />);
	expect(screen.getByText(/No species to show\..*Settings → Content sources/)).toBeTruthy();
});
