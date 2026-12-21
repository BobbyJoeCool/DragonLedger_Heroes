import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, View, Text, Pressable, StyleSheet } from "react-native";
import { getById } from "../../../db/contentDb";
import { getAllShownWithTotal } from "../../../data/shownContent";
import { stepEmptyText } from "./stepEmptyText";
import type { ContentSpell, ContentClass } from "../../../types/content";
import { useTheme } from "../../../theme/ThemeContext";
import { typography, spacing } from "../../../theme/tokens";
import { Card } from "../../../components/shared/Card";
import { Badge } from "../../../components/shared/Badge";
import type { WizardState } from "../WizardState";
import type { KnownSpellEntry } from "../../../types/character";

interface Props {
	state: WizardState;
	update: (patch: Partial<WizardState>) => void;
}

/**
 * The builder's Spells step: cantrips and 1st-level spells on the chosen class's list (sources switched off in Settings are left out).
 *
 * Side effects: reads contentClasses and contentSpells; picking calls `update`.
 *
 * @param props.state - The builder's state so far.
 * @param props.update - Saves changes to the builder's state.
 * @returns The step.
 */
export function SpellsStep({ state, update }: Props) {
	const t = useTheme();
	const [spells, setSpells] = useState<ContentSpell[]>([]);
	const [loaded, setLoaded] = useState(false);
	const [total, setTotal] = useState(0);
	const [className, setClassName] = useState<string | null>(null);
	const [isCaster, setIsCaster] = useState(false);

	useEffect(() => {
		if (!state.classId) return;
		getById<ContentClass>("contentClasses", state.classId).then((cls) => {
			if (!cls) return;
			setClassName(cls.name);
			setIsCaster(cls.casterType !== null && cls.casterType !== "NONE");
		});
	}, [state.classId]);

	useEffect(() => {
		if (!isCaster || !className) return;
		getAllShownWithTotal<ContentSpell>("contentSpells").then(({ rows: all, total: count }) => {
			setTotal(count);
			const classSpells = all.filter((s) => {
				const spellClasses = s.classes.toLowerCase();
				return spellClasses.includes(className!.toLowerCase()) && s.level <= 1;
			});
			setSpells(classSpells);
			setLoaded(true);
		});
	}, [isCaster, className]);

	const selectedIds = useMemo(
		() => new Set(state.knownSpells.map((s) => s.contentId)),
		[state.knownSpells],
	);

	const handleToggle = useCallback(
		(spell: ContentSpell) => {
			if (selectedIds.has(spell.id)) {
				update({ knownSpells: state.knownSpells.filter((s) => s.contentId !== spell.id) });
			} else {
				const entry: KnownSpellEntry = {
					contentId: spell.id,
					isPrepared: true,
					source: "class",
					sourceClassId: state.classId ?? undefined,
					usesSlot: spell.level > 0,
				};
				update({ knownSpells: [...state.knownSpells, entry] });
			}
		},
		[state.knownSpells, selectedIds, state.classId, update],
	);

	if (!isCaster) {
		return (
			<View style={styles.center}>
				<Text style={[typography.body, { color: t.muted }]}>
					{className ?? "This class"} does not have spellcasting at level 1.
				</Text>
				<Text style={[typography.bodySmall, { color: t.muted, marginTop: spacing.md }]}>
					You can skip this step.
				</Text>
			</View>
		);
	}

	return (
		<FlatList
			data={spells}
			keyExtractor={(s) => s.id}
			contentContainerStyle={styles.list}
			ListHeaderComponent={
				<Text style={[typography.bodySmall, { color: t.muted, marginBottom: spacing.md }]}>
					Select cantrips and 1st-level spells ({state.knownSpells.length} selected)
				</Text>
			}
			renderItem={({ item }) => {
				const selected = selectedIds.has(item.id);
				return (
					<Pressable onPress={() => handleToggle(item)}>
						<Card style={[styles.card, selected && { borderColor: t.accent, borderWidth: 2 }]}>
							<View style={styles.row}>
								<View style={{ flex: 1 }}>
									<Text style={[typography.body, { color: t.ink }]}>{item.name}</Text>
									<Text style={[typography.caption, { color: t.muted }]}>
										{item.level === 0 ? "Cantrip" : `Level ${item.level}`} | {item.school}
										{item.concentration ? " | Conc." : ""}
										{item.ritual ? " | Ritual" : ""}
									</Text>
								</View>
								{selected && <Badge label="Known" variant="buff" />}
							</View>
						</Card>
					</Pressable>
				);
			}}
			ListEmptyComponent={
				<Text style={[typography.body, styles.empty, { color: t.muted }]}>
					{stepEmptyText(loaded, "spells", total)}
				</Text>
			}
		/>
	);
}

const styles = StyleSheet.create({
	list: { padding: spacing.lg },
	card: { marginBottom: spacing.xs },
	row: { flexDirection: "row", alignItems: "center" },
	center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl },
	empty: { textAlign: "center", marginTop: 32 },
});
