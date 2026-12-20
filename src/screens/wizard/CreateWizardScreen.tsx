import React, { useCallback, useMemo, useState } from "react";
import { View, Text, Pressable, StyleSheet, Alert } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { EMPTY_PURSE } from "../../engine/money";
import { EMPTY_COMBAT } from "../../engine/vitals";
import { typography, spacing, radii } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import * as charDb from "../../db/characterDb";
import { abilityModifier } from "../../engine/abilities";
import { initialWizardState, WIZARD_STEPS, type WizardState } from "./WizardState";
import type { CharacterState } from "../../types/character";
import { RaceStep } from "./steps/RaceStep";
import { ClassStep } from "./steps/ClassStep";
import { AbilityScoresStep } from "./steps/AbilityScoresStep";
import { BackgroundStep } from "./steps/BackgroundStep";
import { EquipmentStep } from "./steps/EquipmentStep";
import { SpellsStep } from "./steps/SpellsStep";
import { ReviewStep } from "./steps/ReviewStep";
import type { RootStackProps } from "../../navigation/types";

/**
 * The character creation wizard: one step at a time, then creates the character.
 *
 * Side effects: on finishing, creates the character and its state in the database.
 *
 * @param props.navigation - The root stack navigation.
 * @returns The screen.
 */
export function CreateWizardScreen({ navigation }: RootStackProps<"CreateWizard">) {
	const t = useTheme();
	const createCharacter = useCharacterStore((s) => s.createCharacter);
	const [step, setStep] = useState(0);
	const [state, setState] = useState<WizardState>(initialWizardState);

	const update = useCallback((patch: Partial<WizardState>) => {
		setState((prev) => ({ ...prev, ...patch }));
	}, []);

	const canAdvance = useMemo(() => {
		switch (step) {
			case 0: return !!state.raceId;
			case 1: return !!state.classId;
			case 2: return true;
			case 3: return !!state.backgroundId;
			case 4: return true;
			case 5: return true;
			case 6: return !!state.name;
			default: return false;
		}
	}, [step, state]);

	const handleNext = useCallback(() => {
		if (step < WIZARD_STEPS.length - 1) {
			setStep(step + 1);
		}
	}, [step]);

	const handleBack = useCallback(() => {
		if (step > 0) {
			setStep(step - 1);
		} else {
			navigation.goBack();
		}
	}, [step, navigation]);

	const handleCreate = useCallback(async () => {
		if (!state.name.trim()) {
			Alert.alert("Name Required", "Please enter a character name.");
			return;
		}
		const character = await createCharacter({
			name: state.name.trim(),
			baseAbilityScores: state.baseAbilityScores,
			raceId: state.raceId ?? undefined,
			subraceId: state.subraceId ?? undefined,
			backgroundId: state.backgroundId ?? undefined,
		});

		if (state.classId) {
			await charDb.upsertCharacterClass(character.id, state.classId, 1, 0, state.subclassId);

			const conMod = abilityModifier(state.baseAbilityScores.CON);
			await charDb.addHpRoll({
				characterId: character.id,
				classId: state.classId,
				characterLevel: 1,
				method: "max",
				rollValue: 0,
				conModifierSnapshot: conMod,
			});
		}

		const charState: CharacterState = {
			currentHp: 10 + abilityModifier(state.baseAbilityScores.CON),
			tempHp: 0,
			exhaustionLevel: 0,
			inventory: state.equipment,
			spellSlots: {},
			knownSpells: state.knownSpells,
			classResources: {},
			conditions: [],
			loadouts: [],
			deathSaveSuccesses: 0,
			deathSaveFailures: 0,
			inCombat: false,
			activeTransformId: null,
			transformTempHp: null,
			skillEntries: [],
			quickAccessPins: [],
			hitDiceUsed: {},
			inspiration: false,
			maxHpOverride: null,
			money: EMPTY_PURSE,
			combat: EMPTY_COMBAT,
		};
		await charDb.saveCharacterState(character.id, charState);

		navigation.replace("CharacterSheet", { characterId: character.id });
	}, [state, createCharacter, navigation]);

	const stepContent = useMemo(() => {
		switch (step) {
			case 0: return <RaceStep state={state} update={update} />;
			case 1: return <ClassStep state={state} update={update} />;
			case 2: return <AbilityScoresStep state={state} update={update} />;
			case 3: return <BackgroundStep state={state} update={update} />;
			case 4: return <EquipmentStep state={state} update={update} />;
			case 5: return <SpellsStep state={state} update={update} />;
			case 6: return <ReviewStep state={state} update={update} />;
			default: return null;
		}
	}, [step, state, update]);

	return (
		<View style={[styles.container, { backgroundColor: t.background }]}>
			<View style={[styles.header, { borderBottomColor: t.border }]}>
				<Text style={[typography.caption, { color: t.muted }]}>
					Step {step + 1} of {WIZARD_STEPS.length}
				</Text>
				<Text style={[typography.h3, { color: t.ink }]}>{WIZARD_STEPS[step]}</Text>
				<View style={styles.progress}>
					{WIZARD_STEPS.map((_, i) => (
						<View
							key={i}
							style={[
								styles.dot,
								{ backgroundColor: i <= step ? t.accent : t.border },
							]}
						/>
					))}
				</View>
			</View>

			<View style={styles.body}>{stepContent}</View>

			<View style={[styles.footer, { borderTopColor: t.border }]}>
				<Pressable style={[styles.footerBtn, { borderColor: t.border, borderWidth: 1 }]} onPress={handleBack}>
					<Text style={[typography.body, { color: t.muted }]}>
						{step === 0 ? "Cancel" : "Back"}
					</Text>
				</Pressable>
				{step < WIZARD_STEPS.length - 1 ? (
					<Pressable
						style={[styles.footerBtn, { backgroundColor: canAdvance ? t.accent : t.border }]}
						onPress={handleNext}
						disabled={!canAdvance}
					>
						<Text style={[typography.body, { color: canAdvance ? t.surface : t.muted, fontWeight: "600" }]}>
							Next
						</Text>
					</Pressable>
				) : (
					<Pressable
						style={[styles.footerBtn, { backgroundColor: canAdvance ? t.success : t.border }]}
						onPress={handleCreate}
						disabled={!canAdvance}
					>
						<Text style={[typography.body, { color: canAdvance ? "#fff" : t.muted, fontWeight: "600" }]}>
							Create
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
});
