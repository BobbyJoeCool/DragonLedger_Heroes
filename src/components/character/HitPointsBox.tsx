/**
 * The Character pane's Hit Points box (docs/UI_DESIGN.md, "Character pane"
 * and "HP, rests, combat and dice"): the HP capsule with Temp HP on the box
 * edge, and one hit dice bar per die size.
 *
 * - Tap HP: the Hit points popup (Damage | Heal | Temp HP, amount, damage type, preview, Apply).
 * - Long press HP: the maximum HP breakdown, recent HP changes and a max override.
 * - Tap a hit die: spend one, roll it plus Constitution and heal.
 * - Long press a hit die: choose how many to spend.
 * - At 0 HP the box becomes the death-save tracker (successes, failures, Roll death save);
 *   Stable and Dead have their own states, and Dead offers Revive.
 * - Damage while concentrating opens the Concentration check.
 */

import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { SubBox, Stepper, SegmentedControl, Chip, Button, Switch, usePopup, type PopupController } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FIXED_COLORS, FONTS } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import * as charDb from "../../db/characterDb";
import { abilityModifier } from "../../engine/abilities";
import { rollDie } from "../../engine/dice";
import { DAMAGE_TYPES, adjustForDamageType, applyHpChange, effectiveMaxHp, levelHp, type HpChangeMode } from "../../engine/hp";
import { featureParts, hitDicePools, spendHitDice, type HitDicePool } from "../../engine/sheetStats";
import { openSource } from "../notes/sourcePopups";
import type { BonusPart } from "../../engine/rolls";
import { describeAdvantage, exhaustionParts, rollBonusDice, rollD20Test, type BonusPart as RollPart } from "../../engine/rolls";
import { applyDeathSaveRoll, isDead, isStable, revive, takeDamage, type DeathSaveResult } from "../../engine/vitals";
import type { RollHistoryEntry } from "../../types/character";
import type { ContentClass } from "../../types/content";
import { BonusDiceLines, BreakdownTable, DieFace, PopupText } from "../rolls/RollViews";
import { autoNow, ownAdvantage, ownDice } from "../rolls/useRoller";
import { numberKeys } from "../../engine/byHand";
import { ByHand, HandMark, handWords, type HandNumber } from "./numberByHand";
import { openConcentrationCheck } from "./concentration";
import { recordStateChange } from "./stateHistory";

/**
 * Reads the active character's maximum HP (the override when set).
 *
 * @returns Maximum HP.
 */
function useMaxHp(): number {
	const computed = useCharacterStore((s) => s.computedMaxHp);
	const override = useCharacterStore((s) => s.activeState?.maxHpOverride ?? null);
	return effectiveMaxHp(computed, override);
}

/**
 * The Hit Points box.
 *
 * @param props.classes - Class content rows by id (for hit dice sizes and names).
 * @returns The box, or nothing before the character loads.
 */
export function HitPointsBox({ classes }: { classes: Record<string, ContentClass> }) {
	const t = useTheme();
	const popup = usePopup();
	const state = useCharacterStore((s) => s.activeState);
	const charClasses = useCharacterStore((s) => s.activeClasses);
	const maxHp = useMaxHp();
	if (!state) return null;

	const pools = hitDicePools(charClasses, classes, state.hitDiceUsed, state.numberOverrides);
	const pct = Math.max(0, Math.min(1, state.currentHp / maxHp));
	const down = state.currentHp === 0;
	const status = isDead(state) ? "Dead" : isStable(state) ? "Stable" : "Unconscious";

	return (
		<SubBox
			label="Hit Points"
			testID="hp-box"
			topRight={
				<Text testID="hp-temp" style={[styles.temp, { color: t.muted }]}>
					Temp <Text style={[styles.tempValue, { color: t.ink }]}>{state.tempHp}</Text>
				</Text>
			}
		>
			<Touchable
				testID="hp-capsule"
				accessibilityLabel={`Hit points ${state.currentHp} of ${maxHp}${handWords(state.maxHpOverride)}${state.tempHp ? `, ${state.tempHp} temporary` : ""}`}
				accessibilityHint="Opens damage and healing"
				longPressLabel="Show maximum HP"
				onPress={() => openHpChange(popup, classes)}
				onLongPress={() => openMaxHp(popup, classes)}
				style={[styles.capsule, { borderColor: FIXED_COLORS.hpEdge, backgroundColor: t.surface }]}
			>
				<View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: FIXED_COLORS.hp }]} />
				<Text style={[styles.capsuleText, { fontFamily: t.fontDisplay }, down && { color: t.danger, textShadowRadius: 0 }]}>
					{state.currentHp} / {maxHp}
					<HandMark worked={state.maxHpOverride} />
					{down ? ` · ${status}` : ""}
				</Text>
			</Touchable>
			{down ? (
				<DeathSaves popup={popup} />
			) : (
				pools.map((pool) => <HitDiceRow key={pool.die} pool={pool} popup={popup} classes={classes} />)
			)}
		</SubBox>
	);
}

/**
 * The death-save tracker shown at 0 HP: three success and three failure marks, then Roll death
 * save while dying, "Stable" once stable, or "Dead" with Revive.
 *
 * Side effects: Roll death save and Revive save the character's state and add Roll history rows.
 *
 * @param props.popup - The popup controller.
 * @returns The tracker, or nothing before the character loads.
 */
function DeathSaves({ popup }: { popup: PopupController }) {
	const t = useTheme();
	const state = useCharacterStore((s) => s.activeState);
	if (!state) return null;
	const dead = isDead(state);
	const stable = isStable(state);
	/**
	 * One row of three marks.
	 *
	 * @param label - "Successes" or "Failures".
	 * @param count - How many are marked.
	 * @param color - The marked fill.
	 * @param glyph - Shown in a marked circle.
	 * @param id - Test id prefix.
	 * @returns The row.
	 */
	const marks = (label: string, count: number, color: string, glyph: string, id: string) => (
		<View style={styles.marksRow} testID={id} accessibilityLabel={`${label} ${count} of 3`}>
			<Text style={[styles.marksLabel, { color: t.muted, fontFamily: t.fontDisplay }]}>{label}</Text>
			{[0, 1, 2].map((i) => (
				<View key={i} style={[styles.mark, { borderColor: color, backgroundColor: i < count ? color : "transparent" }]}>
					{i < count ? <Text style={styles.markGlyph}>{glyph}</Text> : null}
				</View>
			))}
		</View>
	);
	return (
		<View style={styles.deathSaves} testID="death-saves">
			{marks("Successes", state.deathSaveSuccesses, t.success, "✓", "death-save-successes")}
			{marks("Failures", state.deathSaveFailures, t.danger, "✕", "death-save-failures")}
			{dead ? (
				<>
					<Text testID="death-save-status" style={[styles.deathStatus, { color: t.danger, fontFamily: t.fontDisplay }]}>
						Dead
					</Text>
					<Button label="Revive (1 HP)" variant="secondary" onPress={() => reviveCharacter()} testID="death-save-revive" />
				</>
			) : stable ? (
				<Text testID="death-save-status" style={[styles.deathStatus, { color: t.ink, fontFamily: t.fontDisplay }]}>
					Stable
				</Text>
			) : (
				<Button label="Roll death save" onPress={() => rollDeathSave(popup)} testID="death-save-roll" />
			)}
			<Text style={[styles.note, { color: t.muted }]}>
				{dead
					? "Three failures. Revive is for a raise-dead ruling."
					: stable
						? "Stable: no more death saves. Healing brings you back; damage starts the saves again."
						: "Natural 20: back up with 1 HP. Natural 1: two failures. Any healing ends this and clears the marks."}
			</Text>
		</View>
	);
}

/**
 * Rolls a death save (with bonuses to all saves, dice such as Bless, the Exhaustion penalty and Advantage that always counts) and shows the result.
 *
 * Side effects: saves the character's state, adds a Roll history row, opens a popup.
 *
 * @param popup - The popup controller.
 */
function rollDeathSave(popup: PopupController) {
	const store = useCharacterStore.getState();
	const state = store.activeState;
	if (!state) return;
	const parts: RollPart[] = [];
	const effects = store.resolvedEffects;
	if (effects) parts.push(...featureParts(effects, ["flat:savingThrowAll"], effects.flatBonuses.savingThrowAll));
	parts.push(...exhaustionParts(state.exhaustionLevel), ...rollBonusDice(ownDice("save")));
	const sources = autoNow() ? ownAdvantage({ kind: "deathSave" }).always : [];
	const roll = rollD20Test(parts, null, sources);
	const { natural, total } = roll;
	const reason = describeAdvantage(sources);
	const { state: next, result } = applyDeathSaveRoll(state, natural, total);
	void store.saveState(next);
	const words: Record<DeathSaveResult, string> = {
		revived: "Natural 20! Back up with 1 HP.",
		success: "Success.",
		stable: "Third success: Stable.",
		failure: natural === 1 ? "Natural 1: two failures." : "Failure.",
		dead: "Third failure: dead.",
	};
	void recordStateChange(
		{
			rollType: "deathSave",
			label: `Death save: ${result}`,
			components: [{ label: "d20", formula: roll.dice.length > 1 ? "2d20" : "1d20", rolls: roll.dice, subtotal: natural }],
			grandTotal: total,
			advantageState: roll.advantage,
			rawD20Rolls: roll.dice,
			modifiers: parts.length ? parts : null,
			context: { result },
		},
		state,
		next,
	);
	popup.open({
		title: "Death save",
		subtitle: `${next.deathSaveSuccesses} successes · ${next.deathSaveFailures} failures`,
		testID: "death-save-result",
		children: (
			<View style={styles.result}>
				{reason ? <PopupText testID="death-save-reason">{reason}</PopupText> : null}
				<View style={styles.dice}>
					{roll.dice.map((d, i) => (
						<DieFace key={i} value={d} struck={roll.dice.length > 1 && i !== roll.keptIndex} testID={`death-save-die-${i}`} />
					))}
				</View>
				<Text testID="death-save-total" style={[styles.bigTotal]}>
					{total}
				</Text>
				<BonusDiceLines parts={parts} testID="death-save-bonus-dice" />
				<PopupText testID="death-save-outcome">{words[result]}</PopupText>
			</View>
		),
		actions: [{ label: "Done", variant: "secondary" }],
	});
}

/**
 * Brings the character back with 1 HP (a raise-dead ruling).
 *
 * Side effects: saves the character's state and adds a Roll history row.
 */
function reviveCharacter() {
	const store = useCharacterStore.getState();
	const state = store.activeState;
	if (!state) return;
	const next = revive(state);
	void store.saveState(next);
	void recordStateChange(
		{ rollType: "hp", label: "Revived with 1 HP", components: [], grandTotal: 1, advantageState: null, rawD20Rolls: null, modifiers: null },
		state,
		next,
	);
}

/**
 * One hit dice row: the die outline and its blue bar.
 *
 * @param props.pool - The die size's pool.
 * @param props.popup - The popup controller.
 * @param props.classes - Class content rows by id.
 * @returns The row.
 */
function HitDiceRow({ pool, popup, classes }: { pool: HitDicePool; popup: PopupController; classes: Record<string, ContentClass> }) {
	const t = useTheme();
	const pct = pool.total ? pool.remaining / pool.total : 0;
	return (
		<View style={styles.diceRow}>
			<Touchable
				testID={`hit-die-${pool.die}`}
				accessibilityLabel={`Hit die ${pool.total}${pool.die}${handWords(pool.worked)}, ${pool.remaining} left`}
				accessibilityHint={pool.remaining ? "Spends one hit die and heals" : undefined}
				longPressLabel="Choose how many to spend"
				onPress={pool.remaining ? () => spendAndShow(popup, pool.die, 1, classes) : undefined}
				onLongPress={() => openSpendHitDice(popup, pool.die, classes)}
				style={[styles.dieOutline, { borderColor: t.accent }]}
			>
				<Text style={[styles.dieLabel, { color: t.ink }]}>
					{pool.total}
					{pool.die}
					<HandMark worked={pool.worked} size={11} />
				</Text>
			</Touchable>
			<View style={styles.barColumn}>
				<Text style={[styles.barCaption, { color: t.muted, fontFamily: t.fontDisplay }]}>
					Hit Dice · {pool.classNames.join(", ")}
				</Text>
				<View
					testID={`hit-dice-bar-${pool.die}`}
					accessibilityLabel={`${pool.remaining} of ${pool.total} hit dice left`}
					style={[styles.bar, { borderColor: FIXED_COLORS.hitDiceEdge, backgroundColor: t.surface }]}
				>
					<View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: FIXED_COLORS.hitDice }]} />
					<Text style={styles.barText}>
						{pool.remaining} / {pool.total} left
					</Text>
				</View>
			</View>
		</View>
	);
}

/**
 * Finds a hit dice pool by die for the active character, read fresh from the store.
 *
 * @param die - "d10".
 * @param classes - Class content rows by id.
 * @returns The pool, or null.
 */
function currentPool(die: string, classes: Record<string, ContentClass>): HitDicePool | null {
	const s = useCharacterStore.getState();
	if (!s.activeState) return null;
	return hitDicePools(s.activeClasses, classes, s.activeState.hitDiceUsed, s.activeState.numberOverrides).find((p) => p.die === die) ?? null;
}

/**
 * Spends hit dice, heals, saves, logs the roll and shows the result card.
 *
 * Side effects: saves character state, inserts a Roll history row, opens a popup.
 *
 * @param popup - The popup controller.
 * @param die - The die size ("d10").
 * @param count - How many to spend.
 * @param classes - Class content rows by id.
 */
function spendAndShow(popup: PopupController, die: string, count: number, classes: Record<string, ContentClass>) {
	const store = useCharacterStore.getState();
	const state = store.activeState;
	const scores = store.effectiveScores;
	const pool = currentPool(die, classes);
	if (!state || !scores || !pool || pool.remaining === 0) return;
	const con = abilityModifier(scores.CON);
	const spend = spendHitDice(pool, count, con, state.hitDiceUsed, rollDie);
	const maxHp = effectiveMaxHp(store.computedMaxHp, state.maxHpOverride);
	const currentHp = Math.min(maxHp, state.currentHp + spend.healed);
	const next = { ...state, currentHp, hitDiceUsed: spend.used };
	void store.saveState(next);
	void recordStateChange(
		{
			rollType: "hitDie",
			label: `Hit dice (${spend.rolls.length}${die})`,
			components: [{ label: "Hit dice", formula: `${spend.rolls.length}${die}`, rolls: spend.rolls, subtotal: spend.rolls.reduce((a, b) => a + b, 0) }],
			grandTotal: spend.healed,
			advantageState: null,
			rawD20Rolls: null,
			// Constitution counts once per die; log the total so Roll history adds up.
			modifiers: con ? [{ label: `Constitution (${con > 0 ? "+" : ""}${con} × ${spend.rolls.length} dice)`, amount: con * spend.rolls.length }] : null,
			context: { before: { currentHp: state.currentHp }, after: { currentHp } },
		},
		state,
		next,
	);
	const left = pool.remaining - spend.rolls.length;
	const conText = con === 0 ? "" : ` ${con > 0 ? "+" : "−"} ${Math.abs(con * spend.rolls.length)}`;
	popup.open({
		title: "Hit Dice",
		subtitle: "Healed",
		testID: "hit-dice-result",
		children: (
			<View style={styles.result}>
				<Text style={[styles.formula]}>{`${spend.rolls.length}${die}${conText}`}</Text>
				<View style={styles.diceFaces}>
					{spend.rolls.map((r, i) => (
						<DieFace key={i} value={r} />
					))}
				</View>
				<HealTotal amount={spend.healed} />
				<Text testID="hit-dice-result-summary" style={styles.formula}>
					({spend.rolls.join(" + ")}){conText} → HP {currentHp} / {maxHp}, {left} hit {left === 1 ? "die" : "dice"} left
				</Text>
			</View>
		),
		actions: [{ label: "Done", variant: "secondary" }],
	});
}

/**
 * The big "+14" on the hit dice result card.
 *
 * @param props.amount - HP regained.
 * @returns The total.
 */
function HealTotal({ amount }: { amount: number }) {
	const t = useTheme();
	return (
		<Text testID="hit-dice-result-total" style={[styles.bigTotal, { color: t.accent, fontFamily: t.fontDisplay }]}>
			+{amount}
		</Text>
	);
}

/**
 * How many hit dice of a size there are, as a number that can be set by hand.
 *
 * @param pool - The pool.
 * @returns The number.
 */
function hitDiceNumber(pool: HitDicePool): HandNumber {
	return { key: numberKeys.hitDice(pool.die), name: `Number of ${pool.die} hit dice`, value: pool.total, worked: pool.worked };
}

/**
 * Opens Spend hit dice: a count stepper, what will be rolled, Cancel and Roll & heal.
 *
 * @param popup - The popup controller.
 * @param die - The die size.
 * @param classes - Class content rows by id.
 */
function openSpendHitDice(popup: PopupController, die: string, classes: Record<string, ContentClass>) {
	const pool = currentPool(die, classes);
	if (!pool) return;
	if (pool.remaining === 0) {
		popup.open({
			title: "Hit Dice",
			subtitle: `${pool.classNames.join(", ")} · none left`,
			testID: "spend-hit-dice",
			children: (
				<View>
					<PopupText>
						Spend hit dice on a short rest to heal: each die plus your Constitution modifier. A long rest gives them back.
					</PopupText>
					<ByHand popup={popup} number={hitDiceNumber(pool)} label="Set how many by hand" />
				</View>
			),
		});
		return;
	}
	let count = 1;
	const close = popup.open({
		title: "Spend Hit Dice",
		subtitle: `${pool.classNames.join(", ")} · ${pool.remaining} of ${pool.total} left`,
		testID: "spend-hit-dice",
		children: (
			<View>
				<SpendCount pool={pool} onChange={(n) => (count = n)} />
				<ByHand popup={popup} number={hitDiceNumber(pool)} label="Set how many by hand" />
			</View>
		),
		actions: [
			{ label: "Cancel", variant: "secondary" },
			{
				label: "Roll & heal",
				closes: false,
				onPress: () => {
					close();
					spendAndShow(popup, die, count, classes);
				},
			},
		],
	});
}

/**
 * The count stepper inside Spend hit dice.
 *
 * @param props.pool - The pool spent from.
 * @param props.onChange - Called with the chosen count.
 * @returns The stepper and the "Rolls 2d10 + 4" line.
 */
function SpendCount({ pool, onChange }: { pool: HitDicePool; onChange: (n: number) => void }) {
	const t = useTheme();
	const [count, setCount] = useState(1);
	const scores = useCharacterStore((s) => s.effectiveScores);
	const con = scores ? abilityModifier(scores.CON) : 0;
	const total = con * count;
	return (
		<View style={styles.result}>
			<Stepper
				value={count}
				min={1}
				max={pool.remaining}
				onChange={(n) => {
					setCount(n);
					onChange(n);
				}}
				accessibilityLabel="Hit dice to spend"
				testID="spend-hit-dice-count"
			/>
			<Text style={[styles.formula, { color: t.muted }]}>
				Rolls {count}
				{pool.die}
				{total === 0 ? "" : ` ${total > 0 ? "+" : "−"} ${Math.abs(total)}`} (Constitution {con >= 0 ? "+" : "−"}
				{Math.abs(con)} per die)
			</Text>
		</View>
	);
}

/**
 * Opens the Hit points popup.
 *
 * @param popup - The popup controller.
 * @param classes - Class content rows by id (for the Concentration check).
 */
function openHpChange(popup: PopupController, classes: Record<string, ContentClass>) {
	const close = popup.open({
		title: "Hit Points",
		subtitle: "Damage, heal or temp HP",
		testID: "hp-change",
		children: <HpChangePanel popup={popup} classes={classes} onDone={() => close()} />,
	});
}

/**
 * The Hit points popup's body: mode, amount, damage type, preview and Apply.
 *
 * Side effects (on Apply): saves character state and inserts a Roll history row; damage while
 * concentrating opens the Concentration check.
 *
 * @param props.popup - The popup controller (for the Concentration check).
 * @param props.classes - Class content rows by id (for the Concentration check's CON save).
 * @param props.onDone - Closes the popup after Apply.
 * @returns The panel.
 */
function HpChangePanel({ popup, classes, onDone }: { popup: PopupController; classes: Record<string, ContentClass>; onDone: () => void }) {
	const t = useTheme();
	const state = useCharacterStore((s) => s.activeState);
	const resolved = useCharacterStore((s) => s.resolvedEffects);
	const saveState = useCharacterStore((s) => s.saveState);
	const maxHp = useMaxHp();
	const [mode, setMode] = useState<HpChangeMode>("damage");
	const [amount, setAmount] = useState(0);
	const [damageType, setDamageType] = useState<string | null>(null);
	const [crit, setCrit] = useState(false);
	if (!state) return null;

	const dead = isDead(state);
	const adjusted =
		mode === "damage" ? adjustForDamageType(amount, damageType, resolved?.damageResistances ?? {}) : { amount, note: null };
	const after = applyHpChange(state, mode, adjusted.amount, maxHp);
	const damage = mode === "damage" ? takeDamage(state, adjusted.amount, maxHp, crit) : null;
	const maxFor: Record<HpChangeMode, number> = {
		damage: state.currentHp + state.tempHp,
		heal: Math.max(0, maxHp - state.currentHp),
		temp: maxHp,
	};
	const preview =
		mode === "temp"
			? `Temp ${state.tempHp} → ${after.tempHp}`
			: `${state.currentHp}${state.tempHp && mode === "damage" ? ` (+${state.tempHp} temp)` : ""} → ${after.currentHp}${
					after.tempHp && mode === "damage" ? ` (+${after.tempHp} temp)` : ""
				}`;
	/** What damage does beyond HP: death-save failures, death, a concentration check. */
	const consequence = damage
		? damage.died
			? "This kills the character."
			: damage.failuresAdded
				? `Adds ${damage.failuresAdded} death save failure${damage.failuresAdded === 1 ? "" : "s"}.`
				: damage.droppedToZero
					? "Drops to 0 HP: Unconscious, death saves start."
					: damage.concentrationDc
						? `Concentration check: DC ${damage.concentrationDc}.`
						: null
		: null;

	/**
	 * Applies the change, logs it, and (once the save finishes) opens the Concentration check when
	 * damage calls for one.
	 *
	 * @returns Resolves after the save and any popup opens.
	 *
	 * Side effects: saves the character's state, adds a Roll history row, may open a popup.
	 */
	const apply = async () => {
		const next = damage ? damage.state : { ...state, currentHp: after.currentHp, tempHp: after.tempHp };
		const saved = saveState(next);
		const label =
			mode === "damage"
				? `Took ${adjusted.amount}${damageType ? ` ${damageType}` : ""} damage${crit && state.currentHp === 0 ? " (critical)" : ""}`
				: mode === "heal"
					? `Healed ${amount}`
					: `Temp HP set to ${amount}`;
		void recordStateChange(
			{
				rollType: "hp",
				label,
				components: [],
				grandTotal: mode === "damage" ? -adjusted.amount : amount,
				advantageState: null,
				rawD20Rolls: null,
				modifiers: null,
				context: {
					mode,
					amount,
					damageType,
					note: adjusted.note,
					before: { currentHp: state.currentHp, tempHp: state.tempHp },
					after: { currentHp: next.currentHp, tempHp: next.tempHp },
					died: damage?.died ?? false,
					failuresAdded: damage?.failuresAdded ?? 0,
				},
			},
			state,
			next,
		);
		onDone();
		// The check's handlers read the saved state, so wait for the damage to be saved first.
		await saved;
		if (damage?.concentrationDc) openConcentrationCheck(popup, damage.concentrationDc, adjusted.amount, classes);
	};

	return (
		<View style={styles.panel}>
			<SegmentedControl<HpChangeMode>
				options={[
					{ value: "damage", label: "Damage" },
					{ value: "heal", label: "Heal" },
					{ value: "temp", label: "Temp HP" },
				]}
				value={mode}
				onChange={(m) => {
					setMode(m);
					setAmount(0);
				}}
				grow
				testID="hp-mode"
			/>
			<Stepper value={amount} min={0} max={9999} onChange={setAmount} accessibilityLabel="Amount" testID="hp-amount" />
			<View style={styles.quick}>
				{[1, 5, 10].map((n) => (
					<Chip key={n} label={`+${n}`} size="md" onPress={() => setAmount((a) => a + n)} testID={`hp-add-${n}`} />
				))}
				<Chip label="Max" size="md" onPress={() => setAmount(maxFor[mode])} testID="hp-add-max" />
			</View>
			{mode === "damage" ? (
				<View style={styles.types} testID="hp-damage-types">
					{DAMAGE_TYPES.map((d) => (
						<Chip
							key={d}
							label={d}
							variant={damageType === d ? "filled" : "outline"}
							onPress={() => setDamageType(damageType === d ? null : d)}
							testID={`hp-type-${d}`}
						/>
					))}
				</View>
			) : null}
			{mode === "damage" && state.currentHp === 0 && !dead ? (
				<View style={styles.critRow}>
					<Text style={[styles.note, { color: t.ink }]}>Critical hit (two failures)</Text>
					<Switch value={crit} onValueChange={setCrit} accessibilityLabel="Critical hit" testID="hp-crit" />
				</View>
			) : null}
			{adjusted.note ? (
				<Text testID="hp-resistance-note" style={[styles.note, { color: t.muted }]}>
					{adjusted.note}
				</Text>
			) : null}
			<Text testID="hp-preview" style={[styles.preview, { color: t.ink, fontFamily: t.fontDisplay }]}>
				{preview}
			</Text>
			{consequence ? (
				<Text testID="hp-consequence" style={[styles.note, { color: t.danger, textAlign: "center" }]}>
					{consequence}
				</Text>
			) : null}
			{dead ? (
				<Text testID="hp-dead-note" style={[styles.note, { color: t.muted, textAlign: "center" }]}>
					The character is dead. Use Revive in the Hit Points box for a raise-dead ruling.
				</Text>
			) : null}
			<Button label="Apply" onPress={apply} disabled={dead || (amount === 0 && mode !== "temp")} testID="hp-apply" />
		</View>
	);
}

/**
 * Opens the maximum HP popup: breakdown, recent HP changes and the override.
 *
 * @param popup - The popup controller.
 * @param classes - Class content rows by id (for class names in the breakdown).
 */
function openMaxHp(popup: PopupController, classes: Record<string, ContentClass>) {
	popup.open({
		title: "Hit Point Maximum",
		subtitle: "Where it comes from",
		testID: "hp-max",
		children: <MaxHpPanel classes={classes} />,
	});
}

/**
 * The maximum HP popup's body.
 *
 * Side effects: reads Roll history; Set and Clear save the override.
 *
 * @param props.classes - Class content rows by id.
 * @returns The panel.
 */
function MaxHpPanel({ classes }: { classes: Record<string, ContentClass> }) {
	const t = useTheme();
	const state = useCharacterStore((s) => s.activeState);
	const characterId = useCharacterStore((s) => s.activeCharacterId);
	const rolls = useCharacterStore((s) => s.activeHpRolls);
	const resolved = useCharacterStore((s) => s.resolvedEffects);
	const scores = useCharacterStore((s) => s.effectiveScores);
	const computed = useCharacterStore((s) => s.computedMaxHp);
	const saveState = useCharacterStore((s) => s.saveState);
	const popup = usePopup();
	const [recent, setRecent] = useState<RollHistoryEntry[]>([]);
	const [override, setOverride] = useState(state?.maxHpOverride ?? computed);

	useEffect(() => {
		if (!characterId) return;
		charDb
			.getRollHistory(characterId, 100)
			.then((rows) => setRecent(rows.filter((r) => r.rollType === "hp").slice(0, 5)))
			.catch(() => setRecent([]));
	}, [characterId]);
	if (!state) return null;

	// Every level counts the current Constitution modifier (engine/hp maxHp).
	const conMod = scores ? abilityModifier(scores.CON) : 0;
	const parts: BonusPart[] = [...rolls]
		.sort((a, b) => a.characterLevel - b.characterLevel)
		.map((r) => ({
			label: `Level ${r.characterLevel} (${classes[r.classId]?.name ?? r.classId}, ${r.method}${conMod ? `, CON ${conMod > 0 ? "+" : "−"}${Math.abs(conMod)}` : ""})`,
			amount: levelHp(r.rollValue, conMod),
		}));
	if (resolved) parts.push(...featureParts(resolved, ["flat:maxHp"], resolved.flatBonuses.maxHp));

	return (
		<View>
			<BreakdownTable parts={parts} totalLabel="Maximum HP" total={computed} unsigned onSource={(s) => openSource(popup, s)} testID="hp-max-breakdown" />
			{state.maxHpOverride !== null ? (
				<Text testID="hp-max-override-note" style={[styles.note, { color: t.muted }]}>
					Set by hand to {state.maxHpOverride}.
				</Text>
			) : null}
			<Text style={[styles.heading, { color: t.accent, fontFamily: t.fontDisplay }]}>Recent HP changes</Text>
			{recent.length === 0 ? (
				<PopupText testID="hp-recent-empty">No HP changes yet.</PopupText>
			) : (
				recent.map((r) => (
					<Text key={r.id} style={[styles.recent, { color: t.ink }]}>
						{r.label}
					</Text>
				))
			)}
			<Text style={[styles.heading, { color: t.accent, fontFamily: t.fontDisplay }]}>Set max override</Text>
			<Stepper value={override} min={1} max={9999} onChange={setOverride} size="sm" accessibilityLabel="Maximum HP override" testID="hp-max-override" />
			<View style={styles.quick}>
				<Button
					label="Set"
					size="sm"
					grow
					testID="hp-max-set"
					onPress={() => void saveState({ ...state, maxHpOverride: override, currentHp: Math.min(state.currentHp, override) })}
				/>
				<Button
					label="Clear"
					size="sm"
					variant="secondary"
					grow
					disabled={state.maxHpOverride === null}
					testID="hp-max-clear"
					onPress={() => void saveState({ ...state, maxHpOverride: null, currentHp: Math.min(state.currentHp, computed) })}
				/>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	temp: { fontFamily: FONTS.body, fontSize: 15 },
	tempValue: { fontFamily: FONTS.bodyBold },
	capsule: {
		height: 50,
		borderRadius: 25,
		borderWidth: 2,
		overflow: "hidden",
		justifyContent: "center",
		alignItems: "center",
	},
	fill: { position: "absolute", left: 0, top: 0, bottom: 0 },
	capsuleText: { color: "#F5F0E3", fontSize: 26, textShadowColor: "#0008", textShadowRadius: 2 },
	diceRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 10 },
	dieOutline: {
		width: 64,
		height: 58,
		borderWidth: 2,
		borderRadius: 12,
		alignItems: "center",
		justifyContent: "center",
	},
	dieLabel: { fontFamily: FONTS.bodyBold, fontSize: 18 },
	barColumn: { flex: 1, gap: 2 },
	barCaption: { fontSize: 12, letterSpacing: 0.5 },
	bar: { height: 36, borderRadius: 18, borderWidth: 2, overflow: "hidden", justifyContent: "center", alignItems: "center" },
	barText: { color: "#F5F0E3", fontFamily: FONTS.bodyBold, fontSize: 17 },
	result: { alignItems: "center", gap: 8 },
	dice: { flexDirection: "row", gap: 8 },
	deathSaves: { gap: 8, marginTop: 10 },
	marksRow: { flexDirection: "row", alignItems: "center", gap: 10 },
	marksLabel: { width: 96, fontSize: 15 },
	mark: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, alignItems: "center", justifyContent: "center" },
	markGlyph: { color: "#F5F0E3", fontFamily: FONTS.bodyBold, fontSize: 18 },
	deathStatus: { fontSize: 24, textAlign: "center" },
	diceFaces: { flexDirection: "row", gap: 8, flexWrap: "wrap", justifyContent: "center" },
	formula: { fontFamily: FONTS.body, fontSize: 16, textAlign: "center" },
	bigTotal: { fontSize: 56, lineHeight: 64 },
	panel: { gap: 12 },
	quick: { flexDirection: "row", gap: 8, flexWrap: "wrap", justifyContent: "center" },
	types: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	critRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
	note: { fontFamily: FONTS.bodyItalic, fontSize: 15 },
	preview: { fontSize: 24, textAlign: "center" },
	heading: { fontSize: 15, marginTop: 8, marginBottom: 4 },
	recent: { fontFamily: FONTS.body, fontSize: 15, marginBottom: 2 },
});
