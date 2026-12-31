/**
 * The Notes pane (docs/UI_DESIGN.md, "Notes pane"): Features & Traits grouped
 * by source under sticky headers, Proficiencies & Languages, the Character
 * box and the Journal.
 */

import React, { useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { Chip, ResourceTracker, TaperedDivider, usePopup } from "../../components/ui";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Touchable } from "../../components/gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { useCharacterContent, useSheetEffects } from "../../components/character/useCharacterContent";
import { useFeatureSources } from "../../components/notes/useFeatureSources";
import { openAddCustomFeature, openFeatureActions, useFeatureEffects } from "../../components/notes/featurePopups";
import { ProficienciesBox } from "../../components/notes/ProficienciesBox";
import { CharacterBox } from "../../components/notes/CharacterBox";
import { JournalBox } from "../../components/notes/JournalBox";
import { buildFeatureGroups, featureResourceKey, type FeatureGroup, type FeatureRow } from "../../engine/features";
import type { SourcedEffect } from "../../engine/featureText";
import { proficiencyLists } from "../../engine/proficiencyLists";
import type { RootStackParamList } from "../../navigation/types";

/**
 * Renders the Notes pane for the active character.
 *
 * Side effects: loads content rows; the boxes and popups save the character's
 * settings, details, features, resources and notes.
 *
 * @returns The pane, or a spinner until the character and its content load.
 */
export function NotesPane() {
	const t = useTheme();
	const popup = usePopup();
	const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
	const characterId = useCharacterStore((s) => s.activeCharacterId);
	const content = useCharacterContent();
	const sources = useFeatureSources(content);
	const effects = useSheetEffects(content.classes, content.background);
	const overrides = useCharacterStore((s) => s.activeSettings.featureOverrides);
	const pools = useCharacterStore((s) => s.activeState?.classResources);
	const classes = useCharacterStore((s) => s.activeClasses);
	const updateResources = useCharacterStore((s) => s.updateResources);
	const featureEffects = useFeatureEffects();
	const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
	const [showHidden, setShowHidden] = useState(false);
	const built = useMemo(() => (sources ? buildFeatureGroups(sources, overrides, showHidden) : null), [sources, overrides, showHidden]);

	if (!built || !effects || !pools) {
		return (
			<View style={styles.center}>
				<ActivityIndicator color={t.accent} testID="notes-pane-loading" />
			</View>
		);
	}

	/**
	 * Opens or closes a row.
	 *
	 * @param key - The feature key.
	 */
	const toggle = (key: string) =>
		setExpanded((prev) => {
			const next = new Set(prev);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		});

	/**
	 * Saves a feature's remaining uses (the same pool Resources shows).
	 *
	 * @param row - The feature.
	 * @param current - Uses left.
	 */
	const setUses = (row: FeatureRow, current: number) => {
		const latest = useCharacterStore.getState().activeState?.classResources ?? {};
		void updateResources({ ...latest, [featureResourceKey(row.key)]: { current, max: row.uses!.max } });
	};

	const lists = proficiencyLists(
		classes.map((c) => ({ name: content.classes[c.classId]?.name ?? c.classId, order: c.order })),
		effects,
	);

	const children: React.ReactNode[] = [];
	const sticky: number[] = [];
	children.push(
		<View key="top" style={styles.top}>
			<Text style={[styles.title, { color: t.accent, fontFamily: t.fontDisplay }]} accessibilityRole="header">
				Features & Traits
			</Text>
			<TaperedDivider />
		</View>,
	);
	for (const group of built.groups) {
		sticky.push(children.length);
		children.push(<GroupHeader key={`h-${group.id}`} group={group} />);
		children.push(
			<View key={`b-${group.id}`} style={styles.groupBody}>
				{group.rows.map((row) => (
					<FeatureRowView
						key={row.key}
						row={row}
						open={expanded.has(row.key)}
						effects={effectsLabel(featureEffects.filter((e) => e.source.key === row.key))}
						current={pools[featureResourceKey(row.key)]?.current ?? row.uses?.max ?? 0}
						onToggle={() => toggle(row.key)}
						onLongPress={() => openFeatureActions(popup, row, () => characterId && navigation.navigate("OpenChoices", { characterId }))}
						onUses={(n) => setUses(row, n)}
					/>
				))}
			</View>,
		);
	}
	children.push(
		<View key="add" style={styles.section}>
			<Touchable
				onPress={() => openAddCustomFeature(popup)}
				style={[styles.add, { borderColor: t.accent }]}
				accessibilityLabel="Add custom feature"
				testID="feature-add"
			>
				<Text style={[styles.addText, { color: t.accent }]}>+ Add custom feature</Text>
			</Touchable>
			{built.hiddenCount ? (
				<Touchable onPress={() => setShowHidden((v) => !v)} style={styles.hiddenToggle} testID="feature-show-hidden">
					<Text style={[styles.hiddenText, { color: t.muted }]}>
						{showHidden ? "Leave hidden features out" : `Show hidden (${built.hiddenCount})`}
					</Text>
				</Touchable>
			) : null}
		</View>,
	);
	children.push(
		<View key="boxes" style={styles.section}>
			<ProficienciesBox lists={lists} />
			<CharacterBox backgroundName={content.background?.name ?? null} />
			<JournalBox />
		</View>,
	);

	return (
		<ScrollView testID="notes-pane" stickyHeaderIndices={sticky} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
			{children}
		</ScrollView>
	);
}

/**
 * The chip for a feature whose effects the player switched off.
 *
 * @param effects - The feature's effects.
 * @returns "Effects off", "Some effects off", or null when they all count.
 */
function effectsLabel(effects: SourcedEffect[]): string | null {
	const off = effects.filter((e) => e.off).length;
	return off === 0 ? null : off === effects.length ? "Effects off" : "Some effects off";
}

/**
 * A group's sticky header: its title and kind chip.
 *
 * @param props.group - The group.
 * @returns The header.
 */
function GroupHeader({ group }: { group: FeatureGroup }) {
	const t = useTheme();
	return (
		<View style={[styles.header, { backgroundColor: t.accent }]} testID={`feature-group-${group.id}`}>
			<Text style={[styles.headerTitle, { color: t.surface, fontFamily: t.fontDisplay }]} accessibilityRole="header">
				{group.title}
			</Text>
			<View style={[styles.kind, { borderColor: t.surface }]}>
				<Text style={[styles.kindText, { color: t.surface }]}>{group.kind}</Text>
			</View>
		</View>
	);
}

/**
 * One feature: level, name, summary, badges and chevron; open, its full text and uses.
 *
 * @param props.row - The feature.
 * @param props.open - Whether it's expanded.
 * @param props.effects - The chip saying its effects are switched off, or null.
 * @param props.current - Uses left, when it tracks uses.
 * @param props.onToggle - Tap: opens or closes it.
 * @param props.onLongPress - Long press: its actions.
 * @param props.onUses - Called with the new uses left.
 * @returns The row.
 */
function FeatureRowView({
	row,
	open,
	effects,
	current,
	onToggle,
	onLongPress,
	onUses,
}: {
	row: FeatureRow;
	open: boolean;
	effects: string | null;
	current: number;
	onToggle: () => void;
	onLongPress: () => void;
	onUses: (n: number) => void;
}) {
	const t = useTheme();
	return (
		<View style={[styles.row, { borderBottomColor: t.border }, row.hidden && styles.hiddenRow]}>
			<Touchable
				onPress={onToggle}
				onLongPress={onLongPress}
				longPressLabel="Feature actions"
				accessibilityLabel={`${row.name}${row.level ? `, level ${row.level}` : ""}${row.hidden ? ", hidden" : ""}${effects ? `, ${effects.toLowerCase()}` : ""}`}
				accessibilityHint={open ? "Closes the full text" : "Opens the full text"}
				style={styles.rowTop}
				testID={`feature-${row.key}`}
			>
				<View style={[styles.level, { borderColor: t.accent }]}>
					<Text style={[styles.levelText, { color: t.accent }]}>{row.level ? `L${row.level}` : "—"}</Text>
				</View>
				<View style={styles.rowText}>
					<Text style={[styles.name, { color: t.ink }]}>{row.name}</Text>
					{!open && row.summary ? (
						<Text style={[styles.summary, { color: t.muted }]} numberOfLines={1}>
							{row.summary}
						</Text>
					) : null}
				</View>
				{row.pinned ? <Text style={styles.pin}>📌</Text> : null}
				{row.badge ? <Chip label={row.badge} size="sm" variant="filled" /> : null}
				{effects ? <Chip label={effects} size="sm" /> : null}
				{row.uses ? <Chip label="Resource" size="sm" /> : null}
				<Text style={[styles.chevron, { color: t.accent }]}>{open ? "▼" : "▶"}</Text>
			</Touchable>
			{open ? (
				<View style={styles.detail} testID={`feature-${row.key}-detail`}>
					<Text style={[styles.text, { color: t.ink }]}>{row.text || "No description."}</Text>
					{row.edited ? <Text style={[styles.note, { color: t.muted }]}>Your own wording.</Text> : null}
					{row.uses ? (
						<View style={[styles.uses, { borderColor: t.border, backgroundColor: t.surface }]}>
							<Text style={[styles.usesLabel, { color: t.ink }]}>Uses</Text>
							<ResourceTracker
								current={current}
								max={row.uses.max}
								onChange={onUses}
								label={`${row.name} uses`}
								testID={`feature-${row.key}-uses`}
							/>
						</View>
					) : null}
				</View>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
	// Room at the end so the last row can scroll clear of the floating dice button.
	content: { paddingBottom: 96 },
	top: { paddingHorizontal: 12, paddingTop: 12 },
	title: { fontSize: 24 },
	header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
	headerTitle: { flex: 1, fontSize: 20 },
	kind: { borderWidth: 1.5, borderRadius: radii.full, paddingHorizontal: 10, paddingVertical: 2 },
	kindText: { fontFamily: FONTS.bodySemiBold, fontSize: 12, letterSpacing: 1 },
	groupBody: { paddingHorizontal: 12 },
	row: { borderBottomWidth: StyleSheet.hairlineWidth },
	hiddenRow: { opacity: 0.55 },
	rowTop: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, minHeight: 52 },
	level: { width: 40, height: 28, borderRadius: 14, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
	levelText: { fontFamily: FONTS.bodySemiBold, fontSize: 14 },
	rowText: { flex: 1 },
	name: { fontFamily: FONTS.bodySemiBold, fontSize: 18 },
	summary: { fontFamily: FONTS.bodyItalic, fontSize: 14 },
	pin: { fontSize: 14 },
	chevron: { fontSize: 12, width: 14, textAlign: "center" },
	detail: { paddingLeft: 50, paddingBottom: 10, gap: 6 },
	text: { fontFamily: FONTS.body, fontSize: 17, lineHeight: 24 },
	note: { fontFamily: FONTS.bodyItalic, fontSize: 14 },
	uses: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 12, paddingVertical: 6 },
	usesLabel: { fontFamily: FONTS.body, fontSize: 17 },
	section: { paddingHorizontal: 12, paddingTop: 12, gap: 12 },
	add: { borderWidth: 1.5, borderStyle: "dashed", borderRadius: radii.sm, minHeight: 48, alignItems: "center", justifyContent: "center" },
	addText: { fontFamily: FONTS.bodySemiBold, fontSize: 17 },
	hiddenToggle: { alignItems: "center", minHeight: 44, justifyContent: "center" },
	hiddenText: { fontFamily: FONTS.bodyItalic, fontSize: 15 },
});
