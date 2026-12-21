/**
 * Component test for the builder's Equipment step: items from a content
 * source switched off in Settings aren't offered.
 */

import React from "react";
import { render, screen } from "@testing-library/react-native";
import { EquipmentStep } from "../../screens/wizard/steps/EquipmentStep";
import { useSettingsStore } from "../../store/settingsStore";
import type { AppSettings } from "../../types/character";
import type { WizardState } from "../../screens/wizard/WizardState";

jest.mock("../../db/contentDb", () => ({
	getAll: jest.fn(async () => [
		{ id: "longsword", sourceId: "srd2024", name: "Longsword", type: "weapon", weight: 3, cost: "15" },
		{ id: "hb-blade", sourceId: "homebrew-bob", name: "Moonblade", type: "weapon", weight: 3, cost: "50" },
	]),
}));

it("offers only items from sources switched on", async () => {
	useSettingsStore.setState({ settings: { contentSources: { srd: true, open5e: true, homebrew: false, legacy2014: false } } as unknown as AppSettings });
	render(<EquipmentStep state={{ equipment: [] } as unknown as WizardState} update={() => {}} />);
	expect(await screen.findByText("Longsword")).toBeTruthy();
	expect(screen.queryByText("Moonblade")).toBeNull();
});
