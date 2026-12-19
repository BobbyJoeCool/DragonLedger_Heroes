/**
 * Component tests for the page texture overlay
 * (`src/components/shared/PageTexture.tsx`): each theme draws its own texture,
 * and the overlay never takes touches.
 */

import React from "react";
import { render, screen } from "@testing-library/react-native";
import { TextureLayer } from "../../components/shared/PageTexture";

// The theme context imports the settings store, which opens SQLite on import.
// Component tests don't need the database, so the store is replaced with an empty one.
jest.mock("../../store/settingsStore", () => ({
	useSettingsStore: (select: (s: object) => unknown) =>
		select({ settings: null, customThemes: [] }),
}));

describe("TextureLayer", () => {
	it("draws the paper grain for Parchment", () => {
		render(<TextureLayer texture="paper" accent="#7A1E1E" />);
		const layer = screen.getByTestId("texture-paper");
		expect(layer.props.pointerEvents).toBe("none");
		expect(screen.queryByTestId("texture-vignette")).toBeNull();
	});

	it("draws the vignette for Grimoire", () => {
		render(<TextureLayer texture="vignette" accent="#D3A94E" />);
		const layer = screen.getByTestId("texture-vignette");
		expect(layer.props.pointerEvents).toBe("none");
		expect(screen.queryByTestId("texture-paper")).toBeNull();
	});
});
