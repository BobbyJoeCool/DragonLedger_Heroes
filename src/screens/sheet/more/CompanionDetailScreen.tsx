import React, { useEffect, useState, useCallback } from "react";
import {
	View,
	Text,
	ScrollView,
	Pressable,
	StyleSheet,
	Alert,
} from "react-native";
import { useCharacterStore } from "../../../store/characterStore";
import { useTheme } from "../../../theme/ThemeContext";
import { typography, spacing, radii } from "../../../theme/tokens";
import { Card } from "../../../components/shared/Card";
import { StatBox } from "../../../components/shared/StatBox";
import { HpBar } from "../../../components/shared/HpBar";
import { Badge } from "../../../components/shared/Badge";
import { SectionHeader } from "../../../components/shared/SectionHeader";
import { abilityModifier } from "../../../engine/abilities";
import { getById } from "../../../db/contentDb";
import type { ContentMonster } from "../../../types/content";
import type { AbilityKey } from "../../../types/mechanicalEffects";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { MoreStackParamList } from "../../../navigation/types";

type Props = NativeStackScreenProps<MoreStackParamList, "CompanionDetail">;

const ABILITY_ORDER: AbilityKey[] = ["STR", "DEX", "CON", "INT", "WIS", "CHA"];

function parseAbilityScores(raw: string): Record<AbilityKey, number> {
	try {
		return JSON.parse(raw);
	} catch {
		return { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 };
	}
}

function parseSpeeds(raw: string): Record<string, number> {
	try {
		return JSON.parse(raw);
	} catch {
		return { walk: 30 };
	}
}

function parseJsonArray(raw: string | null): string[] {
	if (!raw) return [];
	try {
		return JSON.parse(raw);
	} catch {
		return [];
	}
}

function formatMod(score: number): string {
	const mod = abilityModifier(score);
	return mod >= 0 ? `+${mod}` : String(mod);
}

function crDisplay(cr: number): string {
	if (cr === 0.125) return "1/8";
	if (cr === 0.25) return "1/4";
	if (cr === 0.5) return "1/2";
	return String(cr);
}

export function CompanionDetailScreen({ route }: Props) {
	const t = useTheme();
	const { companionId } = route.params;
	const companion = useCharacterStore((s) =>
		s.activeCompanions.find((c) => c.id === companionId),
	);
	const updateCompanionHp = useCharacterStore((s) => s.updateCompanionHp);

	const [monster, setMonster] = useState<ContentMonster | null>(null);

	useEffect(() => {
		if (!companion) return;
		getById<ContentMonster>("contentMonsters", companion.contentMonsterId).then(
			setMonster,
		);
	}, [companion?.contentMonsterId]);

	const handleHpTap = useCallback(() => {
		if (!companion || !monster) return;
		const maxHp = companion.maxHpOverride ?? (parseInt(monster.hitDice, 10) || 1);
		Alert.prompt(
			"Modify Companion HP",
			"Enter damage (negative) or healing (positive):",
			[
				{ text: "Cancel", style: "cancel" },
				{
					text: "Apply",
					onPress: (val: string | undefined) => {
						const amount = parseInt(val ?? "0", 10);
						if (isNaN(amount) || amount === 0) return;
						const newHp = Math.max(
							0,
							Math.min(maxHp, companion.currentHp + amount),
						);
						updateCompanionHp(companionId, newHp);
					},
				},
			],
			"plain-text",
		);
	}, [companion, monster, companionId, updateCompanionHp]);

	if (!companion) {
		return (
			<View style={[styles.center, { backgroundColor: t.bg }]}>
				<Text style={[typography.body, { color: t.textMuted }]}>
					Companion not found.
				</Text>
			</View>
		);
	}

	if (!monster) {
		return (
			<View style={[styles.center, { backgroundColor: t.bg }]}>
				<Text style={[typography.body, { color: t.textMuted }]}>
					Loading stat block...
				</Text>
			</View>
		);
	}

	const scores = parseAbilityScores(monster.abilityScores);
	const speeds = parseSpeeds(monster.speeds);
	const maxHp = companion.maxHpOverride ?? (parseInt(monster.hitDice, 10) || 1);
	const saves = parseJsonArray(monster.savingThrows);
	const skills = parseJsonArray(monster.skillProficiencies);
	const resistances = parseJsonArray(monster.resistances);
	const immunities = parseJsonArray(monster.immunities);
	const vulnerabilities = parseJsonArray(monster.vulnerabilities);
	const condImmunities = parseJsonArray(monster.conditionImmunities);

	const speedLine = Object.entries(speeds)
		.map(([k, v]) => `${k} ${v} ft.`)
		.join(", ");

	return (
		<ScrollView
			style={{ backgroundColor: t.bg }}
			contentContainerStyle={styles.content}
		>
			<Card>
				<Text style={[typography.h2, { color: t.text }]}>
					{companion.customName ?? monster.name}
				</Text>
				<Text style={[typography.bodySmall, { color: t.textSecondary }]}>
					{monster.size} {monster.type}, CR {crDisplay(monster.cr)}
				</Text>
				{companion.customName && (
					<Text style={[typography.bodySmall, { color: t.textMuted }]}>
						({monster.name})
					</Text>
				)}
			</Card>

			<Card>
				<View style={styles.statLine}>
					<Text style={[typography.bodySmall, { color: t.textSecondary }]}>
						AC
					</Text>
					<Text style={[typography.body, { color: t.text }]}>
						{monster.ac}
						{monster.acType ? ` (${monster.acType})` : ""}
					</Text>
				</View>

				<HpBar
					current={companion.currentHp}
					max={maxHp}
					temp={0}
					onPress={handleHpTap}
				/>

				<View style={styles.statLine}>
					<Text style={[typography.bodySmall, { color: t.textSecondary }]}>
						Hit Dice
					</Text>
					<Text style={[typography.body, { color: t.text }]}>
						{monster.hitDice}
					</Text>
				</View>

				<View style={styles.statLine}>
					<Text style={[typography.bodySmall, { color: t.textSecondary }]}>
						Speed
					</Text>
					<Text style={[typography.body, { color: t.text }]}>{speedLine}</Text>
				</View>
			</Card>

			<SectionHeader title="ABILITY SCORES" />
			<View style={styles.abilityRow}>
				{ABILITY_ORDER.map((key) => (
					<Pressable
						key={key}
						style={[styles.abilityBox, { borderColor: t.border }]}
						onPress={() =>
							Alert.alert(
								`${key} Check`,
								`Roll d20 ${formatMod(scores[key])}`,
							)
						}
					>
						<Text style={[typography.bodySmall, { color: t.textSecondary }]}>
							{key}
						</Text>
						<Text style={[typography.h3, { color: t.text }]}>
							{scores[key]}
						</Text>
						<Text style={[typography.bodySmall, { color: t.accent }]}>
							{formatMod(scores[key])}
						</Text>
					</Pressable>
				))}
			</View>

			{saves.length > 0 && (
				<>
					<SectionHeader title="SAVING THROWS" />
					<Card>
						<Text style={[typography.body, { color: t.text }]}>
							{saves.join(", ")}
						</Text>
					</Card>
				</>
			)}

			{skills.length > 0 && (
				<>
					<SectionHeader title="SKILLS" />
					<Card>
						<Text style={[typography.body, { color: t.text }]}>
							{skills.join(", ")}
						</Text>
					</Card>
				</>
			)}

			{(resistances.length > 0 ||
				immunities.length > 0 ||
				vulnerabilities.length > 0) && (
				<>
					<SectionHeader title="DEFENSES" />
					<Card>
						{vulnerabilities.length > 0 && (
							<View style={styles.statLine}>
								<Text
									style={[typography.bodySmall, { color: t.textSecondary }]}
								>
									Vulnerabilities
								</Text>
								<Text style={[typography.body, { color: t.text }]}>
									{vulnerabilities.join(", ")}
								</Text>
							</View>
						)}
						{resistances.length > 0 && (
							<View style={styles.statLine}>
								<Text
									style={[typography.bodySmall, { color: t.textSecondary }]}
								>
									Resistances
								</Text>
								<Text style={[typography.body, { color: t.text }]}>
									{resistances.join(", ")}
								</Text>
							</View>
						)}
						{immunities.length > 0 && (
							<View style={styles.statLine}>
								<Text
									style={[typography.bodySmall, { color: t.textSecondary }]}
								>
									Immunities
								</Text>
								<Text style={[typography.body, { color: t.text }]}>
									{immunities.join(", ")}
								</Text>
							</View>
						)}
						{condImmunities.length > 0 && (
							<View style={styles.statLine}>
								<Text
									style={[typography.bodySmall, { color: t.textSecondary }]}
								>
									Condition Immunities
								</Text>
								<Text style={[typography.body, { color: t.text }]}>
									{condImmunities.join(", ")}
								</Text>
							</View>
						)}
					</Card>
				</>
			)}

			<SectionHeader title="SENSES & LANGUAGES" />
			<Card>
				<View style={styles.statLine}>
					<Text style={[typography.bodySmall, { color: t.textSecondary }]}>
						Senses
					</Text>
					<Text style={[typography.body, { color: t.text }]}>
						{monster.senses}
					</Text>
				</View>
				<View style={styles.statLine}>
					<Text style={[typography.bodySmall, { color: t.textSecondary }]}>
						Languages
					</Text>
					<Text style={[typography.body, { color: t.text }]}>
						{monster.languages}
					</Text>
				</View>
			</Card>

			{companion.conditions.length > 0 && (
				<>
					<SectionHeader title="CONDITIONS" />
					<View style={styles.conditionRow}>
						{companion.conditions.map((c, i) => (
							<Badge key={i} label={c.conditionContentId} variant="debuff" />
						))}
					</View>
				</>
			)}

			{monster.description && (
				<>
					<SectionHeader title="DESCRIPTION" />
					<Card>
						<Text style={[typography.body, { color: t.text }]}>
							{monster.description}
						</Text>
					</Card>
				</>
			)}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	center: { flex: 1, alignItems: "center", justifyContent: "center" },
	content: { padding: spacing.lg },
	statLine: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "center",
		paddingVertical: spacing.xs,
	},
	abilityRow: {
		flexDirection: "row",
		justifyContent: "space-between",
		marginBottom: spacing.lg,
		gap: spacing.xs,
	},
	abilityBox: {
		flex: 1,
		alignItems: "center",
		paddingVertical: spacing.sm,
		borderRadius: radii.md,
		borderWidth: StyleSheet.hairlineWidth,
	},
	conditionRow: {
		flexDirection: "row",
		flexWrap: "wrap",
		marginBottom: spacing.md,
	},
});
