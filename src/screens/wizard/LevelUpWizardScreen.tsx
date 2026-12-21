import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, Text, ScrollView, Pressable, TextInput, FlatList, StyleSheet, Alert } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { typography, spacing, radii } from "../../theme/tokens";
import { Card } from "../../components/shared/Card";
import { SectionHeader } from "../../components/shared/SectionHeader";
import { Badge } from "../../components/shared/Badge";
import { useCharacterStore } from "../../store/characterStore";
import { getAll, getById } from "../../db/contentDb";
import { shownOrOwned } from "../../data/shownContent";
import { rollDie } from "../../engine/dice";
import { abilityModifier } from "../../engine/abilities";
import { ABILITY_KEYS, type AbilityKey } from "../../types/character";
import type { ContentClass, ContentSpell } from "../../types/content";
import type { RootStackProps } from "../../navigation/types";

const STEPS = ["Class", "HP", "Features", "ASI / Feat", "Spells", "Confirm"] as const;

interface LevelUpState {
	classId: string | null;
	hpMethod: "roll" | "average";
	rolledHp: number | null;
	asiChoices: Partial<Record<AbilityKey, number>>;
	newSpells: string[];
	removedSpells: string[];
}

/**
 * A level-up with nothing chosen yet (average HP).
 *
 * @returns The starting state.
 */
function initialState(): LevelUpState {
	return {
		classId: null,
		hpMethod: "average",
		rolledHp: null,
		asiChoices: {},
		newSpells: [],
		removedSpells: [],
	};
}

/**
 * The Level up wizard: choose the class to level (an existing one, or a new
 * class from a source that's switched on), then HP and any choices, then confirm.
 *
 * Side effects: loads the character and the classes; confirming saves the class level and the HP roll.
 *
 * @param props.navigation - Stack navigation (goes back when done).
 * @param props.route - Route params; `characterId` is the character leveling up.
 * @returns The screen.
 */
export function LevelUpWizardScreen({ navigation, route }: RootStackProps<"LevelUpWizard">) {
	const t = useTheme();
	const { characterId } = route.params;
	const loadCharacter = useCharacterStore((s) => s.loadCharacter);
	const classes = useCharacterStore((s) => s.activeClasses);
	const scores = useCharacterStore((s) => s.effectiveScores);
	const level = useCharacterStore((s) => s.characterLevel);
	const upsertClass = useCharacterStore((s) => s.upsertClass);
	const addHpRoll = useCharacterStore((s) => s.addHpRoll);

	const [step, setStep] = useState(0);
	const [state, setState] = useState<LevelUpState>(initialState);
	const [contentClasses, setContentClasses] = useState<ContentClass[]>([]);
	const [hitDie, setHitDie] = useState(8);

	useEffect(() => {
		loadCharacter(characterId);
		getAll<ContentClass>("contentClasses").then(setContentClasses);
	}, [characterId]);

	useEffect(() => {
		if (state.classId) {
			getById<ContentClass>("contentClasses", state.classId).then((c) => {
				if (c) setHitDie(c.hitDie);
			});
		}
	}, [state.classId]);

	const update = useCallback((patch: Partial<LevelUpState>) => {
		setState((prev) => ({ ...prev, ...patch }));
	}, []);

	const newLevel = level + 1;
	const conMod = scores ? abilityModifier(scores.CON) : 0;
	const averageHp = Math.floor(hitDie / 2) + 1 + conMod;
	const asiLevel = [4, 8, 12, 16, 19].includes(newLevel);

	const canAdvance = useMemo(() => {
		switch (step) {
			case 0: return !!state.classId;
			case 1: return state.hpMethod === "average" || state.rolledHp !== null;
			default: return true;
		}
	}, [step, state]);

	const handleRollHp = useCallback(() => {
		const roll = rollDie(hitDie);
		const hp = Math.max(1, roll + conMod);
		update({ rolledHp: hp, hpMethod: "roll" });
	}, [hitDie, conMod, update]);

	const handleAsiChange = useCallback(
		(ability: AbilityKey, delta: number) => {
			const current = state.asiChoices[ability] ?? 0;
			const totalPoints = Object.values(state.asiChoices).reduce((s, v) => s + (v ?? 0), 0);
			if (delta > 0 && totalPoints >= 2) return;
			if (current + delta < 0) return;
			update({ asiChoices: { ...state.asiChoices, [ability]: current + delta } });
		},
		[state.asiChoices, update],
	);

	const handleConfirm = useCallback(async () => {
		if (!state.classId) return;

		const existing = classes.find((c) => c.classId === state.classId);
		const newClassLevel = (existing?.level ?? 0) + 1;
		const order = existing?.order ?? classes.length;
		await upsertClass(state.classId, newClassLevel, order);

		const hpValue = state.hpMethod === "average" ? averageHp : (state.rolledHp ?? averageHp);
		await addHpRoll({
			characterId,
			classId: state.classId,
			characterLevel: newLevel,
			method: state.hpMethod === "average" ? "average" : "rolled",
			rollValue: hpValue,
			conModifierSnapshot: conMod,
		});

		navigation.goBack();
	}, [state, classes, upsertClass, addHpRoll, characterId, newLevel, averageHp, conMod, navigation]);

	/**
	 * The current step's body.
	 *
	 * @returns The step.
	 */
	const renderStep = () => {
		switch (step) {
			case 0:
				return (
					<FlatList
						data={shownOrOwned(contentClasses, classes.map((c) => c.classId))}
						keyExtractor={(c) => c.id}
						contentContainerStyle={styles.pad}
						renderItem={({ item }) => {
							const selected = state.classId === item.id;
							const existing = classes.find((c) => c.classId === item.id);
							return (
								<Pressable onPress={() => update({ classId: item.id })}>
									<Card style={[styles.card, selected && { borderColor: t.accent, borderWidth: 2 }]}>
										<View style={styles.row}>
											<Text style={[typography.body, { color: t.ink, fontWeight: "600", flex: 1 }]}>
												{item.name}
											</Text>
											{existing && <Badge label={`Lv${existing.level}`} variant="neutral" />}
										</View>
									</Card>
								</Pressable>
							);
						}}
					/>
				);

			case 1:
				return (
					<ScrollView contentContainerStyle={styles.pad}>
						<SectionHeader title="HIT POINTS" />
						<Card>
							<Text style={[typography.body, { color: t.ink }]}>
								Hit Die: d{hitDie} | CON mod: {conMod >= 0 ? `+${conMod}` : conMod}
							</Text>
						</Card>
						<Pressable style={[styles.optionBtn, { borderColor: state.hpMethod === "average" ? t.accent : t.border }]}
							onPress={() => update({ hpMethod: "average", rolledHp: null })}>
							<Text style={[typography.body, { color: t.ink }]}>
								Take Average: {averageHp} HP
							</Text>
						</Pressable>
						<Pressable style={[styles.optionBtn, { borderColor: state.hpMethod === "roll" ? t.accent : t.border }]}
							onPress={handleRollHp}>
							<Text style={[typography.body, { color: t.ink }]}>
								Roll d{hitDie}{state.rolledHp !== null ? `: ${state.rolledHp} HP` : ""}
							</Text>
						</Pressable>
					</ScrollView>
				);

			case 2:
				return (
					<ScrollView contentContainerStyle={styles.pad}>
						<SectionHeader title="NEW FEATURES" />
						<Text style={[typography.body, { color: t.muted }]}>
							New class features for level {newLevel} will be automatically granted based on your class progression.
						</Text>
					</ScrollView>
				);

			case 3:
				return (
					<ScrollView contentContainerStyle={styles.pad}>
						<SectionHeader title={asiLevel ? "ABILITY SCORE IMPROVEMENT" : "NO ASI THIS LEVEL"} />
						{asiLevel ? (
							<>
								<Text style={[typography.bodySmall, { color: t.muted, marginBottom: spacing.md }]}>
									Distribute 2 points among your ability scores.
									Points used: {Object.values(state.asiChoices).reduce((s, v) => s + (v ?? 0), 0)}/2
								</Text>
								{ABILITY_KEYS.map((ability) => {
									const base = scores?.[ability] ?? 10;
									const added = state.asiChoices[ability] ?? 0;
									return (
										<Card key={ability} style={styles.card}>
											<View style={styles.row}>
												<Text style={[typography.body, { color: t.ink, flex: 1 }]}>
													{ability}: {base} {added > 0 ? `(+${added} = ${base + added})` : ""}
												</Text>
												<Pressable style={[styles.smallBtn, { borderColor: t.border }]}
													onPress={() => handleAsiChange(ability, -1)}>
													<Text style={{ color: t.danger }}>-</Text>
												</Pressable>
												<Pressable style={[styles.smallBtn, { borderColor: t.border }]}
													onPress={() => handleAsiChange(ability, 1)}>
													<Text style={{ color: t.success }}>+</Text>
												</Pressable>
											</View>
										</Card>
									);
								})}
							</>
						) : (
							<Text style={[typography.body, { color: t.muted }]}>
								No Ability Score Improvement at level {newLevel}. You can skip this step.
							</Text>
						)}
					</ScrollView>
				);

			case 4:
				return (
					<ScrollView contentContainerStyle={styles.pad}>
						<SectionHeader title="SPELL CHANGES" />
						<Text style={[typography.body, { color: t.muted }]}>
							You can swap prepared spells and learn new ones from your character sheet after leveling up.
						</Text>
					</ScrollView>
				);

			case 5:
				return (
					<ScrollView contentContainerStyle={styles.pad}>
						<SectionHeader title="CONFIRM LEVEL UP" />
						<Card>
							<Text style={[typography.body, { color: t.ink, fontWeight: "600" }]}>
								Level {level} → {newLevel}
							</Text>
							<Text style={[typography.bodySmall, { color: t.muted, marginTop: spacing.xs }]}>
								HP gain: {state.hpMethod === "average" ? averageHp : (state.rolledHp ?? averageHp)}
							</Text>
							{asiLevel && Object.entries(state.asiChoices).filter(([, v]) => (v ?? 0) > 0).length > 0 && (
								<Text style={[typography.bodySmall, { color: t.muted, marginTop: spacing.xs }]}>
									ASI: {Object.entries(state.asiChoices)
										.filter(([, v]) => (v ?? 0) > 0)
										.map(([k, v]) => `${k} +${v}`)
										.join(", ")}
								</Text>
							)}
						</Card>
					</ScrollView>
				);

			default:
				return null;
		}
	};

	return (
		<View style={[styles.container, { backgroundColor: t.background }]}>
			<View style={[styles.header, { borderBottomColor: t.border }]}>
				<Text style={[typography.caption, { color: t.muted }]}>
					Step {step + 1} of {STEPS.length}
				</Text>
				<Text style={[typography.h3, { color: t.ink }]}>{STEPS[step]}</Text>
				<View style={styles.progress}>
					{STEPS.map((_, i) => (
						<View key={i} style={[styles.dot, { backgroundColor: i <= step ? t.accent : t.border }]} />
					))}
				</View>
			</View>

			<View style={styles.body}>{renderStep()}</View>

			<View style={[styles.footer, { borderTopColor: t.border }]}>
				<Pressable style={[styles.footerBtn, { borderColor: t.border, borderWidth: 1 }]}
					onPress={() => (step > 0 ? setStep(step - 1) : navigation.goBack())}>
					<Text style={[typography.body, { color: t.muted }]}>
						{step === 0 ? "Cancel" : "Back"}
					</Text>
				</Pressable>
				{step < STEPS.length - 1 ? (
					<Pressable
						style={[styles.footerBtn, { backgroundColor: canAdvance ? t.accent : t.border }]}
						onPress={() => setStep(step + 1)}
						disabled={!canAdvance}
					>
						<Text style={[typography.body, { color: canAdvance ? t.surface : t.muted, fontWeight: "600" }]}>
							Next
						</Text>
					</Pressable>
				) : (
					<Pressable
						style={[styles.footerBtn, { backgroundColor: t.success }]}
						onPress={handleConfirm}
					>
						<Text style={[typography.body, { color: "#fff", fontWeight: "600" }]}>
							Level Up!
						</Text>
					</Pressable>
				)}
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	header: {
		paddingHorizontal: spacing.lg,
		paddingTop: spacing.lg,
		paddingBottom: spacing.md,
		borderBottomWidth: StyleSheet.hairlineWidth,
		alignItems: "center",
	},
	progress: { flexDirection: "row", gap: 6, marginTop: spacing.sm },
	dot: { width: 8, height: 8, borderRadius: 4 },
	body: { flex: 1 },
	footer: {
		flexDirection: "row",
		gap: spacing.sm,
		padding: spacing.lg,
		borderTopWidth: StyleSheet.hairlineWidth,
	},
	footerBtn: {
		flex: 1,
		alignItems: "center",
		paddingVertical: spacing.md,
		borderRadius: radii.md,
	},
	pad: { padding: spacing.lg },
	card: { marginBottom: spacing.sm },
	row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
	optionBtn: {
		padding: spacing.lg,
		borderRadius: radii.md,
		borderWidth: 1,
		marginBottom: spacing.sm,
	},
	smallBtn: {
		width: 32,
		height: 32,
		alignItems: "center",
		justifyContent: "center",
		borderRadius: radii.sm,
		borderWidth: 1,
	},
});
