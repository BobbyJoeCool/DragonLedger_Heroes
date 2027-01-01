/**
 * The combat bar (docs/UI_DESIGN.md, "Character sheet shell → Combat bar";
 * design 31, panel A), shown under the header while ☰ → In combat is on.
 *
 * - Round and initiative (tap the initiative to roll it again).
 * - Action / Bonus / Reaction chips: filled while available, dimmed once used; tap to flip.
 * - Movement left with a bar and −/+ 5 ft.
 * - The concentration chip with ✕.
 * - End turn (resets the actions and movement, adds a round, counts down round
 *   timers and says which conditions ran out) and Leave combat.
 *
 * One row on tablets; two rows on a phone.
 */

import React, { useCallback } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button, Chip, type PopupController } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { useSettingsStore } from "../../store/settingsStore";
import { carriedWeight, carryingLimits, carryingSpeedLimit, carryingStatus } from "../../engine/inventory";
import { initiativeBreakdown, speed } from "../../engine/sheetStats";
import {
	endTurn,
	enterCombat,
	leaveCombat,
	movementLeft,
	setInitiative,
	spendMovement,
	toggleTurnAction,
	type TurnAction,
} from "../../engine/combatTurn";
import { activeSpellName } from "../../engine/activeSpells";
import { numberKeys } from "../../engine/byHand";
import { EMPTY_COMBAT } from "../../engine/vitals";
import { useRoller, type D20Request } from "../rolls/useRoller";
import { PopupText } from "../rolls/RollViews";
import { ConcentrationChip } from "../character/concentration";
import { conditionName } from "../character/ConditionsBox";
import { endedSpellsLog } from "../spells/startSpell";
import type { CharacterState } from "../../types/character";
import { useCharacterContent, useSheetEffects } from "../character/useCharacterContent";

/** Feet moved per −/+ tap. */
const MOVE_STEP = 5;

/** What the combat bar and the ☰ switch need. */
export interface CombatControls {
	/** Rolls initiative and starts combat (round 1). */
	start: () => void;
	/** Rolls initiative again for the current fight. */
	rollInitiative: () => void;
	/** Leaves combat. */
	leave: () => void;
	/** The character's speed in feet (walking, after Exhaustion and the carrying limit); worked out in combat only. */
	speed: number;
	/** Condition names by content id, for End turn's note. */
	conditionName: (id: string) => string;
}

/**
 * Wires the combat actions to the active character: speed and initiative from its content.
 *
 * Side effects (when the actions run): initiative rolls open popups and add Roll history rows;
 * starting, re-rolling and leaving save the character's state.
 *
 * @returns The controls.
 */
export function useCombatControls(): CombatControls {
	const content = useCharacterContent();
	const resolved = useSheetEffects(content.classes, content.background);
	const roller = useRoller();
	const state = useCharacterStore((s) => s.activeState);
	const scores = useCharacterStore((s) => s.effectiveScores);
	const settings = useSettingsStore((s) => s.settings);

	let feet = content.race?.speed ?? 30;
	// Speed only matters for the bar, which shows in combat.
	if (state?.inCombat && scores && resolved) {
		const load = carriedWeight(state.inventory, content.items, settings?.trackCoinWeight ? state.money : undefined);
		const carrying = carryingStatus(load, carryingLimits(scores.STR, content.race?.size, resolved.byHand));
		const equipped = state.inventory.flatMap((e) => (e.equipped && content.items[e.itemContentId]) || []);
		feet = speed(content.race?.speed ?? 30, resolved, state.exhaustionLevel, carryingSpeedLimit(carrying, settings?.overCapacityRule ?? true), equipped).walk;
	}

	/**
	 * Rolls initiative and hands the total to `apply`.
	 *
	 * Side effects: opens the roll popup and adds a Roll history row.
	 *
	 * @param apply - Builds the new state from the current one and the total.
	 */
	const roll = useCallback(
		(apply: (total: number) => void) => {
			const s = useCharacterStore.getState();
			if (!s.effectiveScores || !resolved) return;
			const init = initiativeBreakdown(s.effectiveScores, resolved);
			const req: D20Request = {
				title: "Initiative",
				kindLabel: "Initiative",
				bonusLabel: "Initiative bonus",
				kind: "initiative",
				parts: init.parts,
				number: { key: numberKeys.initiative, name: "Initiative", value: init.total, worked: init.worked, signed: true },
				rollType: "initiative",
				testID: "combat-initiative-roll",
				onResult: (r) => apply(r.total),
				onChange: (r) => void update((s) => setInitiative(s, r.total)),
			};
			roller.fastRoll(req);
		},
		[resolved, roller],
	);

	const start = useCallback(
		() =>
			roll((total) => void update((s) => enterCombat(s, total))),
		[roll],
	);
	const rollInitiative = useCallback(
		() =>
			roll((total) => void update((s) => setInitiative(s, total))),
		[roll],
	);
	const leave = useCallback(() => void update(leaveCombat), []);

	return { start, rollInitiative, leave, speed: feet, conditionName: (id) => conditionName(id, content.conditions) };
}

/** The bar's saves, one after another, so quick taps each build on the last. */
let queue: Promise<void> = Promise.resolve();

/** Builds the Roll history entry that is saved with a state, as the character store's saveState takes it. */
type StateLog = NonNullable<Parameters<ReturnType<typeof useCharacterStore.getState>["saveState"]>[1]>;

/**
 * Saves a change built from the state as the previous change left it.
 *
 * Side effect: saves the character's state (after any save still running), and its Roll history entry with it.
 *
 * @param change - Builds the new state.
 * @param logOf - Gives what builds the change's Roll history entry, once the change is made; undefined for none.
 * @returns Resolves with the new state (null with no character).
 * @throws When the save fails (nothing is changed).
 */
function update(change: (state: CharacterState) => CharacterState, logOf?: () => StateLog | undefined): Promise<CharacterState | null> {
	const run = queue.then(async () => {
		const s = useCharacterStore.getState();
		if (!s.activeState) return null;
		const next = change(s.activeState);
		await (logOf ? s.saveState(next, logOf()) : s.saveState(next));
		return next;
	});
	queue = run.then(
		() => undefined,
		() => undefined,
	);
	return run;
}

/**
 * The combat bar.
 *
 * Side effects: the chips, movement, End turn and Leave combat save the character's state;
 * End turn may open a popup naming conditions and spells that ran out.
 *
 * @param props.controls - From {@link useCombatControls}.
 * @param props.compact - Two rows (phone).
 * @param props.popup - The popup controller.
 * @returns The bar, or nothing out of combat.
 */
export function CombatBar({ controls, compact, popup }: { controls: CombatControls; compact: boolean; popup: PopupController }) {
	const t = useTheme();
	const inCombat = useCharacterStore((s) => s.activeState?.inCombat ?? false);
	const combat = useCharacterStore((s) => s.activeState?.combat ?? EMPTY_COMBAT);
	const left = useCharacterStore((s) => (s.activeState ? movementLeft(s.activeState, controls.speed) : 0));
	if (!inCombat) return null;

	/**
	 * Ends the turn and names any conditions and spells that ran out.
	 *
	 * Side effects: saves the character's state; spells that ran out add a Roll history row,
	 * so they can be brought back; may open a popup.
	 *
	 * @returns Resolves once saved.
	 */
	const finishTurn = async () => {
		let expired: string[] = [];
		let spells: string[] = [];
		let log: StateLog | undefined;
		const state = await update(
			(s) => {
				const r = endTurn(s);
				expired = r.expired.map(controls.conditionName);
				spells = r.endedSpells.map(activeSpellName);
				if (spells.length) log = endedSpellsLog(s, r.endedSpells);
				return r.state;
			},
			() => log,
		);
		if (state && expired.length + spells.length) {
			popup.open({
				title: `Round ${state.combat.round}`,
				subtitle: !spells.length ? "Conditions ended" : !expired.length ? "Spells ended" : "Conditions and spells ended",
				testID: "combat-expired",
				children: <PopupText>{[...expired, ...spells].join(", ")} ended.</PopupText>,
				actions: [{ label: "OK" }],
			});
		}
	};

	/**
	 * One action chip.
	 *
	 * @param key - Which action.
	 * @param label - Its name.
	 * @returns The chip.
	 */
	const action = (key: TurnAction, label: string) => (
		<Chip
			key={key}
			label={label}
			size="md"
			variant={combat[key] ? "muted" : "filled"}
			onPress={() => void update((s) => toggleTurnAction(s, key))}
			testID={`combat-${label.toLowerCase()}`}
		/>
	);

	const round = (
		<View style={styles.round}>
			<Text testID="combat-round" style={[styles.roundText, { color: t.surface, fontFamily: t.fontDisplay }]}>
				Round {combat.round}
			</Text>
			<Touchable onPress={controls.rollInitiative} accessibilityLabel={combat.initiative === null ? "Roll initiative" : `Initiative ${combat.initiative}, roll again`} testID="combat-initiative">
				<Text style={[styles.small, { color: t.surface }]}>{combat.initiative === null ? "roll initiative" : `your turn · init ${combat.initiative}`}</Text>
			</Touchable>
		</View>
	);
	const actions = (
		<View style={styles.actions}>
			{action("actionUsed", "Action")}
			{action("bonusUsed", "Bonus")}
			{action("reactionUsed", "Reaction")}
		</View>
	);
	const pct = controls.speed > 0 ? left / controls.speed : 0;
	const movement = (
		<View style={styles.movement} testID="combat-movement" accessibilityLabel={`Movement ${left} of ${controls.speed} feet left`}>
			<Chip label="−" size="sm" variant="outline" onPress={() => void update((s) => spendMovement(s, MOVE_STEP, controls.speed))} testID="combat-move-minus" />
			<View style={styles.grow}>
				<View style={styles.moveLabels}>
					<Text style={[styles.small, { color: t.surface }]}>Movement</Text>
					<Text testID="combat-movement-left" style={[styles.small, { color: t.surface }]}>
						{left} / {controls.speed} ft
					</Text>
				</View>
				<View style={[styles.track, { backgroundColor: t.border }]}>
					<View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: t.surface }]} />
				</View>
			</View>
			<Chip label="+" size="sm" variant="outline" onPress={() => void update((s) => spendMovement(s, -MOVE_STEP, controls.speed))} testID="combat-move-plus" />
		</View>
	);
	const endButton = <Button label="End turn" size="sm" onPress={() => void finishTurn()} testID="combat-end-turn" />;
	const leaveButton = <Button label="Leave combat" size="sm" variant="secondary" onPress={controls.leave} testID="combat-leave" />;

	return (
		<View style={[styles.bar, { backgroundColor: t.chrome, borderBottomColor: t.border }]} testID="combat-bar">
			{compact ? (
				<>
					<View style={styles.row}>
						{round}
						{actions}
						<View style={styles.end}>{endButton}</View>
					</View>
					<View style={styles.row}>
						{movement}
						<ConcentrationChip />
						{leaveButton}
					</View>
				</>
			) : (
				<View style={styles.row}>
					{round}
					{actions}
					{movement}
					<ConcentrationChip />
					<View style={styles.end}>{endButton}</View>
					{leaveButton}
				</View>
			)}
		</View>
	);
}

const styles = StyleSheet.create({
	bar: { paddingHorizontal: 12, paddingVertical: 8, gap: 8, borderBottomWidth: StyleSheet.hairlineWidth },
	row: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
	round: { minWidth: 80 },
	roundText: { fontSize: 18 },
	small: { fontFamily: FONTS.body, fontSize: 13 },
	actions: { flexDirection: "row", gap: 6 },
	movement: { flexDirection: "row", alignItems: "center", gap: 6, flexGrow: 1, flexShrink: 1, minWidth: 160, maxWidth: 260 },
	grow: { flex: 1 },
	moveLabels: { flexDirection: "row", justifyContent: "space-between" },
	track: { height: 6, borderRadius: 3, overflow: "hidden" },
	fill: { height: 6, borderRadius: 3 },
	end: { marginLeft: "auto" },
});
