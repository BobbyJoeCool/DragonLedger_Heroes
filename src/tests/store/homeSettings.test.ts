/**
 * Tests the Phase 9.8a store actions and helpers: Home's character edits and
 * reordering, the Settings page's setter, the device-matched theme, reading
 * content source switches, and the Dragon Ledger JSON export.
 */

import { useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import { activeThemeName } from "../../theme/ThemeContext";
import { parseCompendiumRefs, parseContentSources } from "../../db/contentDb";
import { EXPORT_FORMAT, EXPORT_VERSION, buildExportFile, exportTitle, loadCharacterBundle, shareCharacters } from "../../data/characterExport";
import type { AppSettings, Character } from "../../types/character";
import * as charDb from "../../db/characterDb";
import * as contentDb from "../../db/contentDb";
import { Platform, Share } from "react-native";

jest.mock("../../db/characterDb", () => ({
	getAllCharacters: jest.fn(async () => []),
	deleteCharacter: jest.fn(async () => {}),
	updateCharacterIdentity: jest.fn(async () => {}),
	saveCharacterOrder: jest.fn(async () => {}),
	getCharacter: jest.fn(async (id: string) => ({ id, name: "Drake" })),
	getCharacterState: jest.fn(async () => ({ currentHp: 9, conditions: [] })),
	getCharacterFeatures: jest.fn(async () => [{ id: "f" }]),
	getCharacterHpRolls: jest.fn(async () => []),
	getCharacterCompanions: jest.fn(async () => []),
	getCharacterTransforms: jest.fn(async () => []),
	getCharacterNotes: jest.fn(async () => [{ id: "n" }]),
	getCharacterSettings: jest.fn(async () => ({ cardTint: "blue" })),
}));

const mockDeletePortrait = jest.fn();
jest.mock("../../data/portraits", () => ({ deletePortrait: (stored: unknown) => mockDeletePortrait(stored) }));

jest.mock("../../db/contentDb", () => ({
	...jest.requireActual("../../db/contentDb"),
	updateAppSettings: jest.fn(async () => {}),
	getAppSettings: jest.fn(async () => ({})),
}));

/**
 * Builds a listed character.
 *
 * @param id - Its id.
 * @param sortOrder - Its place in My order.
 * @returns The character.
 */
function char(id: string, sortOrder: number): Character {
	return { id, name: id.toUpperCase(), details: {}, sortOrder, createdAt: sortOrder, classes: [] } as unknown as Character;
}

describe("deleteCharacter", () => {
	beforeEach(() => {
		mockDeletePortrait.mockClear();
		useCharacterStore.setState({ characters: [{ ...char("a", 0), portraitUri: "portraits/a.jpg" }] } as never);
	});

	it("deletes the character's picture with it", async () => {
		await useCharacterStore.getState().deleteCharacter("a");
		expect(mockDeletePortrait).toHaveBeenCalledWith("portraits/a.jpg");
	});

	it("keeps the picture when the delete fails, or was only meant for a draft", async () => {
		(charDb.deleteCharacter as jest.Mock).mockRejectedValueOnce(new Error("locked"));
		await expect(useCharacterStore.getState().deleteCharacter("a")).rejects.toThrow("locked");
		await useCharacterStore.getState().deleteCharacter("a", { onlyDraft: true });
		expect(mockDeletePortrait).not.toHaveBeenCalled();
	});
});

describe("updateListedCharacter", () => {
	beforeEach(() => {
		useCharacterStore.setState({ characters: [char("a", 0), char("b", 1)], activeCharacter: char("b", 1) } as never);
		jest.mocked(charDb.updateCharacterIdentity).mockClear();
	});

	it("changes the listed and the open copy at once, and writes the fields", async () => {
		await useCharacterStore.getState().updateListedCharacter("b", { name: "Bee", details: { tagline: "Buzz" } });
		expect(useCharacterStore.getState().characters[1]).toMatchObject({ name: "Bee", details: { tagline: "Buzz" } });
		expect(useCharacterStore.getState().activeCharacter).toMatchObject({ name: "Bee" });
		expect(charDb.updateCharacterIdentity).toHaveBeenCalledWith("b", { name: "Bee", details: { tagline: "Buzz" } });
	});

	it("takes the saved time from the write, so Last updated sorting moves the card", async () => {
		jest.mocked(charDb.updateCharacterIdentity).mockResolvedValueOnce(5000);
		await useCharacterStore.getState().updateListedCharacter("a", { name: "Ay" });
		expect(useCharacterStore.getState().characters[0]).toMatchObject({ name: "Ay", updatedAt: 5000 });
	});

	it("keeps the old time when the write changed nothing", async () => {
		jest.mocked(charDb.updateCharacterIdentity).mockResolvedValueOnce(null);
		await useCharacterStore.getState().updateListedCharacter("a", {});
		expect(useCharacterStore.getState().characters[0].updatedAt).toBeUndefined();
	});

	it("stamps the listed and open copy when Notes saves details", async () => {
		jest.mocked(charDb.updateCharacterIdentity).mockResolvedValueOnce(7000);
		await useCharacterStore.getState().saveDetails({ tagline: "Hi" }, "b");
		expect(useCharacterStore.getState().characters[1]).toMatchObject({ details: { tagline: "Hi" }, updatedAt: 7000 });
		expect(useCharacterStore.getState().activeCharacter).toMatchObject({ updatedAt: 7000 });
	});

	it("puts the old values back and rethrows when the write fails", async () => {
		jest.mocked(charDb.updateCharacterIdentity).mockRejectedValueOnce(new Error("disk"));
		await expect(useCharacterStore.getState().updateListedCharacter("a", { name: "Ay" })).rejects.toThrow("disk");
		expect(useCharacterStore.getState().characters[0].name).toBe("A");
	});
});

describe("reorderCharacters", () => {
	beforeEach(() => {
		useCharacterStore.setState({ characters: [char("a", 0), char("b", 1), char("c", 2)] } as never);
	});

	it("reorders the list at once and saves the order", async () => {
		await useCharacterStore.getState().reorderCharacters(["c", "a", "b"]);
		expect(useCharacterStore.getState().characters.map((c) => c.id)).toEqual(["c", "a", "b"]);
		expect(charDb.saveCharacterOrder).toHaveBeenLastCalledWith(["c", "a", "b"]);
	});

	it("reloads the list from the database when the save fails", async () => {
		jest.mocked(charDb.saveCharacterOrder).mockRejectedValueOnce(new Error("disk"));
		jest.mocked(charDb.getAllCharacters).mockResolvedValueOnce([char("a", 0), char("b", 1)]);
		await expect(useCharacterStore.getState().reorderCharacters(["b", "a"])).rejects.toThrow("disk");
		expect(useCharacterStore.getState().characters.map((c) => c.id)).toEqual(["a", "b"]);
	});
});

describe("setSettings", () => {
	beforeEach(() => {
		useSettingsStore.setState({ settings: { theme: "parchment", useElectrum: false, matchDevice: false } as AppSettings });
	});

	it("changes the store first, then writes only the given fields", async () => {
		const pending = useSettingsStore.getState().setSettings({ useElectrum: true });
		expect(useSettingsStore.getState().settings?.useElectrum).toBe(true);
		await pending;
		expect(contentDb.updateAppSettings).toHaveBeenLastCalledWith({ useElectrum: true });
	});

	it("puts only the failed fields back, keeping a change made meanwhile", async () => {
		let fail: (e: Error) => void = () => {};
		jest.mocked(contentDb.updateAppSettings).mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
		const pending = useSettingsStore.getState().setSettings({ useElectrum: true });
		useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings!, matchDevice: true } });
		fail(new Error("disk"));
		await expect(pending).rejects.toThrow("disk");
		expect(useSettingsStore.getState().settings).toMatchObject({ useElectrum: false, matchDevice: true });
	});

	it("just writes when settings aren't loaded yet", async () => {
		useSettingsStore.setState({ settings: null });
		await useSettingsStore.getState().setSettings({ largerText: true });
		expect(contentDb.updateAppSettings).toHaveBeenLastCalledWith({ largerText: true });
		expect(useSettingsStore.getState().settings).toBeNull();
	});
});

describe("activeThemeName", () => {
	it("uses the chosen theme unless matching the device", () => {
		expect(activeThemeName("grimoire", false, "light")).toBe("grimoire");
		expect(activeThemeName("custom-1", false, "dark")).toBe("custom-1");
	});

	it("follows the device's light or dark mode when matching it", () => {
		expect(activeThemeName("parchment", true, "dark")).toBe("grimoire");
		expect(activeThemeName("grimoire", true, "light")).toBe("parchment");
		expect(activeThemeName("grimoire", true, null)).toBe("parchment");
	});
});

describe("parseCompendiumRefs", () => {
	it("keeps references with a known category and a string id, in order", () => {
		expect(
			parseCompendiumRefs('[{"category":"spells","id":"bless","extra":1},{"category":"nope","id":"x"},{"category":"rules","id":3},null,{"category":"monsters","id":"owlbear"}]'),
		).toEqual([
			{ category: "spells", id: "bless" },
			{ category: "monsters", id: "owlbear" },
		]);
	});

	it("gives an empty list for missing, broken or non-list JSON", () => {
		expect(parseCompendiumRefs(undefined)).toEqual([]);
		expect(parseCompendiumRefs("")).toEqual([]);
		expect(parseCompendiumRefs("{")).toEqual([]);
		expect(parseCompendiumRefs('{"category":"spells"}')).toEqual([]);
	});
});

describe("parseContentSources", () => {
	it("fills missing sources with defaults and ignores bad values", () => {
		expect(parseContentSources("{}")).toEqual({ srd: true, open5e: true, homebrew: true, legacy2014: false });
		expect(parseContentSources('{"open5e":false,"legacy2014":true,"srd":"no","other":false}')).toEqual({
			srd: true,
			open5e: false,
			homebrew: true,
			legacy2014: true,
		});
	});

	it("gives the defaults for missing, broken or non-object JSON", () => {
		const defaults = { srd: true, open5e: true, homebrew: true, legacy2014: false };
		expect(parseContentSources(undefined)).toEqual(defaults);
		expect(parseContentSources("not json")).toEqual(defaults);
		expect(parseContentSources("[1,2]")).toEqual(defaults);
	});
});

describe("Dragon Ledger JSON export", () => {
	it("reads a character with everything that belongs to it", async () => {
		const bundle = await loadCharacterBundle("d");
		expect(bundle).toEqual({
			character: { id: "d", name: "Drake" },
			state: { currentHp: 9, conditions: [] },
			features: [{ id: "f" }],
			hpRolls: [],
			companions: [],
			transforms: [],
			notes: [{ id: "n" }],
			settings: { cardTint: "blue" },
		});
	});

	it("wraps bundles with the format, version and time", () => {
		expect(buildExportFile([], 123)).toEqual({ format: EXPORT_FORMAT, version: EXPORT_VERSION, exportedAt: 123, characters: [] });
	});

	it("names exports after the character, without characters a file name can't hold", () => {
		expect(exportTitle("Drake")).toBe("Drake.dragonledger.json");
		expect(exportTitle('A/B: "C"')).toBe("A B C.dragonledger.json");
		expect(exportTitle("///")).toBe("Character.dragonledger.json");
		expect(exportTitle(null)).toBe("DragonLedger characters.json");
	});

	// iOS shares a file instead (see data/importFile.test.ts).
	it("shares the JSON as text through the share sheet on Android", async () => {
		const realOS = Platform.OS;
		Platform.OS = "android";
		const share = jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction" } as never);
		await shareCharacters(["d"], "Drake.dragonledger.json");
		const arg = share.mock.calls[0][0] as { title: string; message: string };
		expect(arg.title).toBe("Drake.dragonledger.json");
		const file = JSON.parse(arg.message);
		expect(file).toMatchObject({ format: "dragonledger-heroes", version: 2, characters: [{ character: { id: "d" } }] });
		share.mockRestore();
		Platform.OS = realOS;
	});
});
