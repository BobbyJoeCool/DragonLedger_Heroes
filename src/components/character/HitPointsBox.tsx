/**
 * The Character pane's Hit Points box (docs/UI_DESIGN.md, "Character pane"
 * and "HP, rests, combat and dice"): the HP capsule with Temp HP on the box
 * edge, and one hit dice bar per die size.
 *
 * - Tap HP: the Hit points popup (Damage | Heal | Temp HP, amount, damage type, preview, Apply).
 * - Long press HP: the maximum HP breakdown, recent HP changes and a max override.
 * - Tap a hit die: spend one, roll it plus Constitution and heal.
 * - Long press a hit die: choose how many to spend.
 */

import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { SubBox, Stepper, SegmentedControl, Chip, Button, usePopup, type PopupController } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FIXED_COLORS, FONTS } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import * as charDb from "../../db/characterDb";
import { abilityModifier } from "../../engine/abilities";
import { rollDie } from "../../engine/dice";
import { adjustForDamageType, applyHpChange, effectiveMaxHp, type HpChangeMode } from "../../engine/hp";
import { hitDicePools, spendHitDice, type HitDicePool } from "../../engine/sheetStats";
import type { BonusPart } from "../../engine/rolls";
import type { RollHistoryEntry } from "../../types/character";
import type { ContentClass } from "../../types/content";
import { BreakdownTable, DieFace, PopupText } from "../rolls/RollViews";

/** The 13 damage types, for the Damage mode's type chips. */
export const DAMAGE_TYPES = [
	"acid",
	"bludgeoning",
	"cold",
	"fire",
	"force",
	"lightning",
	"necrotic",
	"piercing",
	"poison",
	"psychic",
	"radiant",
	"slashing",
	"thunder",
] as const;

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

	const pools = hitDicePools(charClasses, classes, state.hitDiceUsed);
	const pct = Math.max(0, Math.min(1, state.currentHp / maxHp));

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
				accessibilityLabel={`Hit points ${state.currentHp} of ${maxHp}${state.tempHp ? `, ${state.tempHp} temporary` : ""}`}
				accessibilityHint="Opens damage and healing"
				longPressLabel="Show maximum HP"
				onPress={() => openHpChange(popup)}
				onLongPress={() => openMaxHp(popup, classes)}
				style={[styles.capsule, { borderColor: FIXED_COLORS.hpEdge, backgroundColor: t.surface }]}
			>
				<View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: FIXED_COLORS.hp }]} />
				<Text style={[styles.capsuleText, { fontFamily: t.fontDisplay }]}>
					{state.currentHp} / {maxHp}
				</Text>
			</Touchable>
			{pools.map((pool) => (
				<HitDiceRow key={pool.die} pool={pool} popup={popup} classes={classes} />
			))}
		</SubBox>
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
				accessibilityLabel={`Hit die ${pool.total}${pool.die}, ${pool.remaining} left`}
				accessibilityHint={pool.remaining ? "Spends one hit die and heals" : undefined}
				longPressLabel="Choose how many to spend"
				onPress={pool.remaining ? () => spendAndShow(popup, pool.die, 1, classes) : undefined}
				onLongPress={() => openSpendHitDice(popup, pool.die, classes)}
				style={[styles.dieOutline, { borderColor: t.accent }]}
			>
				<Text style={[styles.dieLabel, { color: t.ink }]}>
					{pool.total}
					{pool.die}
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
	return hitDicePools(s.activeClasses, classes, s.activeState.hitDiceUsed).find((p) => p.die === die) ?? null;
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
	void store.saveState({ ...state, currentHp, hitDiceUsed: spend.used });
	void store.recordRoll({
		rollType: "hitDie",
		label: `Hit dice (${spend.rolls.length}${die})`,
		components: [{ label: "Hit dice", formula: `${spend.rolls.length}${die}`, rolls: spend.rolls, subtotal: spend.rolls.reduce((a, b) => a + b, 0) }],
		grandTotal: spend.healed,
		advantageState: null,
		rawD20Rolls: null,
		modifiers: [{ label: "Constitution per die", amount: con }],
		context: { before: { currentHp: state.currentHp }, after: { currentHp } },
	});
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
				<PopupText>
					Spend hit dice on a short rest to heal: each die plus your Constitution modifier. A long rest gives them back.
				</PopupText>
			),
		});
		return;
	}
	let count = 1;
	const close = popup.open({
		title: "Spend Hit Dice",
		subtitle: `${pool.classNames.join(", ")} · ${pool.remaining} of ${pool.total} left`,
		testID: "spend-hit-dice",
		children: <SpendCount pool={pool} onChange={(n) => (count = n)} />,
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
 */
function openHpChange(popup: PopupController) {
	const close = popup.open({
		title: "Hit Points",
		subtitle: "Damage, heal or temp HP",
		testID: "hp-change",
		children: <HpChangePanel onDone={() => close()} />,
	});
}

/**
 * The Hit points popup's body: mode, amount, damage type, preview and Apply.
 *
 * Side effects (on Apply): saves character state and inserts a Roll history row.
 *
 * @param props.onDone - Closes the popup after Apply.
 * @returns The panel.
 */
function HpChangePanel({ onDone }: { onDone: () => void }) {
	const t = useTheme();
	const state = useCharacterStore((s) => s.activeState);
	const resolved = useCharacterStore((s) => s.resolvedEffects);
	const saveState = useCharacterStore((s) => s.saveState);
	const recordRoll = useCharacterStore((s) => s.recordRoll);
	const maxHp = useMaxHp();
	const [mode, setMode] = useState<HpChangeMode>("damage");
	const [amount, setAmount] = useState(0);
	const [damageType, setDamageType] = useState<string | null>(null);
	if (!state) return null;

	const adjusted =
		mode === "damage" ? adjustForDamageType(amount, damageType, resolved?.damageResistances ?? {}) : { amount, note: null };
	const after = applyHpChange(state, mode, adjusted.amount, maxHp);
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

	const apply = () => {
		void saveState({ ...state, currentHp: after.currentHp, tempHp: after.tempHp });
		const label = mode === "damage" ? `Took ${adjusted.amount}${damageType ? ` ${damageType}` : ""} damage` : mode === "heal" ? `Healed ${amount}` : `Temp HP set to ${amount}`;
		void recordRoll({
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
				after,
			},
		});
		onDone();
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
			{adjusted.note ? (
				<Text testID="hp-resistance-note" style={[styles.note, { color: t.muted }]}>
					{adjusted.note}
				</Text>
			) : null}
			<Text testID="hp-preview" style={[styles.preview, { color: t.ink, fontFamily: t.fontDisplay }]}>
				{preview}
			</Text>
			<Button label="Apply" onPress={apply} disabled={amount === 0 && mode !== "temp"} testID="hp-apply" />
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
	const computed = useCharacterStore((s) => s.computedMaxHp);
	const saveState = useCharacterStore((s) => s.saveState);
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

	const parts: BonusPart[] = [...rolls]
		.sort((a, b) => a.characterLevel - b.characterLevel)
		.map((r) => ({
			label: `Level ${r.characterLevel} (${classes[r.classId]?.name ?? r.classId}, ${r.method}${
				r.conModifierSnapshot ? `, CON ${r.conModifierSnapshot > 0 ? "+" : "−"}${Math.abs(r.conModifierSnapshot)}` : ""
			})`,
			amount: r.rollValue + r.conModifierSnapshot,
		}));
	if (resolved?.flatBonuses.maxHp) parts.push({ label: "Features", amount: resolved.flatBonuses.maxHp });

	return (
		<View>
			<BreakdownTable parts={parts} totalLabel="Maximum HP" total={computed} unsigned testID="hp-max-breakdown" />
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
	diceFaces: { flexDirection: "row", gap: 8, flexWrap: "wrap", justifyContent: "center" },
	formula: { fontFamily: FONTS.body, fontSize: 16, textAlign: "center" },
	bigTotal: { fontSize: 56, lineHeight: 64 },
	panel: { gap: 12 },
	quick: { flexDirection: "row", gap: 8, flexWrap: "wrap", justifyContent: "center" },
	types: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	note: { fontFamily: FONTS.bodyItalic, fontSize: 15 },
	preview: { fontSize: 24, textAlign: "center" },
	heading: { fontSize: 15, marginTop: 8, marginBottom: 4 },
	recent: { fontFamily: FONTS.body, fontSize: 15, marginBottom: 2 },
});
