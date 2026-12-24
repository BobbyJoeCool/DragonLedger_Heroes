/** Unit tests for character pictures: where they're written, how they're found again, and that deleting never fails or leaves the folder. */

import { deletePortrait, portraitAddress, savePortrait } from "../../data/portraits";

const mockWrite = jest.fn();
const mockDelete = jest.fn();
const mockFolder = jest.fn();
let mockExists = true;
jest.mock("expo-file-system", () => ({
	Paths: { document: "file:///docs" },
	Directory: jest.fn((...parts: string[]) => ({ create: (options: unknown) => mockFolder(parts.join("/"), options) })),
	File: jest.fn((...parts: string[]) => {
		const uri = parts.join("/");
		return { uri, exists: mockExists, write: (...args: unknown[]) => mockWrite(uri, ...args), delete: () => mockDelete(uri) };
	}),
}));

beforeEach(() => {
	jest.clearAllMocks();
	mockExists = true;
});

it("writes the picture and stores a path that survives the documents folder moving", () => {
	expect(savePortrait("c1", { base64: "abcd", type: "jpg" })).toBe("portraits/c1.jpg");
	expect(mockFolder).toHaveBeenCalledWith("file:///docs/portraits", { intermediates: true, idempotent: true });
	expect(mockWrite).toHaveBeenCalledWith("file:///docs/portraits/c1.jpg", "abcd", { encoding: "base64" });
	expect(portraitAddress("portraits/c1.jpg")).toBe("file:///docs/portraits/c1.jpg");
});

it("has no address without a picture, and leaves a full address as it is", () => {
	expect(portraitAddress(null)).toBeNull();
	expect(portraitAddress("file:///elsewhere/me.png")).toBe("file:///elsewhere/me.png");
});

it("deletes only the app's own pictures, and never fails", () => {
	deletePortrait("portraits/c1.jpg");
	expect(mockDelete).toHaveBeenCalledWith("file:///docs/portraits/c1.jpg");
	mockDelete.mockClear();
	deletePortrait(null);
	deletePortrait("file:///elsewhere/me.png");
	mockExists = false;
	deletePortrait("portraits/gone.jpg");
	expect(mockDelete).not.toHaveBeenCalled();
	mockExists = true;
	mockDelete.mockImplementationOnce(() => {
		throw new Error("busy");
	});
	expect(() => deletePortrait("portraits/c1.jpg")).not.toThrow();
});
