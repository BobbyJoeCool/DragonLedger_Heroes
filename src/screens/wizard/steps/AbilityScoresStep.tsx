import React, { useCallback, useState } from "react";
import { View, Text, ScrollView, Pressable, StyleSheet } from "react-native";
import { useTheme } from "../../../theme/ThemeContext";
import { typography, spacing, radii } from "../../../theme/tokens";
import { Card } from "../../../components/shared/Card";
import { SectionHeader } from "../../../components/shared/SectionHeader";
import { ABILITY_KEYS, type AbilityKey } from "../../../types/character";
import { abilityModifier } from "../../../engine/abilities";
import { rollDice } from "../../../engine/dice";
import { STANDARD_ARRAY, type WizardState } from "../WizardState";

interface Props {
	state: WizardState;
	update: (patch: Partial<WizardState>) => void;
}

const METHODS = ["standard", "pointBuy", "roll"] as const;
const METHOD_LABELS: Record<string, string> = {
	standard: "Standard Array",
	pointBuy: "Point Buy",
	roll: "Roll 4d6 drop lowest",
};

const POINT_BUY_COSTS: Record<number, number> = {
	8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9,
};
const POINT_BUY_TOTAL = 27;

export function AbilityScoresStep({ state, update }: Props) {
	const t = useTheme();
	const [unassigned, setUnassigned] = useState<number[]>([...STANDARD_ARRAY]);

	const setMethod = useCallback(
		(method: typeof METHODS[number]) => {
			if (method === "standard") {
				setUnassigned([...STANDARD_ARRAY]);
				update({
					abilityMethod: method,
					baseAbilityScores: { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 },
				});
			} else if (method === "pointBuy") {
				update({
					abilityMethod: method,
					baseAbilityScores: { STR: 8, DEX: 8, CON: 8, INT: 8, WIS: 8, CHA: 8 },
				});
			} else {
				update({ abilityMethod: method });
			}
		},
		[update],
	);

	const handleAssign = useCallback(
		(ability: AbilityKey) => {
			if (state.abilityMethod !== "standard" || unassigned.length === 0) return;
			const value = unassigned[0];
			const rest = unassigned.slice(1);
			setUnassigned(rest);
			update({
				baseAbilityScores: {
					...state.baseAbilityScores,
					[ability]: value,
				},
			});
		},
		[state, unassigned, update],
	);

	const handlePointBuyChange = useCallback(
		(ability: AbilityKey, delta: number) => {
			const current = state.baseAbilityScores[ability];
			const next = current + delta;
			if (next < 8 || next > 15) return;

			const scores = { ...state.baseAbilityScores, [ability]: next };
			const spent = ABILITY_KEYS.reduce((sum, k) => sum + (POINT_BUY_COSTS[scores[k]] ?? 0), 0);
			if (spent > POINT_BUY_TOTAL) return;

			update({ baseAbilityScores: scores });
		},
		[state, update],
	);

	const handleRoll = useCallback(
		(ability: AbilityKey) => {
			const dice = [rollDice(1, 6), rollDice(1, 6), rollDice(1, 6), rollDice(1, 6)];
			const sorted = dice.flat().sort((a, b) => b - a);
			const value = sorted[0] + sorted[1] + sorted[2];
			update({
				baseAbilityScores: {
					...state.baseAbilityScores,
					[ability]: value,
				},
			});
		},
		[state, update],
	);

	const pointsSpent = state.abilityMethod === "pointBuy"
		? ABILITY_KEYS.reduce((sum, k) => sum + (POINT_BUY_COSTS[state.baseAbilityScores[k]] ?? 0), 0)
		: 0;

	return (
		<ScrollView contentContainerStyle={styles.content}>
			<View style={styles.methodRow}>
				{METHODS.map((m) => (
					<Pressable
						key={m}
						style={[
							styles.methodBtn,
							{ borderColor: state.abilityMethod === m ? t.accent : t.border },
						]}
						onPress={() => setMethod(m)}
					>
						<Text style={[typography.caption, { color: state.abilityMethod === m ? t.accent : t.textMuted }]}>
							{METHOD_LABELS[m]}
						</Text>
					</Pressable>
				))}
			</View>

			{state.abilityMethod === "standard" && unassigned.length > 0 && (
				<Text style={[typography.bodySmall, { color: t.textSecondary, textAlign: "center", marginBottom: spacing.md }]}>
					Tap an ability to assign: {unassigned.join(", ")}
				</Text>
			)}

			{state.abilityMethod === "pointBuy" && (
				<Text style={[typography.bodySmall, { color: t.textSecondary, textAlign: "center", marginBottom: spacing.md }]}>
					Points: {pointsSpent} / {POINT_BUY_TOTAL}
				</Text>
			)}

			<View style={styles.grid}>
				{ABILITY_KEYS.map((ability) => {
					const score = state.baseAbilityScores[ability];
					const mod = abilityModifier(score);
					return (
						<Card key={ability} style={styles.abilityCard}>
							<Pressable
								onPress={() => {
									if (state.abilityMethod === "standard") handleAssign(ability);
									else if (state.abilityMethod === "roll") handleRoll(ability);
								}}
							>
								<Text style={[typography.caption, { color: t.textMuted, textAlign: "center" }]}>
									{ability}
								</Text>
								<Text style={[typography.stat, { color: t.text, textAlign: "center" }]}>
									{score}
								</Text>
								<Text style={[typography.bodySmall, { color: t.accent, textAlign: "center" }]}>
									{mod >= 0 ? `+${mod}` : String(mod)}
								</Text>
							</Pressable>
							{state.abilityMethod === "pointBuy" && (
								<View style={styles.pbRow}>
									<Pressable
										style={[styles.pbBtn, { borderColor: t.border }]}
										onPress={() => handlePointBuyChange(ability, -1)}
									>
										<Text style={[typography.body, { color: t.danger }]}>-</Text>
									</Pressable>
									<Pressable
										style={[styles.pbBtn, { borderColor: t.border }]}
										onPress={() => handlePointBuyChange(ability, 1)}
									>
										<Text style={[typography.body, { color: t.success }]}>+</Text>
									</Pressable>
								</View>
							)}
						</Card>
					);
				})}
			</View>

			{state.abilityMethod === "roll" && (
				<Text style={[typography.caption, { color: t.textMuted, textAlign: "center", marginTop: spacing.md }]}>
					Tap each ability to roll 4d6 drop lowest
				</Text>
			)}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: spacing.lg },
	methodRow: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.lg },
	methodBtn: {
		flex: 1,
		alignItems: "center",
		paddingVertical: spacing.sm,
		borderRadius: radii.md,
		borderWidth: 1,
	},
	grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
	abilityCard: { width: "48%", marginBottom: spacing.md, paddingVertical: spacing.sm },
	pbRow: { flexDirection: "row", justifyContent: "center", gap: spacing.md, marginTop: spacing.sm },
	pbBtn: {
		width: 32,
		height: 32,
		alignItems: "center",
		justifyContent: "center",
		borderRadius: radii.sm,
		borderWidth: 1,
	},
});
