/**
 * Component tests for the gesture layer: Touchable (tap, long press, haptics
 * setting, screen reader actions), DragProvider and DropZone (begin, move and
 * end a drag without a real gesture), and Draggable rendering.
 */

import React from "react";
import { Text } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import {
	DragProvider,
	Draggable,
	DropZone,
	LONG_PRESS_MS,
	Touchable,
	useDrag,
	type DragController,
} from "../../../components/gestures";
import { useSettingsStore } from "../../../store/settingsStore";
import type { AppSettings } from "../../../types/character";

/** A node in the rendered test tree. */
type TestNode = ReturnType<typeof screen.getByText>;

/**
 * Sets the haptics setting in the settings store.
 *
 * @param enabled - The value for hapticsOnLongPress, or null to clear settings (not loaded yet).
 */
function setHaptics(enabled: boolean | null): void {
	useSettingsStore.setState({
		settings: enabled === null ? null : ({ hapticsOnLongPress: enabled } as AppSettings),
	});
}

describe("Touchable", () => {
	beforeEach(() => {
		(Haptics.impactAsync as jest.Mock).mockClear();
		setHaptics(true);
	});

	it("uses the 400 ms hold time", () => {
		expect(LONG_PRESS_MS).toBe(400);
		render(<Touchable onLongPress={() => {}} testID="t"><Text>x</Text></Touchable>);
		const pressable = screen.UNSAFE_root.findAll((node: TestNode) => node.props.delayLongPress !== undefined)[0];
		expect(pressable.props.delayLongPress).toBe(400);
	});

	it("calls onPress on tap without haptics", () => {
		const onPress = jest.fn();
		render(<Touchable onPress={onPress} accessibilityLabel="Roll"><Text>Roll</Text></Touchable>);
		fireEvent.press(screen.getByRole("button", { name: "Roll" }));
		expect(onPress).toHaveBeenCalledTimes(1);
		expect(Haptics.impactAsync).not.toHaveBeenCalled();
	});

	it("calls onLongPress with a haptic when the setting is on", () => {
		const onLongPress = jest.fn();
		render(<Touchable onLongPress={onLongPress} accessibilityLabel="AC"><Text>AC</Text></Touchable>);
		fireEvent(screen.getByRole("button", { name: "AC" }), "longPress");
		expect(onLongPress).toHaveBeenCalledTimes(1);
		expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
	});

	it("skips the haptic when the setting is off", () => {
		setHaptics(false);
		const onLongPress = jest.fn();
		render(<Touchable onLongPress={onLongPress} accessibilityLabel="AC"><Text>AC</Text></Touchable>);
		fireEvent(screen.getByRole("button", { name: "AC" }), "longPress");
		expect(onLongPress).toHaveBeenCalledTimes(1);
		expect(Haptics.impactAsync).not.toHaveBeenCalled();
	});

	it("gives haptics by default before settings load", () => {
		setHaptics(null);
		render(<Touchable onLongPress={() => {}} accessibilityLabel="AC"><Text>AC</Text></Touchable>);
		fireEvent(screen.getByRole("button", { name: "AC" }), "longPress");
		expect(Haptics.impactAsync).toHaveBeenCalled();
	});

	it("offers tap and long press as screen reader actions", () => {
		const onPress = jest.fn();
		const onLongPress = jest.fn();
		render(
			<Touchable onPress={onPress} onLongPress={onLongPress} longPressLabel="Show breakdown" accessibilityLabel="STR">
				<Text>STR</Text>
			</Touchable>,
		);
		const el = screen.getByRole("button", { name: "STR" });
		expect(el.props.accessibilityActions).toEqual([
			{ name: "activate" },
			{ name: "longpress", label: "Show breakdown" },
		]);
		fireEvent(el, "accessibilityAction", { nativeEvent: { actionName: "activate" } });
		fireEvent(el, "accessibilityAction", { nativeEvent: { actionName: "longpress" } });
		expect(onPress).toHaveBeenCalledTimes(1);
		expect(onLongPress).toHaveBeenCalledTimes(1);
	});

	it("ignores gestures and screen reader actions when disabled", () => {
		const onPress = jest.fn();
		render(<Touchable onPress={onPress} disabled accessibilityLabel="Cast"><Text>Cast</Text></Touchable>);
		const el = screen.getByRole("button", { name: "Cast" });
		fireEvent.press(el);
		fireEvent(el, "accessibilityAction", { nativeEvent: { actionName: "activate" } });
		expect(onPress).not.toHaveBeenCalled();
		expect(el.props.accessibilityState).toMatchObject({ disabled: true });
	});

	it("is not a button when it has no handlers", () => {
		render(<Touchable testID="plain"><Text>Plain</Text></Touchable>);
		expect(screen.queryByRole("button")).toBeNull();
		expect(screen.getByTestId("plain").props.accessibilityActions).toBeUndefined();
	});
});

describe("DragProvider and DropZone", () => {
	let drag: DragController;

	/**
	 * Finds the native view instance behind a drop zone, whose measureInWindow
	 * the zone calls.
	 *
	 * @param id - The zone's testID.
	 * @returns The native view instance.
	 */
	function nativeViewOf(id: string): { measureInWindow: unknown } {
		const [node] = screen.UNSAFE_root.findAll(
			(n: TestNode) =>
				n.props.testID === id &&
				typeof (n.instance as { measureInWindow?: unknown } | null)?.measureInWindow === "function",
		);
		return node.instance as { measureInWindow: unknown };
	}

	/** Captures the drag controller so tests can drive a drag directly. */
	function Capture() {
		drag = useDrag();
		return null;
	}

	/**
	 * Renders two drop zones (an outer pane and an inner bag that only takes
	 * items) with measured rectangles.
	 *
	 * @param onPane - Drop handler for the pane.
	 * @param onBag - Drop handler for the bag.
	 */
	function renderZones(onPane: jest.Mock, onBag: jest.Mock) {
		render(
			<DragProvider>
				<Capture />
				<DropZone id="pane" onDrop={onPane} testID="pane">
					{(isOver) => <Text>{isOver ? "pane over" : "pane idle"}</Text>}
				</DropZone>
				<DropZone<string> id="bag" onDrop={onBag} accepts={(p) => p.startsWith("item:")} testID="bag">
					{(isOver) => <Text>{isOver ? "bag over" : "bag idle"}</Text>}
				</DropZone>
			</DragProvider>,
		);
		const rects: Record<string, [number, number, number, number]> = {
			pane: [0, 0, 400, 800],
			bag: [20, 100, 200, 100],
		};
		// The test renderer has no layout: give each zone's native view a fixed window rectangle.
		for (const id of Object.keys(rects)) {
			nativeViewOf(id).measureInWindow = (cb: (x: number, y: number, w: number, h: number) => void) =>
				cb(...rects[id]);
		}
	}

	it("highlights the zone under the finger and drops on it", async () => {
		const onPane = jest.fn();
		const onBag = jest.fn();
		renderZones(onPane, onBag);

		await act(() => drag.beginDrag("item:potion"));
		expect(drag.isDragging).toBe(true);

		act(() => drag.moveDrag({ x: 50, y: 150 }));
		expect(screen.getByText("bag over")).toBeTruthy();
		expect(screen.getByText("pane idle")).toBeTruthy();

		act(() => drag.moveDrag({ x: 300, y: 600 }));
		expect(screen.getByText("pane over")).toBeTruthy();
		expect(screen.getByText("bag idle")).toBeTruthy();

		let dropped: string | null = null;
		await act(async () => {
			dropped = await drag.endDrag({ x: 50, y: 150 });
		});
		expect(dropped).toBe("bag");
		expect(onBag).toHaveBeenCalledWith("item:potion");
		expect(onPane).not.toHaveBeenCalled();
		expect(screen.getByText("bag idle")).toBeTruthy();
		expect(drag.isDragging).toBe(false);
	});

	it("passes over zones that do not accept the payload", async () => {
		const onPane = jest.fn();
		const onBag = jest.fn();
		renderZones(onPane, onBag);
		await act(() => drag.beginDrag("tab:spells"));
		act(() => drag.moveDrag({ x: 50, y: 150 }));
		expect(screen.getByText("bag idle")).toBeTruthy();
		await act(async () => {
			await drag.endDrag({ x: 50, y: 150 });
		});
		expect(onPane).toHaveBeenCalledWith("tab:spells");
		expect(onBag).not.toHaveBeenCalled();
	});

	it("drops nowhere outside every zone, and cancel drops nothing", async () => {
		const onPane = jest.fn();
		const onBag = jest.fn();
		renderZones(onPane, onBag);
		await act(() => drag.beginDrag("item:potion"));
		let dropped: string | null = "x";
		await act(async () => {
			dropped = await drag.endDrag({ x: 900, y: 900 });
		});
		expect(dropped).toBeNull();

		await act(() => drag.beginDrag("item:potion"));
		act(() => drag.cancelDrag());
		await act(async () => {
			dropped = await drag.endDrag({ x: 50, y: 150 });
		});
		expect(dropped).toBeNull();
		expect(onPane).not.toHaveBeenCalled();
		expect(onBag).not.toHaveBeenCalled();
	});

	it("ignores moves and ends when no drag is in progress", async () => {
		renderZones(jest.fn(), jest.fn());
		act(() => drag.moveDrag({ x: 50, y: 150 }));
		expect(screen.getByText("bag idle")).toBeTruthy();
		await expect(drag.endDrag({ x: 50, y: 150 })).resolves.toBeNull();
	});

	it("completes a quick release that arrives before zone measurements finish", async () => {
		const onPane = jest.fn();
		const onBag = jest.fn();
		renderZones(onPane, onBag);
		// Hold the bag's measurement back until after the finger lifts.
		const bagView = nativeViewOf("bag");
		let finishMeasure: () => void = () => {};
		bagView.measureInWindow = (cb: (x: number, y: number, w: number, h: number) => void) => {
			finishMeasure = () => cb(20, 100, 200, 100);
		};

		let begun!: Promise<void>;
		act(() => {
			begun = drag.beginDrag("item:potion");
		});
		let ended!: Promise<string | null>;
		act(() => {
			ended = drag.endDrag({ x: 50, y: 150 });
		});
		// A second release for the same drag drops nothing.
		await expect(drag.endDrag({ x: 50, y: 150 })).resolves.toBeNull();
		expect(onBag).not.toHaveBeenCalled();

		let dropped: string | null = null;
		await act(async () => {
			finishMeasure();
			await begun;
			dropped = await ended;
		});
		expect(dropped).toBe("bag");
		expect(onBag).toHaveBeenCalledTimes(1);
		expect(onPane).not.toHaveBeenCalled();
	});

	it("drops nothing when cancelled while measurements are pending", async () => {
		const onBag = jest.fn();
		renderZones(jest.fn(), onBag);
		const bagView = nativeViewOf("bag");
		let finishMeasure: () => void = () => {};
		bagView.measureInWindow = (cb: (x: number, y: number, w: number, h: number) => void) => {
			finishMeasure = () => cb(20, 100, 200, 100);
		};
		let ended!: Promise<string | null>;
		act(() => {
			void drag.beginDrag("item:potion");
			ended = drag.endDrag({ x: 50, y: 150 });
			drag.cancelDrag();
		});
		let dropped: string | null = "x";
		await act(async () => {
			finishMeasure();
			dropped = await ended;
		});
		expect(dropped).toBeNull();
		expect(onBag).not.toHaveBeenCalled();
	});

	it("throws a clear error outside a provider", () => {
		const spy = jest.spyOn(console, "error").mockImplementation(() => {});
		expect(() => render(<Capture />)).toThrow("useDrag must be used inside a DragProvider");
		spy.mockRestore();
	});
});

describe("Draggable", () => {
	it("renders its content inside a provider", () => {
		render(
			<DragProvider>
				<Draggable payload="item:potion" testID="drag">
					<Text>Potion</Text>
				</Draggable>
				<Draggable payload="item:rope" activation="longPress" disabled>
					<Text>Rope</Text>
				</Draggable>
			</DragProvider>,
		);
		expect(screen.getByText("Potion")).toBeTruthy();
		expect(screen.getByText("Rope")).toBeTruthy();
	});
});
