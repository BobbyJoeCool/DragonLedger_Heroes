/** Unit tests for the file side of Import and Export: picking and reading a file, and what the share sheet gets on each platform. */

import { Platform, Share } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { pickFile } from "../../data/import/file";
import { exportTitle, shareCharacters } from "../../data/characterExport";

jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));

const mockFile = { size: 10, text: jest.fn(async () => "{}"), delete: jest.fn(), create: jest.fn(), writeSync: jest.fn(), uri: "file:///cache/x.json" };
jest.mock("expo-file-system", () => ({ File: jest.fn(() => mockFile), Paths: { cache: "cache" } }));
// Every read gives an empty record, except companions, which are a list; only what the export looks into is filled in.
jest.mock("../../db/characterDb", () => new Proxy({}, { get: (_, name) => jest.fn(async () => (name === "getCharacterCompanions" ? [] : { conditions: [] })) }));

const picker = DocumentPicker.getDocumentAsync as jest.Mock;
const realOS = Platform.OS;

beforeEach(() => {
	jest.clearAllMocks();
	mockFile.size = 10;
	picker.mockResolvedValue({ canceled: false, assets: [{ uri: "file:///cache/a", name: "Drake.json" }] });
	jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction" } as never);
});

afterEach(() => {
	Platform.OS = realOS;
});

it("reads the file chosen and deletes its cached copy", async () => {
	expect(await pickFile()).toEqual({ name: "Drake.json", text: "{}" });
	expect(mockFile.delete).toHaveBeenCalled();
});

it("returns null when the picker is cancelled", async () => {
	picker.mockResolvedValue({ canceled: true, assets: null });
	expect(await pickFile()).toBeNull();
});

it("refuses a huge file without reading it, and still deletes the copy", async () => {
	mockFile.size = 30 * 1024 * 1024;
	await expect(pickFile()).rejects.toThrow("too large");
	expect(mockFile.text).not.toHaveBeenCalled();
	expect(mockFile.delete).toHaveBeenCalled();
});

it("explains a file that can't be read, and ignores a failed clean-up", async () => {
	mockFile.text.mockRejectedValueOnce(new Error("offline"));
	mockFile.delete.mockImplementationOnce(() => {
		throw new Error("busy");
	});
	await expect(pickFile()).rejects.toThrow("couldn't be read");
});

it("shares a file on iOS and text on Android", async () => {
	Platform.OS = "ios";
	await shareCharacters(["d"], "Drake.dragonledger.json");
	expect(mockFile.writeSync).toHaveBeenCalledWith(expect.stringContaining('"format": "dragonledger-heroes"'));
	expect(Share.share).toHaveBeenLastCalledWith({ url: mockFile.uri });
	Platform.OS = "android";
	await shareCharacters(["d"], "Drake.dragonledger.json");
	expect(Share.share).toHaveBeenLastCalledWith({ title: "Drake.dragonledger.json", message: expect.stringContaining("dragonledger-heroes") });
});

it("cuts a very long name so the file name stays legal, without splitting an emoji", () => {
	const title = exportTitle("🐉".repeat(200));
	expect(title).toBe(`${"🐉".repeat(50)}.dragonledger.json`);
	expect(new TextEncoder().encode(title).length).toBeLessThanOrEqual(255);
	expect(exportTitle("Drake")).toBe("Drake.dragonledger.json");
});
