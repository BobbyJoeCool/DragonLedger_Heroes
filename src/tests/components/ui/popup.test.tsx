/**
 * Component tests for popups (`src/components/ui/Popup.tsx`): the popup's own
 * layout and buttons, and the provider's stack (open, close by button,
 * backdrop or action, closeTop, closeAll, onDismiss exactly once).
 */

import React from "react";
import { StyleSheet, Text } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Popup, PopupProvider, usePopup, type PopupController } from "../../../components/ui";

describe("Popup", () => {
	it("shows title, small caps subtitle and body", () => {
		render(
			<Popup title="Greataxe" subtitle="Attack roll" onClose={jest.fn()}>
				<Text>17</Text>
			</Popup>,
		);
		expect(screen.getByRole("header", { name: "Greataxe" })).toBeTruthy();
		expect(screen.getByText("ATTACK ROLL")).toBeTruthy();
		expect(screen.getByText("17")).toBeTruthy();
	});

	it("gives three buttons their label's own width and lets them move to a second row", () => {
		// Tests have no real layout, so this checks the rules that keep "Remove" from breaking in the middle.
		/**
		 * A button's combined style.
		 *
		 * @param name - Its label.
		 * @returns The style.
		 */
		const styleOf = (name: string) => StyleSheet.flatten(screen.getByRole("button", { name }).props.style);
		const three = render(<Popup title="Bless" onClose={jest.fn()} actions={[{ label: "Remove" }, { label: "Close" }, { label: "Cast" }]} />);
		expect(styleOf("Remove")).toMatchObject({ flexBasis: "auto", flexGrow: 1 });
		// flex: 1 would win over the basis and make the widths equal again.
		expect(styleOf("Remove").flex).toBeUndefined();
		expect(StyleSheet.flatten(screen.getByTestId("popup-actions").props.style).flexWrap).toBe("wrap");
		three.unmount();
		// Two buttons have room, so they keep equal widths.
		render(<Popup title="Bless" onClose={jest.fn()} actions={[{ label: "Remove" }, { label: "Close" }]} />);
		expect(styleOf("Remove").flex).toBe(1);
	});

	it("runs an action and closes, unless the action says not to", () => {
		const onClose = jest.fn();
		const roll = jest.fn();
		const keep = jest.fn();
		render(
			<Popup
				title="Greataxe"
				onClose={onClose}
				actions={[
					{ label: "Roll damage", onPress: roll },
					{ label: "Roll again", onPress: keep, closes: false, variant: "secondary" },
				]}
			/>,
		);
		fireEvent.press(screen.getByRole("button", { name: "Roll again" }));
		expect(keep).toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
		fireEvent.press(screen.getByRole("button", { name: "Roll damage" }));
		expect(roll).toHaveBeenCalled();
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it("closes from the close button", () => {
		const onClose = jest.fn();
		render(<Popup title="Hit Dice" onClose={onClose} />);
		fireEvent.press(screen.getByRole("button", { name: "Close" }));
		expect(onClose).toHaveBeenCalled();
	});
});

/**
 * Renders a PopupProvider and hands its controller to the test.
 *
 * @returns The controller from usePopup.
 */
function renderHost(): { current: PopupController } {
	const ref: { current: PopupController } = { current: null as unknown as PopupController };
	/**
	 * Captures the controller on every render.
	 *
	 * @returns Nothing visible.
	 */
	function Capture() {
		ref.current = usePopup();
		return null;
	}
	render(
		<PopupProvider>
			<Capture />
		</PopupProvider>,
	);
	return ref;
}

describe("PopupProvider", () => {
	it("opens popups on a stack and closes the top one", () => {
		const host = renderHost();
		act(() => {
			host.current.open({ title: "First" });
			host.current.open({ title: "Second" });
		});
		expect(host.current.count).toBe(2);
		expect(screen.getByText("Second")).toBeTruthy();
		act(() => host.current.closeTop());
		expect(screen.queryByText("Second")).toBeNull();
		expect(screen.getByText("First")).toBeTruthy();
	});

	it("closes from the returned function, the backdrop, and closeAll, calling onDismiss once each", () => {
		const host = renderHost();
		const a = jest.fn();
		const b = jest.fn();
		const c = jest.fn();
		let closeA = () => {};
		act(() => {
			closeA = host.current.open({ title: "A", onDismiss: a });
		});
		act(() => closeA());
		act(() => closeA()); // already closed: no second call
		expect(a).toHaveBeenCalledTimes(1);

		act(() => {
			host.current.open({ title: "B", onDismiss: b });
		});
		fireEvent.press(screen.getByTestId("popup-backdrop"));
		expect(b).toHaveBeenCalledTimes(1);
		expect(screen.queryByText("B")).toBeNull();

		act(() => {
			host.current.open({ title: "C1", onDismiss: c });
			host.current.open({ title: "C2", onDismiss: c });
		});
		act(() => host.current.closeAll());
		expect(c).toHaveBeenCalledTimes(2);
		expect(host.current.count).toBe(0);
	});

	it("closes when an action that closes is tapped", () => {
		const host = renderHost();
		const equip = jest.fn();
		act(() => {
			host.current.open({ title: "Equip set?", actions: [{ label: "Equip", onPress: equip }] });
		});
		fireEvent.press(screen.getByRole("button", { name: "Equip" }));
		expect(equip).toHaveBeenCalled();
		expect(screen.queryByText("Equip set?")).toBeNull();
	});

	it("hides the screen and lower popups from screen readers while a popup is open", () => {
		const host = renderHost();
		const underlay = () => screen.getByTestId("popup-underlay", { includeHiddenElements: true });
		expect(underlay().props.importantForAccessibility).toBe("auto");
		expect(underlay().props.accessibilityElementsHidden).toBe(false);

		act(() => {
			host.current.open({ title: "Lower" });
			host.current.open({ title: "Upper" });
		});
		expect(underlay().props.importantForAccessibility).toBe("no-hide-descendants");
		expect(underlay().props.accessibilityElementsHidden).toBe(true);
		const covered = screen.getByTestId("popup-layer-covered", { includeHiddenElements: true });
		expect(covered.props.importantForAccessibility).toBe("no-hide-descendants");
		expect(covered.props.accessibilityElementsHidden).toBe(true);
		expect(screen.getByTestId("popup-layer-top").props.importantForAccessibility).toBe("auto");

		act(() => host.current.closeAll());
		expect(underlay().props.importantForAccessibility).toBe("auto");
	});

	it("closeTop with nothing open does nothing", () => {
		const host = renderHost();
		expect(() => act(() => host.current.closeTop())).not.toThrow();
		expect(host.current.count).toBe(0);
	});

	it("usePopup throws outside a provider", () => {
		/**
		 * Calls usePopup with no provider above it.
		 *
		 * @returns Nothing.
		 */
		function Orphan() {
			usePopup();
			return null;
		}
		jest.spyOn(console, "error").mockImplementation(() => {});
		expect(() => render(<Orphan />)).toThrow("usePopup must be used inside a PopupProvider");
		jest.restoreAllMocks();
	});
});
