/**
 * Colorable stat and ability frames. The frame is drawn from path data in the
 * theme accent, so it follows the theme; content (the value) sits on top.
 */

import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useTheme } from "../../theme/ThemeContext";
import { FRAME_PATHS, FRAME_VIEWBOX, type FrameKind } from "./frameData";

export interface ColorFrameProps {
	/** Which frame to draw. */
	kind: FrameKind;
	/** Width in points; height follows the 160:144 aspect ratio. */
	width?: number;
	/** Overrides the accent color. */
	color?: string;
	/** Draws at reduced opacity (e.g. Inspiration when off). */
	dimmed?: boolean;
	/** Content drawn over the frame, centered (value, second line). */
	children?: React.ReactNode;
	/** Extra style for the outer box. */
	style?: StyleProp<ViewStyle>;
	/** Test id for tests and E2E. */
	testID?: string;
}

/**
 * Draws a colorable frame with optional content on top.
 *
 * @param props - See {@link ColorFrameProps}.
 * @returns The frame.
 */
export function ColorFrame({ kind, width = 104, color, dimmed = false, children, style, testID }: ColorFrameProps) {
	const t = useTheme();
	const height = (width * FRAME_VIEWBOX.height) / FRAME_VIEWBOX.width;
	const stroke = color ?? t.accent;
	return (
		<View testID={testID} style={[{ width, height, opacity: dimmed ? 0.45 : 1 }, style]}>
			<Svg
				width={width}
				height={height}
				viewBox={`0 0 ${FRAME_VIEWBOX.width} ${FRAME_VIEWBOX.height}`}
				style={StyleSheet.absoluteFill}
			>
				{FRAME_PATHS[kind].map((p, i) => (
					<Path
						key={i}
						d={p.d}
						fill="none"
						stroke={stroke}
						strokeWidth={p.strokeWidth}
						strokeOpacity={p.opacity ?? 1}
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				))}
			</Svg>
			{/* Content sits in the body of the frame, below the emblem. */}
			<View style={[StyleSheet.absoluteFill, styles.content, { paddingTop: height * 0.3 }]}>{children}</View>
		</View>
	);
}

const styles = StyleSheet.create({
	content: { alignItems: "center", justifyContent: "center", paddingBottom: "8%" },
});
