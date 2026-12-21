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
import type { RootStackParamList } from "../../../navigation/types";
import { speedText } from "../../../engine/compendium";

type Props = NativeStackScreenProps<RootStackParamList, "CompanionDetail">;

const ABILITY_ORDER: AbilityKey[] = ["STR", "DEX", "CON", "INT", "WIS", "CHA"];

/**
 * Reads a monster's ability scores JSON.
 *
 * @param raw - The scores JSON.
 * @returns The scores; all 10s when the JSON doesn't parse.
 */
function parseAbilityScores(raw: string): Record<AbilityKey, number> {
	try {
		return JSON.parse(raw);
	} catch {
		return { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 };
	}
}

/**
 * Reads a JSON list of strings.
 *
 * @param raw - The JSON, or null.
 * @returns The list; empty when missing or unparseable.
 */
function parseJsonArray(raw: string | null): string[] {
	if (!raw) return [];
	try {
		return JSON.parse(raw);
	} catch {
		return [];
	}
}

/**
 * An ability score's modifier as signed text ("+2", "-1").
 *
 * @param score - The score.
 * @returns The modifier text.
 */
function formatMod(score: number): string {
	const mod = abilityModifier(score);
	return mod >= 0 ? `+${mod}` : String(mod);
}

/**
 * A challenge rating as text, with fractions for 1/8, 1/4 and 1/2.
 *
 * @param cr - The rating.
 * @returns The text.
 */
function crDisplay(cr: number): string {
	if (cr === 0.125) return "1/8";
	if (cr === 0.25) return "1/4";
	if (cr === 0.5) return "1/2";
	return String(cr);
}

/**
 * A companion's stat block and HP, from its monster entry.
 *
 * Side effect: reads the monster from contentMonsters.
 *
 * @param props - Screen props; route.params names the companion.
 * @returns The screen.
 */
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
			<View style={[styles.center, { backgroundColor: t.background }]}>
				<Text style={[typography.body, { color: t.muted }]}>
					Companion not found.
				</Text>
			</View>
		);
	}

	if (!monster) {
		return (
			<View style={[styles.center, { backgroundColor: t.background }]}>
				<Text style={[typography.body, { color: t.muted }]}>
					Loading stat block...
				</Text>
			</View>
		);
	}

	const scores = parseAbilityScores(monster.abilityScores);
	const maxHp = companion.maxHpOverride ?? (parseInt(monster.hitDice, 10) || 1);
	const saves = parseJsonArray(monster.savingThrows);
	const skills = parseJsonArray(monster.skillProficiencies);
	const resistances = parseJsonArray(monster.resistances);
	const immunities = parseJsonArray(monster.immunities);
	const vulnerabilities = parseJsonArray(monster.vulnerabilities);
	const condImmunities = parseJsonArray(monster.conditionImmunities);

	const speedLine = speedText(monster.speeds);

	return (
		<ScrollView
			style={{ backgroundColor: t.background }}
			contentContainerStyle={styles.content}
		>
			<Card>
				<Text style={[typography.h2, { color: t.ink }]}>
					{companion.customName ?? monster.name}
				</Text>
				<Text style={[typography.bodySmall, { color: t.muted }]}>
					{monster.size} {monster.type}, CR {crDisplay(monster.cr)}
				</Text>
				{companion.customName && (
					<Text style={[typography.bodySmall, { color: t.muted }]}>
						({monster.name})
					</Text>
				)}
			</Card>

			<Card>
				<View style={styles.statLine}>
					<Text style={[typography.bodySmall, { color: t.muted }]}>
						AC
					</Text>
					<Text style={[typography.body, { color: t.ink }]}>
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
					<Text style={[typography.bodySmall, { color: t.muted }]}>
						Hit Dice
					</Text>
					<Text style={[typography.body, { color: t.ink }]}>
						{monster.hitDice}
					</Text>
				</View>

				<View style={styles.statLine}>
					<Text style={[typography.bodySmall, { color: t.muted }]}>
						Speed
					</Text>
					<Text style={[typography.body, { color: t.ink }]}>{speedLine}</Text>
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
						<Text style={[typography.bodySmall, { color: t.muted }]}>
							{key}
						</Text>
						<Text style={[typography.h3, { color: t.ink }]}>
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
						<Text style={[typography.body, { color: t.ink }]}>
							{saves.join(", ")}
						</Text>
					</Card>
				</>
			)}

			{skills.length > 0 && (
				<>
					<SectionHeader title="SKILLS" />
					<Card>
						<Text style={[typography.body, { color: t.ink }]}>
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
									style={[typography.bodySmall, { color: t.muted }]}
								>
									Vulnerabilities
								</Text>
								<Text style={[typography.body, { color: t.ink }]}>
									{vulnerabilities.join(", ")}
								</Text>
							</View>
						)}
						{resistances.length > 0 && (
							<View style={styles.statLine}>
								<Text
									style={[typography.bodySmall, { color: t.muted }]}
								>
									Resistances
								</Text>
								<Text style={[typography.body, { color: t.ink }]}>
									{resistances.join(", ")}
								</Text>
							</View>
						)}
						{immunities.length > 0 && (
							<View style={styles.statLine}>
								<Text
									style={[typography.bodySmall, { color: t.muted }]}
								>
									Immunities
								</Text>
								<Text style={[typography.body, { color: t.ink }]}>
									{immunities.join(", ")}
								</Text>
							</View>
						)}
						{condImmunities.length > 0 && (
							<View style={styles.statLine}>
								<Text
									style={[typography.bodySmall, { color: t.muted }]}
								>
									Condition Immunities
								</Text>
								<Text style={[typography.body, { color: t.ink }]}>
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
					<Text style={[typography.bodySmall, { color: t.muted }]}>
						Senses
					</Text>
					<Text style={[typography.body, { color: t.ink }]}>
						{monster.senses}
					</Text>
				</View>
				<View style={styles.statLine}>
					<Text style={[typography.bodySmall, { color: t.muted }]}>
						Languages
					</Text>
					<Text style={[typography.body, { color: t.ink }]}>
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
						<Text style={[typography.body, { color: t.ink }]}>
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
