import React from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { useTheme } from "../../../theme/ThemeContext";
import { typography, spacing, radii } from "../../../theme/tokens";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { MoreStackParamList } from "../../../navigation/types";

type Props = NativeStackScreenProps<MoreStackParamList, "MoreMenu">;

type NoParamRoutes = {
	[K in keyof MoreStackParamList]: MoreStackParamList[K] extends undefined
		? K
		: never;
}[keyof MoreStackParamList];

const ITEMS: { label: string; route: NoParamRoutes }[] = [
	{ label: "Resources", route: "Resources" },
	{ label: "Features & Traits", route: "Features" },
	{ label: "Companions", route: "Companions" },
	{ label: "Notes", route: "Notes" },
	// Development builds only: review shared components on a device.
	...(__DEV__ ? [{ label: "Component gallery (dev)", route: "ComponentGallery" as const }] : []),
];

/**
 * Lists the More tab's pages and opens the one tapped.
 *
 * @param props.navigation - The More stack's navigation.
 * @returns The menu.
 */
export function MoreMenuScreen({ navigation }: Props) {
	const t = useTheme();

	return (
		<View style={[styles.container, { backgroundColor: t.background }]}>
			{ITEMS.map(({ label, route }) => (
				<Pressable
					key={route}
					style={[styles.row, { borderBottomColor: t.border }]}
					onPress={() => navigation.navigate(route)}
				>
					<Text style={[typography.body, { color: t.ink }]}>{label}</Text>
					<Text style={[typography.body, { color: t.muted }]}>{">"}</Text>
				</Pressable>
			))}
		</View>
	);
}

const styles = StyleSheet.create({
	container: { flex: 1, paddingTop: spacing.lg },
	row: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "center",
		paddingHorizontal: spacing.lg,
		paddingVertical: spacing.lg,
		borderBottomWidth: StyleSheet.hairlineWidth,
	},
});
