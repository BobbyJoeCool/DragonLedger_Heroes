/**
 * Component test for the level-up wizard's class step: a class from a content
 * source switched off in Settings isn't offered, unless the character already
 * has levels in it.
 */

import React from "react";
import { render, screen } from "@testing-library/react-native";
import { LevelUpWizardScreen } from "../../screens/wizard/LevelUpWizardScreen";
import { useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import type { AppSettings, CharacterClass } from "../../types/character";

jest.mock("../../db/contentDb", () => ({
	getAll: jest.fn(async () => [
		{ id: "srd_fighter", sourceId: "srd2024", name: "Fighter", hitDie: 10 },
		{ id: "hb_owned", sourceId: "homebrew-bob", name: "Hexblade", hitDie: 8 },
		{ id: "hb_new", sourceId: "homebrew-bob", name: "Runecaller", hitDie: 8 },
	]),
	getById: jest.fn(async () => null),
}));

it("hides classes from a source switched off, but keeps one the character has", async () => {
	useSettingsStore.setState({ settings: { contentSources: { srd: true, open5e: true, homebrew: false, legacy2014: false } } as unknown as AppSettings });
	const owned: CharacterClass = { id: "k1", characterId: "c1", classId: "hb_owned", subclassId: null, level: 3, order: 0 };
	useCharacterStore.setState({ loadCharacter: jest.fn(async () => {}), activeClasses: [owned], characterLevel: 3, effectiveScores: null });
	const navigation = { goBack: jest.fn(), navigate: jest.fn() } as never;
	render(<LevelUpWizardScreen navigation={navigation} route={{ key: "l", name: "LevelUpWizard", params: { characterId: "c1" } } as never} />);
	expect(await screen.findByText("Fighter")).toBeTruthy();
	expect(screen.getByText("Hexblade")).toBeTruthy();
	expect(screen.queryByText("Runecaller")).toBeNull();
});
