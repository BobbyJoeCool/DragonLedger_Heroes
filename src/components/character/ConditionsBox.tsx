/**
 * The Character pane's Conditions box (docs/UI_DESIGN.md, "Character pane"):
 * active spells and conditions as badges, a + that adds either, and the
 * always-visible six-segment Exhaustion capsule.
 *
 * - Tap a badge: offer to remove or end it. Long press: its rules card with what it changes.
 * - While concentrating, a "Concentrating: Bless ✕" chip comes first (✕ drops it, long press shows the spell).
 * - Tap an Exhaustion segment: set the level (tap the current top segment to lower it by one).
 * - Long press the capsule: what Exhaustion does (its penalties apply automatically).
 */

import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { SubBox, Chip, SegmentedControl, usePopup, type PopupController } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FIXED_COLORS, FONTS } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { applyCondition, removeCondition } from "../../engine/conditions";
import { nameOfCondition } from "../../engine/conditionEffects";
import { isOwnEntry } from "../../engine/customEntries";
import { conditionKey } from "../../engine/rolls";
import { PopupText } from "../rolls/RollViews";
import { openCondition } from "./conditionCard";
import { ConcentrationChip } from "./concentration";
import { ActiveSpellBadges, ActiveSpellPicker, openActiveSpell } from "../spells/activeSpells";
import { openSpellDetail } from "../spells/spellPopups";
import { getById } from "../../db/contentDb";
import type { ContentCondition, ContentSpell } from "../../types/content";

/** Exhaustion's maximum level. */
const EXHAUSTION_MAX = 6;

/**
 * Gives a condition's display name: its content row's name, or a tidied id.
 *
 * @param id - Condition content id.
 * @param all - Every condition row.
 * @returns The name.
 */
export function conditionName(id: string, all: ContentCondition[]): string {
	return nameOfCondition(id, all);
}

/**
 * Opens the card of the spell being concentrated on, with its effects when it's active on the character.
 *
 * Side effects: reads the spell's content row; opens a popup.
 *
 * @param popup - The popup controller.
 * @param spellId - The spell's content id.
 * @returns Resolves once the card is open (or the spell isn't found).
 */
async function showSpell(popup: PopupController, spellId: string): Promise<void> {
	const active = useCharacterStore.getState().activeState?.activeSpells?.find((s) => s.concentration && s.spellId === spellId);
	if (active) {
		openActiveSpell(popup, active.id);
		return;
	}
	const spell = await getById<ContentSpell>("contentSpells", spellId).catch(() => null);
	if (spell) openSpellDetail(popup, spell, { note: "Concentrating" });
}

/**
 * Lists the conditions the picker offers: every condition except Exhaustion
 * (it has its own capsule), one per name, the 2024 version first. The player's own
 * are always listed, whatever their name, unless they were deleted. The Settings
 * source switches don't apply: conditions are basic rules any character can need
 * in play, whichever books are on, and Settings says so.
 *
 * @param all - Every condition row.
 * @returns Picker rows sorted by name.
 */
export function pickerConditions(all: ContentCondition[]): ContentCondition[] {
	const byName = new Map<string, ContentCondition>();
	const own = all.filter((c) => isOwnEntry(c) && !c.deletedAt);
	for (const c of all) {
		if (isOwnEntry(c)) continue;
		const key = c.name.toLowerCase();
		if (key === "exhaustion") continue;
		const prev = byName.get(key);
		if (!prev || (c.id.startsWith("srd-2024") && !prev.id.startsWith("srd-2024"))) byName.set(key, c);
	}
	return [...byName.values(), ...own].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The Conditions box.
 *
 * @param props.conditions - Every condition content row (names, rules, picker).
 * @returns The box, or nothing before the character loads.
 */
export function ConditionsBox({ conditions }: { conditions: ContentCondition[] }) {
	const t = useTheme();
	const popup = usePopup();
	const state = useCharacterStore((s) => s.activeState);
	const updateConditions = useCharacterStore((s) => s.updateConditions);
	const updateExhaustion = useCharacterStore((s) => s.updateExhaustion);
	if (!state) return null;
	const level = state.exhaustionLevel;

	/**
	 * Asks before removing a condition.
	 *
	 * Side effects: opens a popup; Remove saves the character's conditions.
	 *
	 * @param id - The condition's content id.
	 */
	const offerRemove = (id: string) => {
		const name = conditionName(id, conditions);
		popup.open({
			title: `Remove ${name}?`,
			subtitle: "Condition",
			testID: "condition-remove",
			children: conditions.find((c) => c.id === id)?.deletedAt ? <PopupText>It was deleted from the Compendium, so it can't be added again unless it's put back first. Hold its badge to do that.</PopupText> : undefined,
			actions: [
				{ label: "Cancel", variant: "secondary" },
				{
					label: "Remove",
					onPress: () => {
						const now = useCharacterStore.getState().activeState?.conditions ?? [];
						void updateConditions(removeCondition(now, id));
					},
				},
			],
		});
	};

	return (
		<SubBox label="Conditions" testID="conditions-box">
			<View style={styles.badges}>
				<ConcentrationChip onShowSpell={(id) => void showSpell(popup, id)} />
				<ActiveSpellBadges popup={popup} />
				{state.conditions.length === 0 && !state.activeSpells?.length && !state.combat?.concentration ? (
					<Text testID="conditions-none" style={[styles.none, { color: t.muted }]}>
						No conditions
					</Text>
				) : (
					state.conditions.map((c) => (
						<Chip
							key={c.conditionContentId}
							label={conditionName(c.conditionContentId, conditions)}
							variant="filled"
							size="md"
							onPress={() => offerRemove(c.conditionContentId)}
							onLongPress={() => openCondition(popup, c.conditionContentId)}
							testID={`condition-${conditionKey(c.conditionContentId)}`}
						/>
					))
				)}
				<View style={styles.spacer} />
				<Touchable
					testID="conditions-add"
					accessibilityLabel="Add a condition or active spell"
					onPress={() => openPicker(popup, conditions)}
					style={[styles.add, { borderColor: t.accent, backgroundColor: t.surface }]}
				>
					<Text style={[styles.addText, { color: t.accent }]}>+</Text>
				</Touchable>
			</View>
			<View style={styles.exhaustionHeader}>
				<Text style={[styles.caption, { color: t.muted, fontFamily: t.fontDisplay }]}>Exhaustion</Text>
				<Text testID="exhaustion-level" style={[styles.level, { color: t.ink }]}>
					{level} / {EXHAUSTION_MAX}
				</Text>
			</View>
			<View
				testID="exhaustion"
				accessibilityLabel={`Exhaustion level ${level} of ${EXHAUSTION_MAX}`}
				style={[styles.capsule, { borderColor: t.accent }]}
			>
				{Array.from({ length: EXHAUSTION_MAX }, (_, i) => {
					const segment = i + 1;
					const filled = segment <= level;
					return (
						<Touchable
							key={segment}
							testID={`exhaustion-${segment}`}
							accessibilityLabel={`Set Exhaustion to ${segment === level ? segment - 1 : segment}`}
							onPress={() => void updateExhaustion(segment === level ? segment - 1 : segment)}
							onLongPress={() => explainExhaustion(popup, level)}
							longPressLabel="Explain Exhaustion"
							style={[
								styles.segment,
								{
									backgroundColor: filled ? FIXED_COLORS.exhaustion[i] : t.surface,
									borderLeftColor: t.border,
									borderLeftWidth: i === 0 ? 0 : 1,
								},
							]}
						>
							<View />
						</Touchable>
					);
				})}
			</View>
		</SubBox>
	);
}

/**
 * Opens the picker for the box: every condition not already active, or a spell; picking one adds it.
 *
 * Side effect: adding saves the character's state.
 *
 * @param popup - The popup controller.
 * @param all - Every condition content row.
 */
function openPicker(popup: PopupController, all: ContentCondition[]) {
	const close = popup.open({
		title: "Add a Condition or Spell",
		subtitle: "On this character",
		testID: "condition-picker",
		children: <AddPicker all={all} onPicked={() => close()} />,
	});
}

/** What the picker can add. */
const ADD_KINDS = [
	{ value: "condition" as const, label: "Condition" },
	{ value: "spell" as const, label: "Spell" },
];

/**
 * The picker: conditions first, with a switch to spells.
 *
 * @param props.all - Every condition content row.
 * @param props.onPicked - Called after something is added.
 * @returns The picker.
 */
function AddPicker({ all, onPicked }: { all: ContentCondition[]; onPicked: () => void }) {
	const [kind, setKind] = useState<"condition" | "spell">("condition");
	return (
		<View style={styles.picker}>
			<SegmentedControl options={ADD_KINDS} value={kind} onChange={setKind} grow testID="add-kind" />
			{kind === "condition" ? <ConditionPicker all={all} onPicked={onPicked} /> : <ActiveSpellPicker onStarted={onPicked} />}
		</View>
	);
}

/**
 * The picker's list of conditions.
 *
 * @param props.all - Every condition content row.
 * @param props.onPicked - Called after a condition is added.
 * @returns The list, or a note when no conditions are imported.
 */
function ConditionPicker({ all, onPicked }: { all: ContentCondition[]; onPicked: () => void }) {
	const active = useCharacterStore((s) => s.activeState?.conditions ?? []);
	const updateConditions = useCharacterStore((s) => s.updateConditions);
	const activeKeys = new Set(active.map((c) => conditionKey(c.conditionContentId)));
	const options = pickerConditions(all).filter((c) => !activeKeys.has(conditionKey(c.id)));
	if (options.length === 0) return <PopupText>No more conditions to add.</PopupText>;
	return (
		<View style={styles.pickerList}>
			{options.map((c) => (
				<Chip
					key={c.id}
					// The player's own can have the name of one of the rules', with another text.
					label={isOwnEntry(c) ? `${c.name} · Homebrew` : c.name}
					size="md"
					testID={`condition-pick-${conditionKey(c.id)}`}
					onPress={() => {
						void updateConditions(applyCondition(active, { conditionContentId: c.id }));
						onPicked();
					}}
				/>
			))}
		</View>
	);
}

/**
 * Opens what Exhaustion does at the current level.
 *
 * @param popup - The popup controller.
 * @param level - Current level.
 */
function explainExhaustion(popup: PopupController, level: number) {
	popup.open({
		title: "Exhaustion",
		subtitle: `Level ${level} of ${EXHAUSTION_MAX}`,
		testID: "exhaustion-rules",
		children: (
			<View>
				<PopupText>
					Each level of Exhaustion takes 2 off every d20 Test (attacks, ability checks and saving throws) and 5 feet off your
					Speed. At level 6 you die.
				</PopupText>
				<PopupText>
					{level === 0
						? "You have no Exhaustion."
						: `Right now: −${level * 2} to d20 Tests and −${level * 5} ft Speed. The sheet applies this automatically.`}
				</PopupText>
				<PopupText>A long rest removes one level. Tap a segment to set the level.</PopupText>
			</View>
		),
	});
}

const styles = StyleSheet.create({
	badges: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
	none: { fontFamily: FONTS.bodyItalic, fontSize: 16 },
	spacer: { flex: 1 },
	add: { width: 64, height: 40, borderRadius: 20, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
	addText: { fontSize: 24, lineHeight: 28 },
	exhaustionHeader: { flexDirection: "row", justifyContent: "space-between", marginTop: 12, marginBottom: 4 },
	caption: { fontSize: 13, letterSpacing: 0.5 },
	level: { fontFamily: FONTS.bodyBold, fontSize: 15 },
	capsule: { flexDirection: "row", height: 30, borderRadius: 15, borderWidth: 2, overflow: "hidden" },
	segment: { flex: 1 },
	picker: { gap: 12 },
	pickerList: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
