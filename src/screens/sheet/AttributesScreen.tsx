import React, { useCallback } from "react";
import { View, Text, ScrollView, Pressable, StyleSheet } from "react-native";
import { useCharacterStore } from "../../store/characterStore";
import { useSessionStore } from "../../store/sessionStore";
import { useTheme } from "../../theme/ThemeContext";
import { typography, spacing, radii } from "../../theme/tokens";
import { Card } from "../../components/shared/Card";
import {
	SKILLS,
	abilityModifier,
	proficiencyBonus,
	skillBonus,
	savingThrowBonus,
	rollSkillCheck,
	rollSavingThrow,
	rollAbilityCheck,
} from "../../engine/abilities";
import type { AbilityKey } from "../../types/mechanicalEffects";
import { ABILITY_KEYS } from "../../types/character";

const SKILL_BY_ABILITY: Record<string, string[]> = {};
for (const [skill, ability] of Object.entries(SKILLS)) {
	(SKILL_BY_ABILITY[ability] ??= []).push(skill);
}

function formatMod(n: number): string {
	return n >= 0 ? `+${n}` : String(n);
}

function formatSkillName(s: string): string {
	return s.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
}

export function AttributesScreen() {
	const t = useTheme();
	const scores = useCharacterStore((s) => s.effectiveScores);
	const state = useCharacterStore((s) => s.activeState);
	const resolved = useCharacterStore((s) => s.resolvedEffects);
	const level = useCharacterStore((s) => s.characterLevel);
	const addRoll = useSessionStore((s) => s.addRoll);
	const charId = useCharacterStore((s) => s.activeCharacterId);

	if (!scores || !state || !resolved || !charId) return null;

	const prof = proficiencyBonus(level);
	const exhaust = state.exhaustionLevel;

	const handleSkillRoll = useCallback(
		(skill: string) => {
			const result = rollSkillCheck(
				skill,
				scores,
				level,
				resolved,
				state,
				exhaust,
			);
			addRoll({
				characterId: charId,
				rollType: "abilityCheck",
				label: `${formatSkillName(skill)} Check`,
				components: [
					{
						label: "d20",
						formula: "1d20",
						rolls: [result.d20.chosen],
						subtotal: result.d20.chosen,
					},
				],
				grandTotal: result.total,
				advantageState: result.d20.advantageState,
				rawD20Rolls: result.d20.rawRolls,
				modifiers: [{ label: "Bonus", amount: result.bonus }],
				context: null,
			});
		},
		[scores, level, resolved, state, exhaust, addRoll, charId],
	);

	const handleSaveRoll = useCallback(
		(ability: AbilityKey) => {
			const result = rollSavingThrow(
				ability,
				scores,
				level,
				resolved,
				exhaust,
			);
			addRoll({
				characterId: charId,
				rollType: "savingThrow",
				label: `${ability} Save`,
				components: [
					{
						label: "d20",
						formula: "1d20",
						rolls: [result.d20.chosen],
						subtotal: result.d20.chosen,
					},
				],
				grandTotal: result.total,
				advantageState: result.d20.advantageState,
				rawD20Rolls: result.d20.rawRolls,
				modifiers: [{ label: "Bonus", amount: result.bonus }],
				context: null,
			});
		},
		[scores, level, resolved, exhaust, addRoll, charId],
	);

	return (
		<ScrollView
			style={{ backgroundColor: t.bg }}
			contentContainerStyle={styles.content}
		>
			<Text style={[typography.caption, styles.profLabel, { color: t.textMuted }]}>
				PROFICIENCY BONUS: +{prof}
			</Text>
			<View style={styles.grid}>
				{ABILITY_KEYS.map((ability) => {
					const score = scores[ability];
					const mod = abilityModifier(score);
					const save = savingThrowBonus(ability, scores, level, resolved);
					const skills = SKILL_BY_ABILITY[ability] ?? [];
					const saveProf = resolved.proficiencies.some(
						(p) => p.category === "savingThrow" && p.key === ability,
					);

					return (
						<Card key={ability} style={styles.abilityCard}>
							<View style={styles.abilityHeader}>
								<Text style={[typography.caption, { color: t.textMuted }]}>
									{ability}
								</Text>
								<Text style={[typography.stat, { color: t.text }]}>
									{score}
								</Text>
								<Text style={[typography.h3, { color: t.accent }]}>
									{formatMod(mod)}
								</Text>
							</View>

							<Pressable
								style={styles.saveRow}
								onPress={() => handleSaveRoll(ability)}
							>
								<Text style={[typography.bodySmall, { color: t.textSecondary }]}>
									{saveProf ? "●" : "○"} Save
								</Text>
								<Text style={[typography.mono, { color: t.text }]}>
									{formatMod(save)}
								</Text>
							</Pressable>

							{skills.map((skill) => {
								const bonus = skillBonus(
									skill,
									scores,
									level,
									resolved,
									state,
								);
								const isProf = resolved.proficiencies.some(
									(p) => p.category === "skill" && p.key === skill,
								);
								return (
									<Pressable
										key={skill}
										style={styles.skillRow}
										onPress={() => handleSkillRoll(skill)}
									>
										<Text
											style={[
												typography.bodySmall,
												{ color: t.textSecondary },
											]}
										>
											{isProf ? "●" : "○"}{" "}
											{formatSkillName(skill)}
										</Text>
										<Text style={[typography.mono, { color: t.text }]}>
											{formatMod(bonus)}
										</Text>
									</Pressable>
								);
							})}
						</Card>
					);
				})}
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: spacing.lg },
	profLabel: { textAlign: "center", marginBottom: spacing.md },
	grid: {
		flexDirection: "row",
		flexWrap: "wrap",
		justifyContent: "space-between",
	},
	abilityCard: { width: "48%", marginBottom: spacing.md },
	abilityHeader: { alignItems: "center", marginBottom: spacing.sm },
	saveRow: {
		flexDirection: "row",
		justifyContent: "space-between",
		paddingVertical: spacing.xs,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: "#0001",
	},
	skillRow: {
		flexDirection: "row",
		justifyContent: "space-between",
		paddingVertical: spacing.xs,
	},
});
