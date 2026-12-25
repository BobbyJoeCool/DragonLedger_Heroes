/**
 * The Character Builder's Equipment step (docs/UI_DESIGN.md, "Builder, Level
 * up and Import"): the class's and the background's starting packages, or
 * their gold instead, and which item to take where the text fits several.
 */

import React, { useEffect, useMemo } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../../theme/ThemeContext";
import { FONTS, spacing } from "../../../theme/tokens";
import { RadioCard, usePopup } from "../../../components/ui";
import { itemChoices, pickedItem, toolLabel, type EquipmentOption, type EquipmentPick, type EquipmentPlan } from "../../../engine/startingEquipment";
import { classEquipmentText, defaultPackages, draftEquipment } from "../../../data/builder";
import { Hint, ListButton, StepTitle, useWide, type StepProps } from "../builderUi";
import type { ContentItem } from "../../../types/content";

/**
 * One option's text: its items and gold ("Chain Mail, Shield, 6 Javelins, 9 GP"), marking names no item matches.
 *
 * @param option - The option.
 * @param items - Every item.
 * @returns The text.
 */
export function optionText(option: EquipmentOption, items: ContentItem[]): string {
	const parts = option.items.map(({ quantity, name, note }) => `${quantity > 1 ? `${quantity} ` : ""}${name}${note ? ` (${note})` : ""}${itemChoices(name, items).length ? "" : " (custom)"}`);
	if (option.gp) parts.push(`${option.gp} GP`);
	return parts.join(", ");
}

/**
 * The button for an item the player picks; it opens a popup with the items.
 *
 * Side effect: opens a popup.
 *
 * @param props.pick - The choice.
 * @param props.picked - Items picked, by pick key.
 * @param props.hidden - Ids of items from sources switched off: not offered, except where already picked.
 * @param props.onPick - Called with the item's id.
 * @returns The button.
 */
function PickButton({ pick, picked, hidden, onPick }: { pick: EquipmentPick; picked: Record<string, string>; hidden: readonly string[]; onPick: (id: string) => void }) {
	const popup = usePopup();
	const item = pickedItem(pick, picked);
	const testID = `builder-equipment-pick-${pick.key}`;
	/** Opens the list; picking an item closes it. */
	const open = () => {
		const close = popup.open({
			title: "Choose an item",
			subtitle: pick.label,
			testID: "equipment-pick",
			children: pick.items.filter((i) => i.id === item?.id || !hidden.includes(i.id)).map((i) => (
				<RadioCard
					key={i.id}
					label={i.name}
					selected={i.id === item?.id}
					onPress={() => {
						onPick(i.id);
						close();
					}}
					testID={`${testID}-${i.id}`}
				/>
			)),
		});
	};
	return (
		<View style={styles.pick}>
			<ListButton label={`${pick.label}: ${item ? toolLabel(item.name) : "choose one"}`} hint="Opens the list of items to choose from" onPress={open} testID={testID} />
			{pick.proficiency ? <Hint>This also gives proficiency with it.</Hint> : null}
		</View>
	);
}

/**
 * The buttons for some picks, each choice once.
 *
 * @param props.picks - The picks; nulls are skipped.
 * @param props.picked - Items picked, by pick key.
 * @param props.hidden - Ids of items from sources switched off: not offered, except where already picked.
 * @param props.onPick - Called with the pick's key and the item's id.
 * @returns The buttons.
 */
function PickButtons({ picks, picked, hidden, onPick }: { picks: (EquipmentPick | null)[]; picked: Record<string, string>; hidden: readonly string[]; onPick: (key: string, id: string) => void }) {
	const unique = new Map(picks.filter((p): p is EquipmentPick => !!p).map((p) => [p.key, p]));
	return (
		<>
			{[...unique.values()].map((p) => (
				<PickButton key={p.key} pick={p} picked={picked} hidden={hidden} onPick={(id) => onPick(p.key, id)} />
			))}
		</>
	);
}

/**
 * What a class or background gives: each choice's options as radio cards, with a button for every item to pick.
 *
 * @param props.title - "Paladin", "Soldier".
 * @param props.text - The equipment text, shown when it can't be read.
 * @param props.plan - The text as read, with the options picked.
 * @param props.picked - Items picked, by pick key.
 * @param props.hidden - Ids of items from sources switched off: not offered, except where already picked.
 * @param props.onOption - Called with the options picked: a letter per choice, joined by commas.
 * @param props.onItem - Called with a pick's key and the item's id.
 * @param props.items - Every item.
 * @param props.testID - Test id prefix; cards are `<testID>-<key>`, and `<testID>-<n>-<key>` from the second choice on.
 * @returns The options, or a note when the text can't be read.
 */
function Package({
	title,
	text,
	plan,
	picked,
	hidden,
	onOption,
	onItem,
	items,
	testID,
}: {
	title: string;
	text: string | null | undefined;
	plan: EquipmentPlan;
	picked: Record<string, string>;
	hidden: readonly string[];
	onOption: (keys: string) => void;
	onItem: (key: string, id: string) => void;
	items: ContentItem[];
	testID: string;
}) {
	const t = useTheme();
	// One choice is between whole packages (the SRD's way); several are choices of their own (Fight Club's).
	const single = plan.groups.length === 1;
	return (
		<View style={styles.package} testID={testID}>
			<Text style={[styles.packageTitle, { color: t.accent, fontFamily: t.fontDisplay }]}>{title}</Text>
			{plan.groups.map((group, g) => (
				<View key={g} style={styles.group}>
					{group.options.length === 1 ? (
						<Text style={[styles.given, { color: t.ink }]}>{optionText(group.options[0], items)}</Text>
					) : (
						group.options.map((o) => (
							<RadioCard
								key={o.key}
								label={o.items.length ? `${single ? "Package" : "Option"} ${o.key}` : `${o.gp} GP instead`}
								description={optionText(o, items)}
								selected={plan.keys[g] === o.key}
								onPress={() => onOption(plan.keys.map((key, i) => (i === g ? o.key : key)).join(","))}
								testID={`${testID}-${g ? `${g + 1}-` : ""}${o.key}`}
							/>
						))
					)}
					<PickButtons picks={plan.lines[g].map((l) => l.pick)} picked={picked} hidden={hidden} onPick={onItem} />
				</View>
			))}
			<PickButtons picks={[plan.tool]} picked={picked} hidden={hidden} onPick={onItem} />
			{plan.groups.length ? null : <Hint>{text ? text : "No starting equipment listed."}</Hint>}
		</View>
	);
}

/**
 * The builder's Equipment step.
 *
 * Side effect: picks the first package for anything not picked yet when it opens (through `update`).
 *
 * @param props - See {@link StepProps}.
 * @returns The step.
 */
export function EquipmentStep({ state, update, content }: StepProps) {
	const wide = useWide();
	const cls = content.classes.find((c) => c.id === state.classes[0]?.classId);
	const background = content.backgrounds.find((b) => b.id === state.backgroundId);
	const { classes, backgroundId, classEquipment, backgroundEquipment } = state;
	// Reading the text compares its names with every item, so only when something it depends on changes.
	const plans = useMemo(() => draftEquipment({ classes, backgroundId, classEquipment, backgroundEquipment }, content), [classes, backgroundId, classEquipment, backgroundEquipment, content]);

	useEffect(() => {
		const packages = defaultPackages(state, content);
		if (packages.classEquipment !== state.classEquipment || packages.backgroundEquipment !== state.backgroundEquipment) update(packages);
		// Only when the step opens or the class or background changes.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [cls?.id, background?.id]);

	/**
	 * Saves the item picked for one choice.
	 *
	 * @param key - The pick's key.
	 * @param id - The item's id.
	 */
	const pickItem = (key: string, id: string) => update({ equipmentPicks: { ...state.equipmentPicks, [key]: id } });

	return (
		<ScrollView contentContainerStyle={styles.pad} testID="builder-step-equipment">
			<StepTitle title="Starting equipment" />
			<Hint>Packs are unpacked into their contents. Anything not found among the items is added as a custom item.</Hint>
			<View style={wide ? styles.row : undefined}>
				<View style={wide ? styles.grow : undefined}>
					<Package
						title={cls?.name ?? "Class"}
						text={classEquipmentText(cls, content.features)}
						plan={plans.cls}
						picked={state.equipmentPicks}
						hidden={content.ownedOnlyItems ?? []}
						onOption={(keys) => update({ classEquipment: keys })}
						onItem={pickItem}
						items={content.items}
						testID="builder-equipment-class"
					/>
				</View>
				<View style={wide ? styles.grow : undefined}>
					<Package
						title={background?.name ?? "Background"}
						text={background?.equipment}
						plan={plans.background}
						picked={state.equipmentPicks}
						hidden={content.ownedOnlyItems ?? []}
						onOption={(keys) => update({ backgroundEquipment: keys })}
						onItem={pickItem}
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
	package: { marginTop: spacing.md, gap: spacing.sm },
	packageTitle: { fontSize: 20 },
	group: { gap: 2 },
	given: { fontFamily: FONTS.body, fontSize: 17 },
	pick: { marginTop: spacing.xs, gap: 2 },
});
