/** Empty state for any list: dashed accent circle with an icon, a title, one sentence, and the actions that fill it. */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, spacing } from "../../theme/tokens";
import { Button, type ButtonVariant } from "./Button";

/** One action button under an empty state. */
export interface EmptyStateAction {
	/** Button text ("+ Add a spell"). */
	label: string;
	/** Called on tap. */
	onPress: () => void;
	/** Defaults to primary for the first action, secondary for the rest. */
	variant?: ButtonVariant;
}

/**
 * Renders an empty state, centered in its container.
 *
 * @param props.icon - Element drawn inside the dashed circle (e.g. an Icon in the accent color).
 * @param props.title - Title in the display font ("No spells yet").
 * @param props.message - One sentence explaining what goes here.
 * @param props.actions - Buttons that fill the list.
 * @param props.testID - Test id for tests and E2E.
 * @returns The empty state.
 */
export function EmptyState({
	icon,
	title,
	message,
	actions = [],
	testID,
}: {
	icon?: React.ReactNode;
	title: string;
	message: string;
	actions?: EmptyStateAction[];
	testID?: string;
}) {
	const t = useTheme();
	return (
		<View style={styles.wrap} testID={testID}>
			<View style={[styles.circle, { borderColor: t.accent }]}>{icon}</View>
			<Text accessibilityRole="header" style={[styles.title, { color: t.accent, fontFamily: t.fontDisplay }]}>
				{title}
			</Text>
			<Text style={[styles.message, { color: t.muted }]}>{message}</Text>
			{actions.length > 0 ? (
				<View style={styles.actions}>
					{actions.map((a, i) => (
						<Button
							key={a.label}
							size="sm"
							label={a.label}
							onPress={a.onPress}
							variant={a.variant ?? (i === 0 ? "primary" : "secondary")}
						/>
					))}
				</View>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { alignItems: "center", justifyContent: "center", padding: spacing.xl, gap: spacing.sm },
	circle: {
		width: 72,
		height: 72,
		borderRadius: 36,
		borderWidth: 1.5,
		borderStyle: "dashed",
		alignItems: "center",
		justifyContent: "center",
		marginBottom: spacing.sm,
	},
	title: { fontSize: 22, textAlign: "center" },
	message: { fontFamily: FONTS.body, fontSize: 15, textAlign: "center", maxWidth: 320 },
	actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm, flexWrap: "wrap", justifyContent: "center" },
});
