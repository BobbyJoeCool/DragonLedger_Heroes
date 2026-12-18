import React, { useCallback } from "react";
import { View, Text, ScrollView, Pressable, StyleSheet } from "react-native";
import { useCharacterStore } from "../../store/characterStore";
import { useSessionStore } from "../../store/sessionStore";
import { useTheme } from "../../theme/ThemeContext";
import { typography, spacing, radii } from "../../theme/tokens";
import { Card } from "../../components/shared/Card";
import { StatBox } from "../../components/shared/StatBox";
import { SectionHeader } from "../../components/shared/SectionHeader";
import { Badge } from "../../components/shared/Badge";
import { computeAC, rollAttack, deathSavingThrow, applyDeathSave, useAction, useBonusAction, useReaction, useActionSurge } from "../../engine/combat";
import { abilityModifier, proficiencyBonus, rollInitiative } from "../../engine/abilities";
import type { ActionEconomyState } from "../../engine/combat";

export function CombatScreen() {
	const t = useTheme();
	const state = useCharacterStore((s) => s.activeState);
	const scores = useCharacterStore((s) => s.effectiveScores);
	const resolved = useCharacterStore((s) => s.resolvedEffects);
	const level = useCharacterStore((s) => s.characterLevel);
	const charId = useCharacterStore((s) => s.activeCharacterId);
	const updateDeathSaves = useCharacterStore((s) => s.updateDeathSaves);
	const toggleCombat = useCharacterStore((s) => s.toggleCombat);

	const economy = useSessionStore((s) => s.actionEconomy);
	const setEconomy = useSessionStore((s) => s.setActionEconomy);
	const startTurn = useSessionStore((s) => s.startTurn);
	const endTurn = useSessionStore((s) => s.endTurn);
	const addRoll = useSessionStore((s) => s.addRoll);

	if (!state || !scores || !resolved || !charId) return null;

	const ac = computeAC(scores, resolved, false);
	const exhaust = state.exhaustionLevel;

	const handleInitiative = useCallback(() => {
		const result = rollInitiative(scores, resolved, exhaust);
		addRoll({
			characterId: charId,
			rollType: "abilityCheck",
			label: "Initiative",
			components: [{ label: "d20", formula: "1d20", rolls: [result.d20.chosen], subtotal: result.d20.chosen }],
			grandTotal: result.total,
			advantageState: result.d20.advantageState,
			rawD20Rolls: result.d20.rawRolls,
			modifiers: [{ label: "Bonus", amount: result.bonus }],
			context: null,
		});
	}, [scores, resolved, exhaust, addRoll, charId]);

	const handleDeathSave = useCallback(() => {
		const result = deathSavingThrow(exhaust);
		const saves = applyDeathSave(state, result.isSuccess, result.isCritSuccess, result.isCritFail);
		updateDeathSaves(saves.successes, saves.failures);
		addRoll({
			characterId: charId,
			rollType: "deathSave",
			label: "Death Save",
			components: [{ label: "d20", formula: "1d20", rolls: [result.d20.chosen], subtotal: result.d20.chosen }],
			grandTotal: result.total,
			advantageState: null,
			rawD20Rolls: result.d20.rawRolls,
			modifiers: null,
			context: { isSuccess: result.isSuccess, isCrit: result.isCritSuccess, isCritFail: result.isCritFail },
		});
	}, [exhaust, state, updateDeathSaves, addRoll, charId]);

	const isDown = state.currentHp <= 0 && state.exhaustionLevel < 6;

	return (
		<ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={styles.content}>
			<View style={styles.topRow}>
				<StatBox label="AC" value={ac} />
				<Pressable onPress={handleInitiative}>
					<StatBox label="INITIATIVE" value="Roll" />
				</Pressable>
				<Pressable onPress={toggleCombat}>
					<StatBox label="COMBAT" value={state.inCombat ? "ON" : "OFF"} />
				</Pressable>
			</View>

			{isDown && (
				<Card>
					<SectionHeader title="DEATH SAVES" />
					<View style={styles.deathRow}>
						<Text style={[typography.body, { color: t.success }]}>
							Successes: {"●".repeat(state.deathSaveSuccesses)}{"○".repeat(3 - state.deathSaveSuccesses)}
						</Text>
						<Text style={[typography.body, { color: t.danger }]}>
							Failures: {"●".repeat(state.deathSaveFailures)}{"○".repeat(3 - state.deathSaveFailures)}
						</Text>
					</View>
					<Pressable style={[styles.rollBtn, { backgroundColor: t.accent }]} onPress={handleDeathSave}>
						<Text style={[typography.body, { color: t.accentText, fontWeight: "600" }]}>
							Roll Death Save
						</Text>
					</Pressable>
				</Card>
			)}

			{economy && (
				<Card>
					<SectionHeader title="ACTION ECONOMY" />
					<View style={styles.economyRow}>
						{(["Action", "Bonus", "Reaction"] as const).map((label) => {
							const key = label === "Action" ? "actionUsed" : label === "Bonus" ? "bonusActionUsed" : "reactionUsed";
							const used = economy[key];
							return (
								<Pressable
									key={label}
									style={[styles.econBtn, { borderColor: used ? t.textMuted : t.accent }]}
									onPress={() => {
										if (label === "Action") setEconomy(useAction(economy));
										else if (label === "Bonus") setEconomy(useBonusAction(economy));
										else setEconomy(useReaction(economy));
									}}
								>
									<Text style={[typography.bodySmall, { color: used ? t.textMuted : t.accent, textDecorationLine: used ? "line-through" : "none" }]}>
										{label}
									</Text>
								</Pressable>
							);
						})}
					</View>
					{economy.actionSurgeAvailable && (
						<Pressable
							style={[styles.rollBtn, { backgroundColor: t.warning }]}
							onPress={() => setEconomy(useActionSurge(economy))}
						>
							<Text style={[typography.bodySmall, { color: "#000", fontWeight: "600" }]}>Action Surge</Text>
						</Pressable>
					)}
				</Card>
			)}

			{!economy && state.inCombat && (
				<Pressable style={[styles.rollBtn, { backgroundColor: t.accent }]} onPress={() => startTurn(false)}>
					<Text style={[typography.body, { color: t.accentText, fontWeight: "600" }]}>Start Turn</Text>
				</Pressable>
			)}
			{economy && (
				<Pressable style={[styles.rollBtn, { borderColor: t.border, borderWidth: 1, marginTop: spacing.sm }]} onPress={endTurn}>
					<Text style={[typography.body, { color: t.textSecondary }]}>End Turn</Text>
				</Pressable>
			)}

			{state.conditions.length > 0 && (
				<>
					<SectionHeader title="CONDITIONS" />
					<View style={styles.condRow}>
						{state.conditions.map((c, i) => (
							<Badge key={i} label={c.conditionContentId} variant="debuff" />
						))}
					</View>
				</>
			)}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: spacing.lg },
	topRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: spacing.lg, gap: spacing.sm },
	deathRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: spacing.md },
	rollBtn: { alignItems: "center", paddingVertical: spacing.md, borderRadius: radii.md },
	economyRow: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.md },
	econBtn: { flex: 1, alignItems: "center", paddingVertical: spacing.sm, borderRadius: radii.md, borderWidth: 1 },
	condRow: { flexDirection: "row", flexWrap: "wrap" },
});
