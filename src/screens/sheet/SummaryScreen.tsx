import React, { useCallback, useState } from "react";
import { View, Text, ScrollView, Pressable, StyleSheet, Alert } from "react-native";
import { useCharacterStore } from "../../store/characterStore";
import { useSessionStore } from "../../store/sessionStore";
import { useTheme } from "../../theme/ThemeContext";
import { typography, spacing, radii } from "../../theme/tokens";
import { Card } from "../../components/shared/Card";
import { StatBox } from "../../components/shared/StatBox";
import { HpBar } from "../../components/shared/HpBar";
import { Badge } from "../../components/shared/Badge";
import { SectionHeader } from "../../components/shared/SectionHeader";
import { QuickAccess } from "../../components/shared/QuickAccess";
import { computeAC } from "../../engine/combat";
import {
	abilityModifier,
	proficiencyBonus,
	initiativeBonus,
	passiveScore,
	skillBonus,
} from "../../engine/abilities";
import {
	hpStatus,
	applyDamage,
	applyHealing,
	applyTempHp,
} from "../../engine/hp";
import {
	recoverExhaustion,
	clearConditionsOnRest,
} from "../../engine/conditions";
import { recoverResources } from "../../engine/resources";
import { recoverSpellSlots } from "../../engine/spells";
import { RestType } from "../../types/character";

export function SummaryScreen() {
	const t = useTheme();
	const char = useCharacterStore((s) => s.activeCharacter);
	const state = useCharacterStore((s) => s.activeState);
	const classes = useCharacterStore((s) => s.activeClasses);
	const resolved = useCharacterStore((s) => s.resolvedEffects);
	const scores = useCharacterStore((s) => s.effectiveScores);
	const maxHpVal = useCharacterStore((s) => s.computedMaxHp);
	const level = useCharacterStore((s) => s.characterLevel);
	const updateHp = useCharacterStore((s) => s.updateHp);
	const saveState = useCharacterStore((s) => s.saveState);
	const updateExhaustion = useCharacterStore((s) => s.updateExhaustion);

	const [classesExpanded, setClassesExpanded] = useState(false);

	const handleHpTap = useCallback(() => {
		if (!state) return;
		Alert.prompt(
			"Modify HP",
			"Enter damage (negative) or healing (positive):",
			[
				{ text: "Cancel", style: "cancel" },
				{
					text: "Apply",
					onPress: (val: string | undefined) => {
						const amount = parseInt(val ?? "0", 10);
						if (isNaN(amount) || amount === 0) return;
						if (amount < 0) {
							const result = applyDamage(state, -amount, maxHpVal);
							updateHp(result.currentHp, result.tempHp);
						} else {
							const result = applyHealing(state.currentHp, amount, maxHpVal);
							updateHp(result.currentHp);
						}
					},
				},
			],
			"plain-text",
		);
	}, [state, maxHpVal, updateHp]);

	const handleRest = useCallback(
		(restType: RestType) => {
			if (!state || !resolved) return;
			let hp = state.currentHp;
			let exhaust = state.exhaustionLevel;
			if (restType === "long" || restType === "full") {
				hp = maxHpVal;
			}
			exhaust = recoverExhaustion(exhaust, restType);
			const conditions = clearConditionsOnRest(state.conditions, restType);
			const classResources = recoverResources(
				state.classResources,
				resolved.resources,
				restType,
			);
			const spellSlots = recoverSpellSlots(state.spellSlots, restType);

			saveState({
				...state,
				currentHp: hp,
				exhaustionLevel: exhaust,
				conditions,
				classResources,
				spellSlots,
				deathSaveSuccesses: restType !== "short" ? 0 : state.deathSaveSuccesses,
				deathSaveFailures: restType !== "short" ? 0 : state.deathSaveFailures,
			});
		},
		[state, resolved, maxHpVal, saveState],
	);

	if (!char || !state || !resolved || !scores) {
		return (
			<View style={[styles.center, { backgroundColor: t.background }]}>
				<Text style={[typography.body, { color: t.muted }]}>
					Loading...
				</Text>
			</View>
		);
	}

	const ac = computeAC(scores, resolved, false);
	const init = initiativeBonus(scores, resolved);
	const percBonus = skillBonus("perception", scores, level, resolved, state);
	const passivePerc = passiveScore(percBonus);
	const walkSpeed = resolved.speeds.walk;
	const status = hpStatus(state.currentHp, maxHpVal, state.exhaustionLevel);
	const hasOverflow = classes.length > 2;

	return (
		<ScrollView
			style={{ backgroundColor: t.background }}
			contentContainerStyle={styles.content}
		>
			<Card>
				<Text style={[typography.h2, { color: t.ink }]}>{char.name}</Text>
				<Text style={[typography.bodySmall, { color: t.muted }]}>
					Level {level}{" "}
					{(classesExpanded ? classes : classes.slice(0, 2))
						.map((c) => `${c.classId} ${c.level}`)
						.join(" / ")}
				</Text>
				{hasOverflow && !classesExpanded && (
					<Pressable onPress={() => setClassesExpanded(true)}>
						<Text style={[typography.bodySmall, { color: t.accent }]}>
							+{classes.length - 2} more
						</Text>
					</Pressable>
				)}
				{hasOverflow && classesExpanded && (
					<Pressable onPress={() => setClassesExpanded(false)}>
						<Text style={[typography.bodySmall, { color: t.accent }]}>
							collapse
						</Text>
					</Pressable>
				)}
			</Card>

			<View style={styles.statRow}>
				<StatBox label="AC" value={ac} />
				<StatBox label="INIT" value={init >= 0 ? `+${init}` : String(init)} />
				<StatBox label="SPEED" value={`${walkSpeed}`} />
				<StatBox label="PP" value={passivePerc} />
			</View>

			<HpBar
				current={state.currentHp}
				max={maxHpVal}
				temp={state.tempHp}
				onPress={handleHpTap}
			/>

			{state.conditions.length > 0 && (
				<View style={styles.conditionRow}>
					{state.conditions.map((c, i) => (
						<Badge key={i} label={c.conditionContentId} variant="debuff" />
					))}
				</View>
			)}

			{state.exhaustionLevel > 0 && (
				<Badge
					label={`Exhaustion ${state.exhaustionLevel}`}
					variant="debuff"
				/>
			)}

			<QuickAccess />

			<SectionHeader title="REST" />
			<View style={styles.restRow}>
				{(["short", "long", "full"] as RestType[]).map((rt) => (
					<Pressable
						key={rt}
						style={[styles.restBtn, { borderColor: t.border }]}
						onPress={() => handleRest(rt)}
					>
						<Text style={[typography.bodySmall, { color: t.accent }]}>
							{rt.charAt(0).toUpperCase() + rt.slice(1)} Rest
						</Text>
					</Pressable>
				))}
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	center: { flex: 1, alignItems: "center", justifyContent: "center" },
	content: { padding: spacing.lg },
	statRow: {
		flexDirection: "row",
		justifyContent: "space-between",
		marginBottom: spacing.lg,
		gap: spacing.sm,
	},
	conditionRow: {
		flexDirection: "row",
		flexWrap: "wrap",
		marginBottom: spacing.md,
	},
	restRow: {
		flexDirection: "row",
		gap: spacing.sm,
	},
	restBtn: {
		flex: 1,
		alignItems: "center",
		paddingVertical: spacing.md,
		borderRadius: radii.md,
		borderWidth: StyleSheet.hairlineWidth,
	},
});
