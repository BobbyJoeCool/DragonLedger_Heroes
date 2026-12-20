/**
 * The one tap / long press handler every element uses (docs/UI_DESIGN.md,
 * "Interaction rules"): tap acts, long press explains. Long press waits
 * {@link LONG_PRESS_MS}, gives haptic feedback when the setting is on, and is
 * also offered to screen readers as a named action.
 */

import React from "react";
import {
	type AccessibilityState,
	Pressable,
	type AccessibilityActionEvent,
	type AccessibilityRole,
	type Insets,
	type PressableStateCallbackType,
	type StyleProp,
	type ViewStyle,
} from "react-native";
import { longPressHaptic } from "./haptics";

/** How long a press must be held to count as a long press, in milliseconds. */
export const LONG_PRESS_MS = 400;

export interface TouchableProps {
	/** Tap: roll, toggle, open or use the thing. Omit when a tap does nothing. */
	onPress?: () => void;
	/** Long press: explanation and options. Omit when there is nothing to explain. */
	onLongPress?: () => void;
	/** What a long press does, read by screen readers ("Show breakdown"). Defaults to "Show details". */
	longPressLabel?: string;
	/** Ignores both gestures and reports the element as disabled. */
	disabled?: boolean;
	/** Content. */
	children: React.ReactNode;
	/** Style, or a function of the pressed state. Pressed elements dim slightly unless a function is given. */
	style?: StyleProp<ViewStyle> | ((state: PressableStateCallbackType) => StyleProp<ViewStyle>);
	/** Screen reader role (defaults to "button" when there is a tap or long press). */
	accessibilityRole?: AccessibilityRole;
	/** Screen reader label. */
	accessibilityLabel?: string;
	/** Screen reader hint. */
	accessibilityHint?: string;
	/** Extra screen reader state (checked, selected…); disabled is always set from `disabled`. */
	accessibilityState?: AccessibilityState;
	/** Extra touch area around the element. */
	hitSlop?: number | Insets;
	/** Test id for tests and E2E. */
	testID?: string;
}

/**
 * Wraps content in the app's standard tap / long press gesture.
 *
 * Side effect: a recognized long press triggers {@link longPressHaptic}.
 *
 * @param props - See {@link TouchableProps}.
 * @returns The pressable element.
 */
export function Touchable({
	onPress,
	onLongPress,
	longPressLabel = "Show details",
	disabled = false,
	children,
	style,
	accessibilityRole,
	accessibilityLabel,
	accessibilityHint,
	accessibilityState,
	hitSlop,
	testID,
}: TouchableProps) {
	const interactive = !!(onPress || onLongPress);

	/** Runs the long press action with haptic feedback. */
	const handleLongPress = onLongPress
		? () => {
				longPressHaptic();
				onLongPress();
			}
		: undefined;

	const actions = [
		...(onPress ? [{ name: "activate" as const }] : []),
		...(onLongPress ? [{ name: "longpress" as const, label: longPressLabel }] : []),
	];

	/**
	 * Maps screen reader actions to the same handlers as touch.
	 *
	 * @param event - The accessibility action the user chose.
	 */
	const handleAccessibilityAction = (event: AccessibilityActionEvent) => {
		if (disabled) return;
		if (event.nativeEvent.actionName === "activate") onPress?.();
		if (event.nativeEvent.actionName === "longpress") handleLongPress?.();
	};

	return (
		<Pressable
			onPress={onPress}
			onLongPress={handleLongPress}
			delayLongPress={LONG_PRESS_MS}
			disabled={disabled || !interactive}
			hitSlop={hitSlop}
			testID={testID}
			accessibilityRole={accessibilityRole ?? (interactive ? "button" : undefined)}
			accessibilityLabel={accessibilityLabel}
			accessibilityHint={accessibilityHint}
			accessibilityState={interactive ? { ...accessibilityState, disabled } : accessibilityState}
			accessibilityActions={actions.length > 0 ? actions : undefined}
			onAccessibilityAction={actions.length > 0 ? handleAccessibilityAction : undefined}
			style={
				typeof style === "function"
					? style
					: ({ pressed }) => [style, pressed && interactive ? { opacity: 0.75 } : null]
			}
		>
			{children}
		</Pressable>
	);
}
