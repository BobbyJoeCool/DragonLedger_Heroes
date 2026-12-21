/**
 * The Character Builder's Equipment step (docs/UI_DESIGN.md, "Builder, Level
 * up and Import"): the class's and the background's starting packages, or
 * their gold instead.
 */

import React, { useEffect } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../../theme/ThemeContext";
import { FONTS, spacing } from "../../../theme/tokens";
import { RadioCard } from "../../../components/ui";
import { equipmentOptions, matchItem, type EquipmentOption } from "../../../engine/builder";
import { classEquipmentText } from "../../../data/builder";
import { Hint, StepTitle, useWide, type StepProps } from "../builderUi";
import type { ContentItem } from "../../../types/content";

/**
 * One option's text: its items and gold ("Chain Mail, Shield, 6 Javelins, 9 GP"), marking names no item matches.
 *
 * @param option - The option.
 * @param items - Every item.
 * @returns The text.
 */
export function optionText(option: EquipmentOption, items: ContentItem[]): string {
	const parts = option.items.map(({ quantity, name }) => `${quantity > 1 ? `${quantity} ` : ""}${name}${matchItem(name, items) ? "" : " (custom)"}`);
	if (option.gp) parts.push(`${option.gp} GP`);
	return parts.join(", ");
}

/**
 * One package's options as radio cards.
 *
 * @param props.title - "Paladin", "Soldier".
 * @param props.text - The equipment line.
 * @param props.value - The option picked.
 * @param props.onPick - Picks an option.
 * @param props.items - Every item.
 * @param props.testID - Test id prefix; cards are `<testID>-<key>`.
 * @returns The options, or a note when the line can't be read.
 */
function Package({
	title,
	text,
	value,
	onPick,
	items,
	testID,
}: {
	title: string;
	text: string | null | undefined;
	value: string | null;
	onPick: (key: string) => void;
	items: ContentItem[];
	testID: string;
}) {
	const t = useTheme();
	const options = equipmentOptions(text);
	return (
		<View style={styles.package} testID={testID}>
			<Text style={[styles.packageTitle, { color: t.accent, fontFamily: t.fontDisplay }]}>{title}</Text>
			{options.length ? (
				options.map((o) => (
					<RadioCard
						key={o.key}
						label={o.items.length ? `Package ${o.key}` : `${o.gp} GP instead`}
						description={optionText(o, items)}
						selected={value === o.key}
						onPress={() => onPick(o.key)}
						testID={`${testID}-${o.key}`}
					/>
				))
			) : (
				<Hint>{text ? text : "No starting equipment listed."}</Hint>
			)}
		</View>
	);
}

/**
 * The builder's Equipment step.
 *
 * Side effect: picks package A for anything not picked yet when it opens (through `update`).
 *
 * @param props - See {@link StepProps}.
 * @returns The step.
 */
export function EquipmentStep({ state, update, content }: StepProps) {
	const wide = useWide();
	const cls = content.classes.find((c) => c.id === state.classes[0]?.classId);
	const background = content.backgrounds.find((b) => b.id === state.backgroundId);
	const classText = classEquipmentText(cls, content.features);

	useEffect(() => {
		const patch: Partial<typeof state> = {};
		if (!state.classEquipment && equipmentOptions(classText).length) patch.classEquipment = "A";
		if (!state.backgroundEquipment && equipmentOptions(background?.equipment).length) patch.backgroundEquipment = "A";
		if (Object.keys(patch).length) update(patch);
		// Only when the step opens or the class or background changes.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [classText, background?.equipment]);

	return (
		<ScrollView contentContainerStyle={styles.pad} testID="builder-step-equipment">
			<StepTitle title="Starting equipment" />
			<Hint>Packs are unpacked into their contents. Anything not found among the items is added as a custom item.</Hint>
			<View style={wide ? styles.row : undefined}>
				<View style={wide ? styles.grow : undefined}>
					<Package
						title={cls?.name ?? "Class"}
						text={classText}
						value={state.classEquipment}
						onPick={(key) => update({ classEquipment: key })}
						items={content.items}
						testID="builder-equipment-class"
					/>
				</View>
				<View style={wide ? styles.grow : undefined}>
					<Package
						title={background?.name ?? "Background"}
						text={background?.equipment}
						value={state.backgroundEquipment}
						onPick={(key) => update({ backgroundEquipment: key })}
						items={content.items}
						testID="builder-equipment-background"
					/>
				</View>
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	pad: { padding: spacing.lg, paddingBottom: spacing.xl * 2 },
	row: { flexDirection: "row", gap: spacing.lg, alignItems: "flex-start" },
	grow: { flex: 1 },
	package: { marginTop: spacing.md, gap: 2 },
	packageTitle: { fontSize: 20 },
	desc: { fontFamily: FONTS.body },
});
