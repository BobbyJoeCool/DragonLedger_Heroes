/**
 * Tests that a note being written on the Notes page survives the page
 * unmounting (switching tabs or moving the Notes tab between panes), and the
 * note draft store behind it.
 */

import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { NotesScreen } from "../../screens/sheet/more/NotesScreen";
import { useCharacterStore } from "../../store/characterStore";
import { useNoteDraftStore } from "../../store/noteDraftStore";

// expo-crypto has no native module in tests; new notes need an id.
jest.mock("../../utils/uuid", () => ({ newId: () => "new-note" }));

const upsertNote = jest.fn(async () => {});

/**
 * Loads a character with one saved note into the character store.
 *
 * @param characterId - The active character's id.
 */
function seed(characterId: string): void {
	useCharacterStore.setState({
		activeCharacterId: characterId,
		activeNotes: [{ id: "n1", characterId, title: "Bonds", body: "My order", sortOrder: 0, updatedAt: 0 }],
		upsertNote,
		removeNote: jest.fn(async () => {}),
	} as never);
}

beforeEach(() => {
	upsertNote.mockClear();
	useNoteDraftStore.getState().clear();
	seed("c1");
});

describe("Notes draft", () => {
	it("keeps a new note's text when the page unmounts and comes back", () => {
		const first = render(<NotesScreen />);
		fireEvent.press(screen.getByText("+ New Note"));
		fireEvent.changeText(screen.getByPlaceholderText("Title"), "Rumors");
		fireEvent.changeText(screen.getByPlaceholderText("Write your note..."), "The mayor lies");
		first.unmount();

		render(<NotesScreen />);
		expect(screen.getByDisplayValue("Rumors")).toBeTruthy();
		expect(screen.getByDisplayValue("The mayor lies")).toBeTruthy();
	});

	it("saves the draft (keeping an edited note's order) and clears it", () => {
		render(<NotesScreen />);
		fireEvent.press(screen.getByText("Bonds"));
		fireEvent.changeText(screen.getByPlaceholderText("Write your note..."), "My order, and my sister");
		fireEvent.press(screen.getByText("Save"));
		expect(upsertNote).toHaveBeenCalledWith({
			id: "n1",
			characterId: "c1",
			title: "Bonds",
			body: "My order, and my sister",
			sortOrder: 0,
		});
		expect(useNoteDraftStore.getState().draft).toBeNull();
		expect(screen.queryByPlaceholderText("Title")).toBeNull();
	});

	it("drops the draft on Cancel", () => {
		render(<NotesScreen />);
		fireEvent.press(screen.getByText("+ New Note"));
		fireEvent.changeText(screen.getByPlaceholderText("Title"), "Scratch");
		fireEvent.press(screen.getByText("Cancel"));
		expect(useNoteDraftStore.getState().draft).toBeNull();
		expect(upsertNote).not.toHaveBeenCalled();
	});

	it("does not show another character's draft", () => {
		useNoteDraftStore.getState().start({ characterId: "c2", noteId: "x", title: "Other", body: "" });
		render(<NotesScreen />);
		expect(screen.queryByDisplayValue("Other")).toBeNull();
		expect(screen.getByText("+ New Note")).toBeTruthy();
	});
});

describe("useNoteDraftStore", () => {
	it("ignores updates when there is no draft", () => {
		useNoteDraftStore.getState().update({ title: "x" });
		expect(useNoteDraftStore.getState().draft).toBeNull();
	});
});
