/**
 * Makes content draggable onto {@link DropZone}s. The content follows the
 * finger, lifts slightly while dragged, and springs back when released
 * (the screen moves it for real if a zone accepts the drop).
 */

import React, { useCallback } from "react";
import { type StyleProp, type ViewStyle } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { useDrag } from "./DragProvider";
import { longPressHaptic } from "./haptics";
import { LONG_PRESS_MS } from "./Touchable";

/** How a drag starts. */
export type DragActivation = "move" | "longPress";

/** Distance in points the finger must move before a "move" drag starts (so taps still work). */
export const DRAG_START_DISTANCE = 8;

export interface DraggableProps<P> {
	/** What is being dragged (a tab id, an item id…), passed to the zone's onDrop. */
	payload: P;
	/**
	 * "move" (default): the drag starts once the finger moves, so taps and long
	 * presses on the content still work. "longPress": the drag starts after a
	 * long press, for content inside scrolling lists; gives haptic feedback.
	 */
	activation?: DragActivation;
	/** Turns dragging off. */
	disabled?: boolean;
	/** Called when the drag starts. */
	onDragStart?: () => void;
	/** Called when the drag ends, with the zone dropped on or null. */
	onDragEnd?: (zoneId: string | null) => void;
	/** Content. */
	children: React.ReactNode;
	/** Style for the moving wrapper. */
	style?: StyleProp<ViewStyle>;
	/** Test id for tests and E2E. */
	testID?: string;
}

/**
 * Wraps content so it can be dragged onto drop zones.
 *
 * @param props - See {@link DraggableProps}.
 * @returns The draggable content.
 */
export function Draggable<P>({
	payload,
	activation = "move",
	disabled = false,
	onDragStart,
	onDragEnd,
	children,
	style,
	testID,
}: DraggableProps<P>) {
	const drag = useDrag();
	const tx = useSharedValue(0);
	const ty = useSharedValue(0);
	const lifted = useSharedValue(0);

	/** Starts the drag on the JS thread. */
	const start = useCallback(() => {
		if (activation === "longPress") longPressHaptic();
		onDragStart?.();
		void drag.beginDrag(payload);
	}, [activation, drag, onDragStart, payload]);

	/**
	 * Reports the finger position on the JS thread.
	 *
	 * @param x - Window x.
	 * @param y - Window y.
	 */
	const move = useCallback((x: number, y: number) => drag.moveDrag({ x, y }), [drag]);

	/**
	 * Ends the drag on the JS thread. The drop completes once zone
	 * measurements are in, even if the finger lifted before they finished.
	 *
	 * @param x - Window x where the finger lifted.
	 * @param y - Window y where the finger lifted.
	 */
	const end = useCallback(
		(x: number, y: number) => {
			void drag.endDrag({ x, y }).then((zone) => onDragEnd?.(zone));
		},
		[drag, onDragEnd],
	);

	/** Abandons the drag on the JS thread (gesture cancelled). */
	const cancel = useCallback(() => {
		drag.cancelDrag();
		onDragEnd?.(null);
	}, [drag, onDragEnd]);

	const base = Gesture.Pan().enabled(!disabled);
	const pan = (activation === "longPress" ? base.activateAfterLongPress(LONG_PRESS_MS) : base.minDistance(DRAG_START_DISTANCE))
		// Explicit worklets: the conditional chain above hides these callbacks from the
		// Reanimated Babel plugin's automatic detection.
		.onStart(() => {
			"worklet";
			lifted.value = 1;
			runOnJS(start)();
		})
		.onUpdate((e) => {
			"worklet";
			tx.value = e.translationX;
			ty.value = e.translationY;
			runOnJS(move)(e.absoluteX, e.absoluteY);
		})
		.onEnd((e, success) => {
			"worklet";
			if (success) runOnJS(end)(e.absoluteX, e.absoluteY);
			else runOnJS(cancel)();
		})
		.onFinalize(() => {
			"worklet";
			tx.value = withSpring(0);
			ty.value = withSpring(0);
			lifted.value = 0;
		});

	const animated = useAnimatedStyle(() => ({
		transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: lifted.value ? 1.04 : 1 }],
		opacity: lifted.value ? 0.9 : 1,
		zIndex: lifted.value ? 10 : 0,
	}));

	return (
		<GestureDetector gesture={pan}>
			<Animated.View style={[style, animated]} testID={testID}>
				{children}
			</Animated.View>
		</GestureDetector>
	);
}
