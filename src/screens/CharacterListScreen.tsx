import React, { useCallback, useEffect } from "react";
import {
	View,
	Text,
	FlatList,
	Pressable,
	StyleSheet,
	Alert,
} from "react-native";
import { useCharacterStore } from "../store/characterStore";
import { useEntitlementStore } from "../store/entitlementStore";
import { canCreateCharacter } from "../purchases/entitlements";
import { useTheme } from "../theme/ThemeContext";
import { typography, spacing, radii } from "../theme/tokens";
import type { RootStackProps } from "../navigation/types";
import type { Character } from "../types/character";

export function CharacterListScreen({
	navigation,
}: RootStackProps<"CharacterList">) {
	const t = useTheme();
	const characters = useCharacterStore((s) => s.characters);
	const loadList = useCharacterStore((s) => s.loadCharacterList);
	const deleteCharacter = useCharacterStore((s) => s.deleteCharacter);
	const purchaseState = useEntitlementStore((s) => s.purchaseState);

	useEffect(() => {
		loadList();
	}, []);

	const handleCreate = useCallback(() => {
		const playable = characters.filter((c) => !c.isDraft);
		if (!canCreateCharacter(purchaseState, playable.length)) {
			Alert.alert(
				"Character Limit",
				"Upgrade to Adventurer to create more than 3 characters.",
			);
			return;
		}
		navigation.navigate("CreateWizard");
	}, [characters, purchaseState, navigation]);

	const handleOpen = useCallback(
		(c: Character) => {
			if (c.isDraft) {
				navigation.navigate("CreateWizard");
			} else {
				navigation.navigate("CharacterSheet", { characterId: c.id });
			}
		},
		[navigation],
	);

	const handleDelete = useCallback(
		(c: Character) => {
			Alert.alert(
				"Delete Character",
				`Permanently delete ${c.name}?`,
				[
					{ text: "Cancel", style: "cancel" },
					{
						text: "Delete",
						style: "destructive",
						onPress: () => deleteCharacter(c.id),
					},
				],
			);
		},
		[deleteCharacter],
	);

	const renderItem = ({ item }: { item: Character }) => {
		const level = item.classes.reduce((s, c) => s + c.level, 0);
		return (
			<Pressable
				style={[
					styles.card,
					{ backgroundColor: t.bgCard, borderColor: t.border },
				]}
				onPress={() => handleOpen(item)}
				onLongPress={() => handleDelete(item)}
			>
				<View style={styles.cardContent}>
					<Text style={[typography.h3, { color: t.text }]}>{item.name}</Text>
					<Text style={[typography.bodySmall, { color: t.textSecondary }]}>
						Level {level || 1}
						{item.isDraft ? " (Draft)" : ""}
					</Text>
				</View>
				<Text style={[typography.body, { color: t.textMuted }]}>{">"}</Text>
			</Pressable>
		);
	};

	return (
		<View style={[styles.container, { backgroundColor: t.bg }]}>
			<FlatList
				data={characters}
				keyExtractor={(c) => c.id}
				renderItem={renderItem}
				contentContainerStyle={styles.list}
				ListEmptyComponent={
					<Text
						style={[
							typography.body,
							styles.empty,
							{ color: t.textMuted },
						]}
					>
						No characters yet. Tap + to create one.
					</Text>
				}
			/>
			<Pressable
				style={[styles.fab, { backgroundColor: t.accent }]}
				onPress={handleCreate}
			>
				<Text style={[styles.fabText, { color: t.accentText }]}>+</Text>
			</Pressable>
		</View>
	);
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	list: { padding: spacing.lg },
	card: {
		flexDirection: "row",
		alignItems: "center",
		borderRadius: radii.md,
		borderWidth: StyleSheet.hairlineWidth,
		padding: spacing.lg,
		marginBottom: spacing.md,
	},
	cardContent: { flex: 1 },
	empty: { textAlign: "center", marginTop: 64 },
	fab: {
		position: "absolute",
		right: spacing.xl,
		bottom: spacing.xl,
		width: 56,
		height: 56,
		borderRadius: 28,
		alignItems: "center",
		justifyContent: "center",
		elevation: 4,
		shadowColor: "#000",
		shadowOffset: { width: 0, height: 2 },
		shadowOpacity: 0.25,
		shadowRadius: 4,
	},
	fabText: { fontSize: 28, fontWeight: "300", marginTop: -2 },
});
