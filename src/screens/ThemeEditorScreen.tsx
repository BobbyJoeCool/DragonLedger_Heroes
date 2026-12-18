import React, { useState, useMemo } from "react";
import {
	View,
	Text,
	ScrollView,
	Pressable,
	TextInput,
	StyleSheet,
	Alert,
} from "react-native";
import { useTheme } from "../theme/ThemeContext";
import {
	type ThemeTokens,
	PARCHMENT,
	GRIMOIRE,
	EDITABLE_TOKEN_KEYS,
	typography,
	spacing,
	radii,
} from "../theme/tokens";
import { useSettingsStore } from "../store/settingsStore";
import { Card } from "../components/shared/Card";
import { SectionHeader } from "../components/shared/SectionHeader";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../navigation/types";

type Props = NativeStackScreenProps<RootStackParamList, "ThemeEditor">;

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function tokenLabel(key: string): string {
	return key
		.replace(/([A-Z])/g, " $1")
		.replace(/^./, (c) => c.toUpperCase())
		.trim();
}

export function ThemeEditorScreen({ route, navigation }: Props) {
	const t = useTheme();
	const { basedOn, editId } = route.params;
	const customThemes = useSettingsStore((s) => s.customThemes);
	const addCustomTheme = useSettingsStore((s) => s.addCustomTheme);
	const updateCustomTheme = useSettingsStore((s) => s.updateCustomTheme);
	const setTheme = useSettingsStore((s) => s.setTheme);

	const baseTokens: ThemeTokens =
		editId
			? (() => {
					const existing = customThemes.find((ct) => ct.id === editId);
					if (existing) {
						try {
							return JSON.parse(existing.tokens);
						} catch {
							return basedOn === "grimoire" ? GRIMOIRE : PARCHMENT;
						}
					}
					return basedOn === "grimoire" ? GRIMOIRE : PARCHMENT;
				})()
			: basedOn === "grimoire"
				? GRIMOIRE
				: PARCHMENT;

	const existingName = editId
		? customThemes.find((ct) => ct.id === editId)?.name ?? ""
		: "";

	const [name, setName] = useState(existingName || `My ${basedOn === "grimoire" ? "Dark" : "Light"} Theme`);
	const [tokens, setTokens] = useState<Record<string, string>>(() => {
		const map: Record<string, string> = {};
		for (const key of EDITABLE_TOKEN_KEYS) {
			map[key] = baseTokens[key];
		}
		return map;
	});

	const previewTokens = useMemo<ThemeTokens>(
		() => ({ ...baseTokens, ...tokens, name } as ThemeTokens),
		[baseTokens, tokens, name],
	);

	const allValid = EDITABLE_TOKEN_KEYS.every((k) => HEX_RE.test(tokens[k]));

	const handleSave = async () => {
		if (!name.trim()) {
			Alert.alert("Name required", "Please enter a theme name.");
			return;
		}
		if (!allValid) {
			Alert.alert(
				"Invalid colors",
				"All colors must be valid hex (#RRGGBB).",
			);
			return;
		}

		const fullTokens: ThemeTokens = { ...baseTokens, ...tokens, name };

		if (editId) {
			await updateCustomTheme(editId, fullTokens);
			await setTheme(editId);
		} else {
			const id = await addCustomTheme(name, basedOn, fullTokens);
			await setTheme(id);
		}
		navigation.goBack();
	};

	return (
		<ScrollView
			style={{ backgroundColor: t.bg }}
			contentContainerStyle={styles.content}
		>
			<Card>
				<Text style={[typography.bodySmall, { color: t.textSecondary }]}>
					Theme Name
				</Text>
				<TextInput
					style={[
						styles.nameInput,
						{
							color: t.text,
							borderColor: t.border,
							backgroundColor: t.bgCard,
						},
					]}
					value={name}
					onChangeText={setName}
					placeholder="My Theme"
					placeholderTextColor={t.textMuted}
				/>
			</Card>

			<SectionHeader title="PREVIEW" />
			<View
				style={[
					styles.previewBox,
					{ backgroundColor: previewTokens.bg, borderColor: previewTokens.border },
				]}
			>
				<View
					style={[
						styles.previewCard,
						{ backgroundColor: previewTokens.bgCard },
					]}
				>
					<Text style={[typography.h3, { color: previewTokens.text }]}>
						Preview
					</Text>
					<Text
						style={[
							typography.bodySmall,
							{ color: previewTokens.textSecondary },
						]}
					>
						Secondary text
					</Text>
					<Text
						style={[
							typography.bodySmall,
							{ color: previewTokens.accent },
						]}
					>
						Accent color
					</Text>
				</View>
				<View style={styles.previewColors}>
					<View
						style={[
							styles.colorDot,
							{ backgroundColor: previewTokens.danger },
						]}
					/>
					<View
						style={[
							styles.colorDot,
							{ backgroundColor: previewTokens.success },
						]}
					/>
					<View
						style={[
							styles.colorDot,
							{ backgroundColor: previewTokens.warning },
						]}
					/>
					<View
						style={[
							styles.colorDot,
							{ backgroundColor: previewTokens.hpBar },
						]}
					/>
				</View>
			</View>

			<SectionHeader title="COLORS" />
			{EDITABLE_TOKEN_KEYS.map((key) => {
				const val = tokens[key];
				const valid = HEX_RE.test(val);
				return (
					<View key={key} style={styles.tokenRow}>
						<View
							style={[
								styles.swatch,
								{
									backgroundColor: valid ? val : "#888",
									borderColor: t.border,
								},
							]}
						/>
						<Text
							style={[
								typography.bodySmall,
								styles.tokenLabel,
								{ color: t.text },
							]}
						>
							{tokenLabel(key)}
						</Text>
						<TextInput
							style={[
								styles.tokenInput,
								{
									color: valid ? t.text : t.danger,
									borderColor: valid ? t.border : t.danger,
									backgroundColor: t.bgCard,
								},
							]}
							value={val}
							onChangeText={(v) =>
								setTokens((prev) => ({ ...prev, [key]: v }))
							}
							autoCapitalize="none"
							autoCorrect={false}
							maxLength={7}
						/>
					</View>
				);
			})}

			<View style={styles.buttonRow}>
				<Pressable
					style={[
						styles.button,
						{
							backgroundColor: allValid ? t.accent : t.textMuted,
						},
					]}
					onPress={handleSave}
					disabled={!allValid}
				>
					<Text style={[typography.body, { color: t.accentText }]}>
						{editId ? "Update Theme" : "Save Theme"}
					</Text>
				</Pressable>
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: spacing.lg, paddingBottom: spacing.xxl },
	nameInput: {
		marginTop: spacing.sm,
		paddingHorizontal: spacing.md,
		paddingVertical: spacing.sm,
		borderRadius: radii.sm,
		borderWidth: StyleSheet.hairlineWidth,
		fontSize: 15,
	},
	previewBox: {
		padding: spacing.md,
		borderRadius: radii.md,
		borderWidth: StyleSheet.hairlineWidth,
		marginBottom: spacing.lg,
	},
	previewCard: {
		padding: spacing.md,
		borderRadius: radii.sm,
		marginBottom: spacing.sm,
	},
	previewColors: {
		flexDirection: "row",
		gap: spacing.sm,
	},
	colorDot: {
		width: 24,
		height: 24,
		borderRadius: 12,
	},
	tokenRow: {
		flexDirection: "row",
		alignItems: "center",
		paddingVertical: spacing.xs,
		gap: spacing.sm,
	},
	swatch: {
		width: 28,
		height: 28,
		borderRadius: radii.sm,
		borderWidth: StyleSheet.hairlineWidth,
	},
	tokenLabel: {
		flex: 1,
	},
	tokenInput: {
		width: 90,
		paddingHorizontal: spacing.sm,
		paddingVertical: spacing.xs,
		borderRadius: radii.sm,
		borderWidth: StyleSheet.hairlineWidth,
		fontSize: 13,
		fontVariant: ["tabular-nums"],
	},
	buttonRow: {
		marginTop: spacing.xl,
	},
	button: {
		alignItems: "center",
		paddingVertical: spacing.md,
		borderRadius: radii.md,
	},
});
