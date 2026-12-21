/**
 * Component test for the builder's Species step: an empty list says why
 * (sources switched off, or nothing downloaded yet) instead of loading forever.
 */

import React from "react";
import { render, screen } from "@testing-library/react-native";
import { getAll } from "../../db/contentDb";
import { RaceStep } from "../../screens/wizard/steps/RaceStep";
import { useSettingsStore } from "../../store/settingsStore";
import type { AppSettings } from "../../types/character";
import type { WizardState } from "../../screens/wizard/WizardState";

jest.mock("../../db/contentDb", () => ({
	getAll: jest.fn(async () => [{ id: "srd_human", sourceId: "srd2024", name: "Human", size: "medium", speed: 30, description: null }]),
}));

it("points to Content sources when its list is empty after loading", async () => {
	useSettingsStore.setState({ settings: { contentSources: { srd: false, open5e: true, homebrew: false, legacy2014: false } } as unknown as AppSettings });
	render(<RaceStep state={{ raceId: null } as unknown as WizardState} update={() => {}} />);
	expect(await screen.findByText(/No species to show\..*Settings → Content sources/)).toBeTruthy();
	expect(screen.queryByText("Human")).toBeNull();
});

it("says nothing has downloaded yet when the table is empty", async () => {
	jest.mocked(getAll).mockResolvedValueOnce([]);
	useSettingsStore.setState({ settings: { contentSources: { srd: true, open5e: true, homebrew: false, legacy2014: false } } as unknown as AppSettings });
	render(<RaceStep state={{ raceId: null } as unknown as WizardState} update={() => {}} />);
	expect(await screen.findByText(/No species have downloaded yet/)).toBeTruthy();
});
