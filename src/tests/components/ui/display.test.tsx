/**
 * Component tests for the display components in `src/components/ui` and the
 * rebuilt shared components: frames, sub-box, empty state, HP capsule, badge
 * and section header. Also renders the dev component gallery in both themes
 * as a smoke test.
 */

import React from "react";
import { Text } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import {
	ColorFrame,
	DoubleFrame,
	EmptyState,
	FRAME_PATHS,
	PopupProvider,
	SubBox,
	TaperedDivider,
	type FrameKind,
} from "../../../components/ui";
import { DragProvider } from "../../../components/gestures";
import { Badge } from "../../../components/shared/Badge";
import { HpBar, hpFraction } from "../../../components/shared/HpBar";
import { SectionHeader } from "../../../components/shared/SectionHeader";
import { StatBox } from "../../../components/shared/StatBox";
import { ComponentGalleryScreen } from "../../../screens/dev/ComponentGalleryScreen";
import { PARCHMENT } from "../../../theme/tokens";

describe("frame data", () => {
	const kinds: FrameKind[] = [
		"armorClass", "initiative", "speed", "passivePerception", "passiveInsight", "inspiration",
		"str", "dex", "con", "int", "wis", "cha",
	];

	it("has all 12 frames, each with outer, emblem, rails and diamond paths", () => {
		expect(Object.keys(FRAME_PATHS).sort()).toEqual([...kinds].sort());
		for (const kind of kinds) {
			expect(FRAME_PATHS[kind]).toHaveLength(4);
			for (const p of FRAME_PATHS[kind]) {
				expect(p.d).toMatch(/^M/);
				expect(p.strokeWidth).toBeGreaterThan(0);
			}
		}
	});
});

describe("ColorFrame", () => {
	it("draws its content and keeps the 160:144 aspect ratio", () => {
		render(
			<ColorFrame kind="armorClass" width={160} testID="ac">
				<Text>17</Text>
			</ColorFrame>,
		);
		expect(screen.getByText("17")).toBeTruthy();
		const style = [screen.getByTestId("ac").props.style].flat(3).reduce((a, s) => ({ ...a, ...s }), {});
		expect(style.width).toBe(160);
		expect(style.height).toBe(144);
	});

	it("dims when asked (Inspiration off)", () => {
		render(<ColorFrame kind="inspiration" dimmed testID="insp" />);
		const style = [screen.getByTestId("insp").props.style].flat(3).reduce((a, s) => ({ ...a, ...s }), {});
		expect(style.opacity).toBeLessThan(1);
	});
});

describe("SubBox", () => {
	it("shows its label as a header and its top-right note", () => {
		render(
			<SubBox label="Hit Points" topRight={<Text>Temp 0</Text>}>
				<Text>body</Text>
			</SubBox>,
		);
		expect(screen.getByRole("header", { name: "Hit Points" })).toBeTruthy();
		expect(screen.getByText("Temp 0")).toBeTruthy();
		expect(screen.getByText("body")).toBeTruthy();
	});
});

describe("EmptyState", () => {
	it("shows title, message and actions, first one primary", () => {
		const add = jest.fn();
		const starter = jest.fn();
		render(
			<EmptyState
				title="Nothing carried"
				message="Add items one by one."
				actions={[
					{ label: "+ Add item", onPress: add },
					{ label: "Starting package", onPress: starter },
				]}
			/>,
		);
		expect(screen.getByRole("header", { name: "Nothing carried" })).toBeTruthy();
		fireEvent.press(screen.getByRole("button", { name: "Starting package" }));
		expect(starter).toHaveBeenCalled();
		expect(add).not.toHaveBeenCalled();
	});

	it("renders without actions", () => {
		render(<EmptyState title="No notes yet" message="Session notes go here." />);
		expect(screen.queryByRole("button")).toBeNull();
	});
});

describe("HpBar", () => {
	it.each([
		[52, 52, 1],
		[26, 52, 0.5],
		[0, 52, 0],
		[60, 52, 1],
		[-5, 52, 0],
		[10, 0, 0],
	])("%i / %i fills %f of the bar", (current, max, expected) => {
		expect(hpFraction(current, max)).toBeCloseTo(expected);
	});

	it("shows current / max and temp HP, and is tappable when given handlers", () => {
		const onPress = jest.fn();
		const onLongPress = jest.fn();
		render(<HpBar current={40} max={52} temp={5} onPress={onPress} onLongPress={onLongPress} />);
		expect(screen.getByText("40 / 52  +5 temp")).toBeTruthy();
		const bar = screen.getByRole("button", { name: "Hit points 40 of 52, 5 temporary" });
		fireEvent.press(bar);
		fireEvent(bar, "longPress");
		expect(onPress).toHaveBeenCalled();
		expect(onLongPress).toHaveBeenCalled();
	});

	it("is not a button without handlers", () => {
		render(<HpBar current={52} max={52} temp={0} />);
		expect(screen.queryByRole("button")).toBeNull();
		expect(screen.getByText("52 / 52")).toBeTruthy();
	});
});

describe("rebuilt shared components", () => {
	it("Badge maps debuff to an accent-filled chip", () => {
		render(<Badge label="Poisoned" variant="debuff" />);
		const chip = screen.getByText("Poisoned");
		const style = [chip.props.style].flat(3).reduce((a, s) => ({ ...a, ...s }), {});
		expect(style.color).toBe(PARCHMENT.surface);
	});

	it("SectionHeader is a header with a divider", () => {
		render(<SectionHeader title="Abilities" />);
		expect(screen.getByRole("header", { name: "Abilities" })).toBeTruthy();
	});

	it("StatBox becomes a button only with onPress", () => {
		const onPress = jest.fn();
		const { rerender } = render(<StatBox label="AC" value={17} />);
		expect(screen.queryByRole("button")).toBeNull();
		rerender(<StatBox label="Init" value="+2" onPress={onPress} />);
		fireEvent.press(screen.getByRole("button", { name: "Init +2" }));
		expect(onPress).toHaveBeenCalled();
	});

	it("DoubleFrame and TaperedDivider render", () => {
		render(
			<>
				<DoubleFrame dimmed>
					<Text>Greataxe</Text>
				</DoubleFrame>
				<TaperedDivider />
			</>,
		);
		expect(screen.getByText("Greataxe")).toBeTruthy();
	});
});

describe("ComponentGalleryScreen", () => {
	it("renders in Parchment, switches to Grimoire, and opens a popup", () => {
		render(
			<DragProvider>
				<PopupProvider>
					<ComponentGalleryScreen />
				</PopupProvider>
			</DragProvider>,
		);
		expect(screen.getByText("Greataxe")).toBeTruthy();
		fireEvent.press(screen.getByRole("tab", { name: "Grimoire" }));
		expect(screen.getByRole("tab", { name: "Grimoire" }).props.accessibilityState).toMatchObject({ selected: true });
		fireEvent.press(screen.getByRole("button", { name: "Open sample popup" }));
		expect(screen.getByText("Spend Hit Dice")).toBeTruthy();
	});
});
