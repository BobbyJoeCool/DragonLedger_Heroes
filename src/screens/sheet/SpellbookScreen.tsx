import React, { useCallback, useMemo } from "react";
import { View, Text, ScrollView, Pressable, StyleSheet } from "react-native";
import { useCharacterStore } from "../../store/characterStore";
import { useTheme } from "../../theme/ThemeContext";
import { typography, spacing, radii } from "../../theme/tokens";
import { Card } from "../../components/shared/Card";
import { SectionHeader } from "../../components/shared/SectionHeader";
import { Badge } from "../../components/shared/Badge";
import { useSpellSlot, canCastSpell, preparedSpellCount } from "../../engine/spells";
import type { KnownSpellEntry, SpellSlotLevel } from "../../types/character";

export function SpellbookScreen() {
	const t = useTheme();
	const state = useCharacterStore((s) => s.activeState);
	const updateSpellSlots = useCharacterStore((s) => s.updateSpellSlots);
	const updateKnownSpells = useCharacterStore((s) => s.updateKnownSpells);

	if (!state) return null;

	const { knownSpells, spellSlots } = state;
	const prepared = preparedSpellCount(knownSpells);

	const slotEntries = useMemo(
		() =>
			Object.entries(spellSlots)
				.map(([k, v]) => ({ level: parseInt(k, 10), ...v }))
				.sort((a, b) => a.level - b.level),
		[spellSlots],
	);

	const handleUseSlot = useCallback(
		(level: number) => {
			updateSpellSlots(useSpellSlot(level, spellSlots));
		},
		[spellSlots, updateSpellSlots],
	);

	const handleTogglePrepared = useCallback(
		(contentId: string) => {
			const updated = knownSpells.map((s) =>
				s.contentId === contentId ? { ...s, isPrepared: !s.isPrepared } : s,
			);
			updateKnownSpells(updated);
		},
		[knownSpells, updateKnownSpells],
	);

	return (
		<ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={styles.content}>
			<Text style={[typography.bodySmall, { color: t.textSecondary, marginBottom: spacing.md }]}>
				Prepared: {prepared}
			</Text>

			{slotEntries.length > 0 && (
				<Card>
					<SectionHeader title="SPELL SLOTS" />
					{slotEntries.map(({ level, current, max }) => (
						<View key={level} style={styles.slotRow}>
							<Text style={[typography.body, { color: t.text, flex: 1 }]}>
								Level {level}
							</Text>
							<Text style={[typography.mono, { color: current > 0 ? t.accent : t.danger }]}>
								{current}/{max}
							</Text>
							<Pressable
								style={[styles.slotBtn, { borderColor: current > 0 ? t.accent : t.textMuted }]}
								onPress={() => handleUseSlot(level)}
								disabled={current <= 0}
							>
								<Text style={[typography.caption, { color: current > 0 ? t.accent : t.textMuted }]}>
									Use
								</Text>
							</Pressable>
						</View>
					))}
				</Card>
			)}

			<SectionHeader title="KNOWN SPELLS" />
			{knownSpells.length === 0 && (
				<Text style={[typography.body, styles.empty, { color: t.textMuted }]}>
					No spells known.
				</Text>
			)}
			{knownSpells.map((spell) => (
				<Pressable key={spell.contentId} onPress={() => handleTogglePrepared(spell.contentId)}>
					<Card style={styles.spellCard}>
						<View style={styles.spellRow}>
							<Text style={[typography.body, { color: t.text, flex: 1 }]}>
								{spell.contentId}
							</Text>
							<View style={styles.spellBadges}>
								{spell.isPrepared && <Badge label="Prepared" variant="buff" />}
								{!spell.usesSlot && <Badge label="At-will" variant="neutral" />}
								<Text style={[typography.caption, { color: t.textMuted }]}>
									{spell.source}
								</Text>
							</View>
						</View>
					</Card>
				</Pressable>
			))}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: spacing.lg },
	slotRow: {
		flexDirection: "row",
		alignItems: "center",
		paddingVertical: spacing.sm,
		gap: spacing.sm,
	},
	slotBtn: {
		paddingHorizontal: spacing.sm,
		paddingVertical: spacing.xs,
		borderRadius: radii.sm,
		borderWidth: StyleSheet.hairlineWidth,
	},
	spellCard: { marginBottom: spacing.xs },
	spellRow: { flexDirection: "row", alignItems: "center" },
	spellBadges: { flexDirection: "row", alignItems: "center", gap: 4 },
	empty: { textAlign: "center", marginTop: 32 },
});
