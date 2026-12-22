/**
 * The Character Builder's first step, Class (docs/UI_DESIGN.md, "Builder, Level up and Import").
 */

import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useTheme } from "../../../theme/ThemeContext";
import { FONTS, radii, spacing } from "../../../theme/tokens";
import { Button, Chip, Stepper, usePopup } from "../../../components/ui";
import { ActionList } from "../../../components/notes/notesShared";
import { ClassBadge } from "../../../components/home/cardArt";
import { classIconKey } from "../../../components/sheet/SheetHeader";
import { firstSentence } from "../../../engine/features";
import { MAX_LEVEL, SUBCLASS_LEVEL, primaryAbilities, primaryShort } from "../../../engine/builder";
import { traitsOf, type BuilderContent } from "../../../data/builder";
import { stepEmptyText } from "./stepEmptyText";
import { DetailRows, Hint, SelectTile, StepTitle, useWide, type StepProps } from "../builderUi";
import type { BuilderClass } from "../WizardState";
import type { ContentClass } from "../../../types/content";

/**
 * A class tile's line: hit die and primary abilities ("d10 · Str & Cha").
 *
 * @param cls - The class.
 * @param content - The builder content.
 * @returns The line.
 */
export function classLine(cls: ContentClass, content: BuilderContent): string {
	const primary = primaryShort(primaryAbilities(cls.name, traitsOf(cls, content.features)));
	return [`d${cls.hitDie}`, primary].filter(Boolean).join(" · ");
}

/**
 * The builder's Class step: a grid of class tiles and a panel for the class
 * picked (hit die, primary abilities, saves, armor, starting level, subclass)
 * with + Add another class for a multiclass start.
 *
 * Side effects: picking calls `update`; + Add another class opens a popup.
 *
 * @param props - See {@link StepProps}.
 * @returns The step.
 */
export function ClassStep({ state, update, content }: StepProps) {
	const t = useTheme();
	const wide = useWide();
	const popup = usePopup();
	const [query, setQuery] = useState("");
	const shown = useMemo(() => {
		const q = query.trim().toLowerCase();
		return content.classes.filter((c) => !q || c.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
	}, [content.classes, query]);
	const first = state.classes[0] ?? null;
	const total = state.classes.reduce((s, c) => s + c.level, 0);

	/**
	 * Changes one of the draft's classes.
	 *
	 * @param index - Its position.
	 * @param patch - The fields to change.
	 */
	const setClass = (index: number, patch: Partial<BuilderClass>) => {
		const next = state.classes.map((c, i) => (i === index ? { ...c, ...patch } : c));
		update({ classes: next.map((c) => (c.level < SUBCLASS_LEVEL ? { ...c, subclassId: null } : c)) });
	};

	/**
	 * Picks the first class (keeping its level), dropping it from the extra classes if it was one.
	 *
	 * @param cls - The class.
	 */
	const pickFirst = (cls: ContentClass) => {
		if (first?.classId === cls.id) return;
		const rest = state.classes.slice(1).filter((c) => c.classId !== cls.id);
		update({ classes: [{ classId: cls.id, level: first?.level ?? 1, subclassId: null }, ...rest], classEquipment: null, skills: [] });
	};

	/** Opens the list of other classes to add one as a multiclass. */
	const addAnother = () => {
		const taken = new Set(state.classes.map((c) => c.classId));
		const close = popup.open({
			title: "Add another class",
			subtitle: "Multiclassing needs 13 or more in each class's primary abilities",
			testID: "builder-add-class",
			children: (
				<ActionList
					rows={content.classes
						.filter((c) => !taken.has(c.id))
						.map((c) => ({
							key: c.id,
							icon: "+",
							label: c.name,
							hint: classLine(c, content),
							run: () => update({ classes: [...state.classes, { classId: c.id, level: 1, subclassId: null }] }),
						}))}
					onPick={(r) => {
						close();
						r.run();
					}}
					testID="builder-add-class"
				/>
			),
			actions: [{ label: "Cancel", variant: "secondary" }],
		});
	};

	const grid = (
		<View style={styles.grid}>
			{shown.length === 0 ? (
				<Hint testID="builder-class-empty">{stepEmptyText(true, "classes", content.totals.classes)}</Hint>
			) : (
				shown.map((c) => (
					<SelectTile
						key={c.id}
						title={c.name}
						subtitle={classLine(c, content)}
						icon={<ClassBadge classKey={classIconKey(c.id)} size={44} />}
						selected={first?.classId === c.id}
						onPress={() => pickFirst(c)}
						style={wide ? styles.tileWide : styles.tileNarrow}
						testID={`builder-class-${c.id}`}
					/>
				))
			)}
		</View>
	);

	const panel = first ? (
		<View style={[styles.panel, wide && { borderLeftColor: t.border, borderLeftWidth: 1 }]} testID="builder-class-panel">
			{state.classes.map((bc, i) => {
				const cls = content.classes.find((c) => c.id === bc.classId);
				if (!cls) return null;
				const traits = traitsOf(cls, content.features);
				const subs = content.subclasses.filter((s) => s.classId === cls.id);
				const others = total - bc.level;
				return (
					<View key={bc.classId} style={i > 0 && [styles.extra, { borderTopColor: t.border }]}>
						<View style={styles.panelHead}>
							<ClassBadge classKey={classIconKey(cls.id)} size={i === 0 ? 40 : 30} />
							<Text style={[styles.panelTitle, { color: t.accent, fontFamily: t.fontDisplay }]}>{cls.name}</Text>
							{i > 0 ? <Chip label="Remove" onPress={() => update({ classes: state.classes.filter((_, j) => j !== i) })} testID={`builder-class-remove-${cls.id}`} /> : null}
						</View>
						{i === 0 && cls.description ? <Text style={[styles.desc, { color: t.ink }]}>{firstSentence(cls.description, 200)}</Text> : null}
						{i === 0 ? (
							<DetailRows
								rows={[
									["Hit die", `d${cls.hitDie}`],
									["Primary", traits["Primary Ability"]],
									["Saves", traits["Saving Throw Proficiencies"]],
									["Armor", traits["Armor Training"]],
								]}
								testID="builder-class-details"
							/>
						) : null}
						<View style={styles.levelRow}>
							<Text style={[styles.label, { color: t.muted }]}>{i === 0 ? "STARTING LEVEL" : "LEVELS"}</Text>
							<Stepper
								value={bc.level}
								onChange={(level) => setClass(i, { level })}
								min={1}
								max={MAX_LEVEL - others}
								accessibilityLabel={`${cls.name} level`}
								testID={`builder-level-${cls.id}`}
							/>
						</View>
						{bc.level >= SUBCLASS_LEVEL ? (
							<View style={styles.subclasses}>
								<Text style={[styles.label, { color: t.muted }]}>SUBCLASS</Text>
								{subs.length ? (
									<View style={styles.chips}>
										{subs.map((s) => (
											<Chip
												key={s.id}
												label={s.name}
												size="md"
												variant={bc.subclassId === s.id ? "filled" : "outline"}
												onPress={() => setClass(i, { subclassId: bc.subclassId === s.id ? null : s.id })}
												testID={`builder-subclass-${s.id}`}
											/>
										))}
									</View>
								) : (
									<Hint>No subclasses to show for {cls.name}.</Hint>
								)}
							</View>
						) : null}
					</View>
				);
			})}
			{total < MAX_LEVEL ? (
				<Button label="+ Add another class (multiclass)" variant="secondary" size="sm" onPress={addAnother} style={styles.addClass} testID="builder-add-class-button" />
			) : null}
		</View>
	) : wide ? (
		<View style={[styles.panel, { borderLeftColor: t.border, borderLeftWidth: 1 }]}>
			<Hint>Pick a class to see its details.</Hint>
		</View>
	) : null;

	return (
		<ScrollView contentContainerStyle={styles.pad} testID="builder-step-class" keyboardShouldPersistTaps="handled">
			<StepTitle
				title="Choose a class"
				right={
					<TextInput
						value={query}
						onChangeText={setQuery}
						placeholder="Search classes"
						placeholderTextColor={t.muted}
						style={[styles.search, { borderColor: t.border, color: t.ink, backgroundColor: t.surface }]}
						accessibilityLabel="Search classes"
						testID="builder-class-search"
					/>
				}
			/>
			{wide ? (
				<View style={styles.split}>
					<View style={styles.main}>{grid}</View>
					{panel}
				</View>
			) : (
				<>
					{grid}
					{panel}
				</>
			)}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	pad: { padding: spacing.lg, paddingBottom: spacing.xl * 2 },
	split: { flexDirection: "row", gap: spacing.lg, alignItems: "flex-start" },
	main: { flex: 3 },
	grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
	tileWide: { width: "23.5%" },
	tileNarrow: { width: "48%" },
	panel: { flex: 2, paddingLeft: spacing.lg, gap: 6, marginTop: spacing.md },
	panelHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
	panelTitle: { fontSize: 24, flex: 1 },
	desc: { fontFamily: FONTS.body, fontSize: 15 },
	extra: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.md, marginTop: spacing.sm },
	levelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 6 },
	label: { fontFamily: FONTS.bodySemiBold, fontSize: 13, letterSpacing: 1 },
	subclasses: { gap: 6, marginTop: 6 },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	addClass: { marginTop: spacing.md, borderStyle: "dashed" },
	search: { borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 10, paddingVertical: 6, minWidth: 180, fontFamily: FONTS.body, fontSize: 15 },
});
