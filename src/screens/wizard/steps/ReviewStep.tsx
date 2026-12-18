import React, { useEffect, useState } from "react";
import { View, Text, TextInput, ScrollView, StyleSheet } from "react-native";
import { getById } from "../../../db/contentDb";
import type { ContentRace, ContentClass, ContentBackground } from "../../../types/content";
import { useTheme } from "../../../theme/ThemeContext";
import { typography, spacing, radii } from "../../../theme/tokens";
import { Card } from "../../../components/shared/Card";
import { SectionHeader } from "../../../components/shared/SectionHeader";
import { ABILITY_KEYS } from "../../../types/character";
import { abilityModifier } from "../../../engine/abilities";
import type { WizardState } from "../WizardState";

interface Props {
	state: WizardState;
	update: (patch: Partial<WizardState>) => void;
}

function formatMod(n: number): string {
	return n >= 0 ? `+${n}` : String(n);
}

export function ReviewStep({ state, update }: Props) {
	const t = useTheme();
	const [raceName, setRaceName] = useState("—");
	const [className, setClassName] = useState("—");
	const [bgName, setBgName] = useState("—");

	useEffect(() => {
		if (state.raceId) getById<ContentRace>("contentRaces", state.raceId).then((r) => setRaceName(r?.name ?? "—"));
		if (state.classId) getById<ContentClass>("contentClasses", state.classId).then((c) => setClassName(c?.name ?? "—"));
		if (state.backgroundId) getById<ContentBackground>("contentBackgrounds", state.backgroundId).then((b) => setBgName(b?.name ?? "—"));
	}, [state.raceId, state.classId, state.backgroundId]);

	return (
		<ScrollView contentContainerStyle={styles.content}>
			<SectionHeader title="CHARACTER NAME" />
			<TextInput
				style={[typography.h2, styles.nameInput, { color: t.text, borderColor: t.border }]}
				value={state.name}
				onChangeText={(name) => update({ name })}
				placeholder="Enter name..."
				placeholderTextColor={t.textMuted}
				autoFocus
			/>

			<SectionHeader title="CHOICES" />
			<Card>
				<Row label="Race" value={raceName} t={t} />
				<Row label="Class" value={className} t={t} />
				<Row label="Background" value={bgName} t={t} />
			</Card>

			<SectionHeader title="ABILITY SCORES" />
			<Card>
				<View style={styles.scoreRow}>
					{ABILITY_KEYS.map((a) => {
						const score = state.baseAbilityScores[a];
						return (
							<View key={a} style={styles.scoreBox}>
								<Text style={[typography.caption, { color: t.textMuted }]}>{a}</Text>
								<Text style={[typography.h3, { color: t.text }]}>{score}</Text>
								<Text style={[typography.bodySmall, { color: t.accent }]}>{formatMod(abilityModifier(score))}</Text>
							</View>
						);
					})}
				</View>
			</Card>

			{state.equipment.length > 0 && (
				<>
					<SectionHeader title="EQUIPMENT" />
					<Card>
						<Text style={[typography.bodySmall, { color: t.textSecondary }]}>
							{state.equipment.length} item{state.equipment.length !== 1 ? "s" : ""} selected
						</Text>
					</Card>
				</>
			)}

			{state.knownSpells.length > 0 && (
				<>
					<SectionHeader title="SPELLS" />
					<Card>
						<Text style={[typography.bodySmall, { color: t.textSecondary }]}>
							{state.knownSpells.length} spell{state.knownSpells.length !== 1 ? "s" : ""} selected
						</Text>
					</Card>
				</>
			)}
		</ScrollView>
	);
}

function Row({ label, value, t }: { label: string; value: string; t: ReturnType<typeof useTheme> }) {
	return (
		<View style={styles.row}>
			<Text style={[typography.bodySmall, { color: t.textMuted }]}>{label}</Text>
			<Text style={[typography.body, { color: t.text }]}>{value}</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	content: { padding: spacing.lg },
	nameInput: {
		borderBottomWidth: StyleSheet.hairlineWidth,
		paddingVertical: spacing.md,
		marginBottom: spacing.lg,
	},
	row: {
		flexDirection: "row",
		justifyContent: "space-between",
		paddingVertical: spacing.sm,
	},
	scoreRow: {
		flexDirection: "row",
		justifyContent: "space-between",
	},
	scoreBox: { alignItems: "center" },
});
