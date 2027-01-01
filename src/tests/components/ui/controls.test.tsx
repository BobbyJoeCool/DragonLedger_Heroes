/**
 * Component tests for the shared input controls in `src/components/ui`:
 * Button, Chip, Switch, SegmentedControl, Stepper, RadioCard, Pips and
 * ResourceTracker. Covers what each does on tap, its limits, and its
 * accessibility state.
 */

import React from "react";
import { StyleSheet } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import {
	Button,
	Chip,
	MAX_PIPS,
	Pips,
	RadioCard,
	ResourceTracker,
	SegmentedControl,
	Stepper,
	Switch,
	clamp,
	nextPipValue,
} from "../../../components/ui";

describe("Button", () => {
	it("calls onPress on tap", () => {
		const onPress = jest.fn();
		render(<Button label="Roll" onPress={onPress} />);
		fireEvent.press(screen.getByRole("button", { name: "Roll" }));
		expect(onPress).toHaveBeenCalledTimes(1);
	});

	it("ignores taps while disabled and reports it", () => {
		const onPress = jest.fn();
		render(<Button label="Roll" onPress={onPress} disabled />);
		const button = screen.getByRole("button", { name: "Roll" });
		fireEvent.press(button);
		expect(onPress).not.toHaveBeenCalled();
		expect(button.props.accessibilityState).toMatchObject({ disabled: true });
	});
});

describe("Chip", () => {
	it("is plain text without handlers", () => {
		render(<Chip label="CHA" />);
		expect(screen.queryByRole("button")).toBeNull();
		expect(screen.getByText("CHA")).toBeTruthy();
	});

	it("is a button with handlers, for tap and long press", () => {
		const onPress = jest.fn();
		const onLongPress = jest.fn();
		render(<Chip label="Poisoned" variant="filled" onPress={onPress} onLongPress={onLongPress} />);
		const chip = screen.getByRole("button", { name: "Poisoned" });
		fireEvent.press(chip);
		fireEvent(chip, "longPress");
		expect(onPress).toHaveBeenCalledTimes(1);
		expect(onLongPress).toHaveBeenCalledTimes(1);
	});
});

describe("Switch", () => {
	it("sends the opposite value on tap", () => {
		const onChange = jest.fn();
		const { rerender } = render(<Switch value={false} onValueChange={onChange} accessibilityLabel="Haptics" />);
		fireEvent.press(screen.getByRole("switch"));
		expect(onChange).toHaveBeenLastCalledWith(true);
		rerender(<Switch value onValueChange={onChange} accessibilityLabel="Haptics" />);
		expect(screen.getByRole("switch").props.accessibilityState).toMatchObject({ checked: true });
		fireEvent.press(screen.getByRole("switch"));
		expect(onChange).toHaveBeenLastCalledWith(false);
	});

	it("does nothing while disabled", () => {
		const onChange = jest.fn();
		render(<Switch value={false} onValueChange={onChange} disabled />);
		fireEvent.press(screen.getByRole("switch"));
		expect(onChange).not.toHaveBeenCalled();
	});
});

describe("SegmentedControl", () => {
	const options = [
		{ value: "az", label: "A–Z" },
		{ value: "ability", label: "By ability" },
	] as const;

	it("reports the tapped option and marks the selected one", () => {
		const onChange = jest.fn();
		render(<SegmentedControl options={[...options]} value="az" onChange={onChange} />);
		expect(screen.getByRole("tab", { name: "A–Z" }).props.accessibilityState).toMatchObject({ selected: true });
		fireEvent.press(screen.getByRole("tab", { name: "By ability" }));
		expect(onChange).toHaveBeenCalledWith("ability");
	});

	it("ignores a tap on the already selected option", () => {
		const onChange = jest.fn();
		render(<SegmentedControl options={[...options]} value="az" onChange={onChange} />);
		fireEvent.press(screen.getByRole("tab", { name: "A–Z" }));
		expect(onChange).not.toHaveBeenCalled();
	});

	it("keeps little space beside the labels of equal segments, so short words don't break on a phone", () => {
		/** @returns The space beside the first label. */
		const padding = () => StyleSheet.flatten(screen.getByRole("tab", { name: "A–Z" }).props.style).paddingHorizontal;
		render(<SegmentedControl options={[...options]} value="az" onChange={jest.fn()} grow />);
		expect(padding()).toBe(4);
		// Segments as wide as their words don't need it.
		screen.rerender(<SegmentedControl options={[...options]} value="az" onChange={jest.fn()} />);
		expect(padding()).toBe(12);
	});

	it("lets equal segments move to another row instead of getting narrower than their label", () => {
		render(<SegmentedControl options={[...options]} value="az" onChange={jest.fn()} grow />);
		const segment = StyleSheet.flatten(screen.getByRole("tab", { name: "A–Z" }).props.style);
		expect(segment.flexGrow).toBe(1);
		// Together less than the whole width: with the control's border, 100% would always move the last one down.
		expect(parseFloat(segment.minWidth) * options.length).toBeLessThan(98);
		expect(parseFloat(segment.minWidth) * options.length).toBeGreaterThan(85);
		// `flex` or `flexShrink` would squeeze a long word instead.
		expect(segment.flex).toBeUndefined();
		expect(segment.flexShrink).toBeUndefined();
		expect(StyleSheet.flatten((screen.toJSON() as unknown as { props: { style: object } }).props.style)).toMatchObject({ flexWrap: "wrap" });
	});
});

describe("Stepper", () => {
	it("clamps values to the range", () => {
		expect(clamp(5, 0, 3)).toBe(3);
		expect(clamp(-1, 0, 3)).toBe(0);
		expect(clamp(2, 0, 3)).toBe(2);
	});

	it("steps up and down and shows the formatted value", () => {
		const onChange = jest.fn();
		render(<Stepper value={2} min={0} max={6} onChange={onChange} format={(v) => `${v} dice`} testID="hd" />);
		expect(screen.getByTestId("hd-value")).toHaveTextContent("2 dice");
		fireEvent.press(screen.getByTestId("hd-plus"));
		expect(onChange).toHaveBeenLastCalledWith(3);
		fireEvent.press(screen.getByTestId("hd-minus"));
		expect(onChange).toHaveBeenLastCalledWith(1);
	});

	it("disables − at the minimum and + at the maximum", () => {
		const onChange = jest.fn();
		const { rerender } = render(<Stepper value={0} min={0} max={6} onChange={onChange} testID="hd" />);
		fireEvent.press(screen.getByTestId("hd-minus"));
		expect(onChange).not.toHaveBeenCalled();
		rerender(<Stepper value={6} min={0} max={6} onChange={onChange} testID="hd" />);
		fireEvent.press(screen.getByTestId("hd-plus"));
		expect(onChange).not.toHaveBeenCalled();
	});

	it("never steps past a limit with a large step", () => {
		const onChange = jest.fn();
		render(<Stepper value={8} min={0} max={10} step={5} onChange={onChange} testID="s" />);
		fireEvent.press(screen.getByTestId("s-plus"));
		expect(onChange).toHaveBeenCalledWith(10);
	});
});

describe("RadioCard", () => {
	it("reports its checked state and calls onPress", () => {
		const onPress = jest.fn();
		render(<RadioCard label="Max dice + roll" description="12 + 1d12 + 4" selected onPress={onPress} />);
		const radio = screen.getByRole("radio");
		expect(radio.props.accessibilityState).toMatchObject({ checked: true });
		fireEvent.press(radio);
		expect(onPress).toHaveBeenCalled();
		expect(screen.getByText("12 + 1d12 + 4")).toBeTruthy();
	});
});

describe("Pips", () => {
	it.each([
		[2, 2, 1, 1], // tap a filled pip: spend one
		[2, 2, 0, 1],
		[0, 2, 0, 1], // tap an empty pip: restore one
		[1, 3, 2, 2],
		[0, 1, 0, 1],
	])("current %i of %i, tapping pip %i gives %i", (current, max, index, expected) => {
		expect(nextPipValue(current, max, index)).toBe(expected);
	});

	it("draws one pip per use, up to the maximum, and taps change the count", () => {
		const onChange = jest.fn();
		render(<Pips current={1} max={3} onChange={onChange} testID="cd" />);
		expect(screen.getAllByRole("button")).toHaveLength(3);
		fireEvent.press(screen.getByTestId("cd-0"));
		expect(onChange).toHaveBeenCalledWith(0);
		fireEvent.press(screen.getByTestId("cd-2"));
		expect(onChange).toHaveBeenCalledWith(2);
	});

	it("is display-only without onChange", () => {
		render(<Pips current={1} max={2} />);
		expect(screen.queryByRole("button")).toBeNull();
	});

	it("never draws more than MAX_PIPS", () => {
		render(<Pips current={7} max={9} testID="p" />);
		expect(screen.queryByTestId(`p-${MAX_PIPS}`)).toBeNull();
		expect(screen.getByTestId(`p-${MAX_PIPS - 1}`)).toBeTruthy();
	});
});

describe("ResourceTracker", () => {
	it("uses pips for pools of 5 or fewer", () => {
		render(<ResourceTracker current={2} max={5} onChange={jest.fn()} testID="r" />);
		expect(screen.getByTestId("r-4")).toBeTruthy();
		expect(screen.queryByTestId("r-value")).toBeNull();
	});

	it("uses a counter with Set for bigger pools", () => {
		const onChange = jest.fn();
		const onSet = jest.fn();
		render(<ResourceTracker current={30} max={30} onChange={onChange} onSet={onSet} testID="loh" />);
		expect(screen.getByTestId("loh-value")).toHaveTextContent("30 / 30");
		fireEvent.press(screen.getByTestId("loh-minus"));
		expect(onChange).toHaveBeenCalledWith(29);
		fireEvent.press(screen.getByTestId("loh-set"));
		expect(onSet).toHaveBeenCalled();
	});

	it("hides Set when no onSet is given", () => {
		render(<ResourceTracker current={10} max={30} onChange={jest.fn()} testID="loh" />);
		expect(screen.queryByTestId("loh-set")).toBeNull();
	});
});
