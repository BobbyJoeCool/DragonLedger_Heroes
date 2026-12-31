/**
 * The ☰ menu's Short rest and Long rest screens (docs/UI_DESIGN.md, "HP,
 * rests, combat and dice"; design 30, panels 5 and 6).
 *
 * - Short rest: a hit dice stepper per die size, "Rolls 2d10 + 4. HP 31 / 52
 *   now.", what else recovers, and Rest & roll, which can be tapped again to
 *   roll more dice.
 * - Long rest: every change before → after, an Interrupted rest switch that
 *   lets the player choose which lines apply, and Take long rest. It needs at
 *   least 1 HP.
 *
 * Every rest is logged in Roll history with the state before it (for undo).
 */

import React, { useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Button, Stepper, Switch, type PopupController } from "../ui";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import { activeNumbersWith, useCharacterStore } from "../../store/characterStore";
import { REST_HOURS, passHours } from "../../engine/activeSpells";
import { abilityModifier } from "../../engine/abilities";
import { rollDie } from "../../engine/dice";
import { effectiveMaxHp } from "../../engine/hp";
import { applyRest, canLongRest, restPlan, type RestContext, type RestLine } from "../../engine/rest";
import { hitDicePools, spendHitDice, type HitDicePool } from "../../engine/sheetStats";
import { isDead } from "../../engine/vitals";
import { RestType, type ActiveSpell, type CharacterState } from "../../types/character";
import type { ContentClass } from "../../types/content";
import { PopupText } from "../rolls/RollViews";
import { useCharacterContent } from "./useCharacterContent";
import { recordStateChange } from "./stateHistory";

/**
 * Opens the Short rest or Long rest screen for the active character.
 *
 * Side effects: opens a popup; resting saves the character's state and adds Roll history rows.
 *
 * @param popup - The popup controller.
 * @param restType - RestType.Short or RestType.Long.
 */
export function openRestPopup(popup: PopupController, restType: RestType.Short | RestType.Long): void {
	const short = restType === RestType.Short;
	let close = () => {};
	close = popup.open({
		title: short ? "Short Rest" : "Long Rest",
		subtitle: short ? "Spend hit dice" : "Full recovery",
		testID: "rest",
		children: short ? <ShortRestPanel onClose={() => close()} /> : <LongRestPanel onClose={() => close()} />,
	});
}

/**
 * Everything a rest needs from the store and content, read fresh.
 *
 * @param classes - Class content rows by id.
 * @param items - Item content rows by id.
 * @param restType - The rest, for the maximum HP afterwards: without an Aid that ends during it.
 * @param takes - Whether the rest takes time off a spell; every one when left out.
 * @returns The state, rest context, hit dice pools and Constitution modifier; null with no character.
 */
function restInputs(
	classes: Record<string, ContentClass>,
	items: RestContext["items"],
	restType: RestType.Short | RestType.Long,
	takes: (spell: ActiveSpell) => boolean = () => true,
): { state: CharacterState; ctx: RestContext; pools: HitDicePool[]; con: number } | null {
	const s = useCharacterStore.getState();
	if (!s.activeState || !s.resolvedEffects || !s.effectiveScores) return null;
	const { activeSpells } = passHours(s.activeState, REST_HOURS[restType], takes);
	const computedMax = activeSpells === s.activeState.activeSpells ? s.computedMaxHp : activeNumbersWith({ activeSpells }).computedMaxHp;
	const pools = hitDicePools(s.activeClasses, classes, s.activeState.hitDiceUsed, s.activeState.numberOverrides);
	return {
		state: s.activeState,
		pools,
		con: abilityModifier(s.effectiveScores.CON),
		ctx: {
			resolved: s.resolvedEffects,
			maxHp: effectiveMaxHp(computedMax, s.activeState.maxHpOverride),
			items,
			hitDiceTotal: pools.reduce((n, p) => n + p.total, 0),
		},
	};
}

/**
 * A spinner while the rest screen's content loads.
 *
 * @returns The spinner.
 */
function Loading() {
	const t = useTheme();
	return <ActivityIndicator color={t.accent} testID="rest-loading" />;
}

/**
 * The Short rest screen's body.
 *
 * Side effects: Rest & roll saves the character's state (short-rest pools and item charges
 * on the first tap, then HP and hit dice) and adds a Roll history row. A dead character
 * can't rest (hit dice would bring them back).
 *
 * @param props.onClose - Closes the popup.
 * @returns The panel.
 */
function ShortRestPanel({ onClose }: { onClose: () => void }) {
	const t = useTheme();
	const content = useCharacterContent();
	const state = useCharacterStore((s) => s.activeState);
	const [counts, setCounts] = useState<Record<string, number>>({});
	const [result, setResult] = useState<string | null>(null);
	// The short-rest pools and charges come back once, on the first tap.
	const rested = useRef(false);
	if (!content.loaded || !state) return <Loading />;
	const inputs = restInputs(content.classes, content.items, RestType.Short, () => !rested.current);
	if (!inputs) return <Loading />;
	const { ctx, pools, con } = inputs;
	const dead = isDead(state);
	const lines = rested.current || dead ? [] : restPlan(state, RestType.Short, ctx);
	const chosen = pools.map((p) => ({ pool: p, count: Math.min(counts[p.die] ?? 0, p.remaining) })).filter((c) => c.count > 0);
	const dice = chosen.reduce((n, c) => n + c.count, 0);
	const formula = chosen.map((c) => `${c.count}${c.pool.die}`).join(" + ");
	const bonus = con * dice;
	const bonusText = bonus === 0 ? "" : ` ${bonus > 0 ? "+" : "−"} ${Math.abs(bonus)}`;

	/**
	 * Rests (the first time) and rolls the chosen hit dice.
	 *
	 * Side effects: saves the character's state and adds a Roll history row.
	 */
	const rest = () => {
		const now = restInputs(content.classes, content.items, RestType.Short, () => !rested.current);
		if (!now || isDead(now.state)) return;
		const before = now.state;
		let next = rested.current ? before : applyRest(before, RestType.Short, now.ctx);
		const rolls: number[] = [];
		let healed = 0;
		for (const { pool, count } of chosen) {
			const fresh = hitDicePools(useCharacterStore.getState().activeClasses, content.classes, next.hitDiceUsed, next.numberOverrides).find((p) => p.die === pool.die);
			if (!fresh) continue;
			const spend = spendHitDice(fresh, count, now.con, next.hitDiceUsed, rollDie);
			rolls.push(...spend.rolls);
			healed += spend.healed;
			next = { ...next, hitDiceUsed: spend.used };
		}
		next = { ...next, currentHp: Math.min(now.ctx.maxHp, next.currentHp + healed) };
		void useCharacterStore.getState().saveState(next);
		void recordStateChange(
			{
				rollType: "rest",
				label: rolls.length ? `Short rest (${formula})` : "Short rest",
				components: rolls.length ? [{ label: "Hit dice", formula, rolls, subtotal: rolls.reduce((a, b) => a + b, 0) }] : [],
				grandTotal: rolls.length ? healed : null,
				advantageState: null,
				rawD20Rolls: null,
				// Constitution counts once per die; log the total so Roll history adds up.
				modifiers: rolls.length && now.con ? [{ label: `Constitution (${now.con > 0 ? "+" : ""}${now.con} × ${rolls.length} dice)`, amount: now.con * rolls.length }] : null,
				context: { restType: RestType.Short, recovered: lines.map((l) => l.label) },
			},
			before,
			next,
		);
		rested.current = true;
		setCounts({});
		setResult(
			rolls.length
				? `Rolled ${rolls.join(" + ")}${bonusText} → +${healed} HP. HP ${next.currentHp} / ${now.ctx.maxHp}.`
				: lines.length
					? "Rested."
					: "Rested. Nothing else to recover.",
		);
	};

	if (dead) {
		return (
			<View style={styles.panel}>
				<PopupText testID="rest-dead">A dead character can't rest. Use Revive in the Hit Points box for a raise-dead ruling.</PopupText>
				<Button label="Close" variant="secondary" onPress={onClose} testID="rest-cancel" />
			</View>
		);
	}

	return (
		<View style={styles.panel}>
			{pools.map((p) => (
				<View key={p.die} style={styles.diceRow} testID={`rest-dice-${p.die}`}>
					<View style={styles.grow}>
						<Text style={[styles.diceTitle, { color: t.ink }]}>Hit dice</Text>
						<Text style={[styles.diceSub, { color: t.muted }]}>
							{p.remaining} of {p.total} {p.die} left
						</Text>
					</View>
					<Stepper
						value={Math.min(counts[p.die] ?? 0, p.remaining)}
						min={0}
						max={p.remaining}
						onChange={(n) => setCounts((c) => ({ ...c, [p.die]: n }))}
						accessibilityLabel={`${p.die} hit dice to spend`}
						testID={`rest-dice-${p.die}-count`}
					/>
				</View>
			))}
			<View style={[styles.box, { backgroundColor: t.surface, borderColor: t.border }]} testID="rest-preview">
				<Text style={[styles.text, { color: t.ink }]}>
					{dice ? `Rolls ${formula}${bonusText}. ` : ""}HP {state.currentHp} / {ctx.maxHp} now.
				</Text>
			</View>
			{result ? (
				<Text style={[styles.result, { color: t.accent }]} testID="rest-result">
					{result}
				</Text>
			) : null}
			{lines.length ? (
				<>
					<Text style={[styles.heading, { color: t.accent, fontFamily: t.fontDisplay }]}>Also recovers</Text>
					<Lines lines={lines} />
				</>
			) : null}
			<View style={styles.buttons}>
				<Button label={rested.current ? "Done" : "Cancel"} variant="secondary" grow onPress={onClose} testID="rest-cancel" />
				<Button
					label={dice ? "Rest & roll" : rested.current ? "Roll" : "Rest"}
					grow
					disabled={rested.current && dice === 0}
					onPress={rest}
					testID="rest-confirm"
				/>
			</View>
		</View>
	);
}

/**
 * The Long rest screen's body.
 *
 * Side effects: Take long rest saves the character's state and adds a Roll history row.
 *
 * @param props.onClose - Closes the popup.
 * @returns The panel.
 */
function LongRestPanel({ onClose }: { onClose: () => void }) {
	const t = useTheme();
	const content = useCharacterContent();
	const state = useCharacterStore((s) => s.activeState);
	const [interrupted, setInterrupted] = useState(false);
	const [chosen, setChosen] = useState<Set<string>>(new Set());
	if (!content.loaded || !state) return <Loading />;
	/**
	 * Whether the rest takes time off a spell: always, or when its line is chosen after an interruption.
	 *
	 * @param s - The spell.
	 * @returns True when it does.
	 */
	const takes = (s: ActiveSpell) => !interrupted || chosen.has(`spell:${s.id}`);
	const inputs = restInputs(content.classes, content.items, RestType.Long, takes);
	if (!inputs) return <Loading />;
	const lines = restPlan(state, RestType.Long, inputs.ctx);
	const allowed = canLongRest(state) && !isDead(state);

	/**
	 * Adds or removes a line from the interrupted rest's choice.
	 *
	 * @param key - The line's key.
	 */
	const toggle = (key: string) =>
		setChosen((c) => {
			const next = new Set(c);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		});

	/**
	 * Takes the long rest (only the chosen lines when interrupted) and closes.
	 *
	 * Side effects: saves the character's state and adds a Roll history row.
	 */
	const rest = () => {
		const now = restInputs(content.classes, content.items, RestType.Long, takes);
		if (!now) return;
		const keys = interrupted ? chosen : undefined;
		const applied = lines.filter((l) => !keys || keys.has(l.key));
		const next = applyRest(now.state, RestType.Long, now.ctx, keys);
		void useCharacterStore.getState().saveState(next);
		void recordStateChange(
			{
				rollType: "rest",
				label: interrupted ? "Long rest (interrupted)" : "Long rest",
				components: [],
				grandTotal: null,
				advantageState: null,
				rawD20Rolls: null,
				modifiers: null,
				context: { restType: RestType.Long, interrupted, changes: applied.map((l) => `${l.label}: ${l.before} → ${l.after}`) },
			},
			now.state,
			next,
		);
		onClose();
	};

	return (
		<View style={styles.panel}>
			{!allowed ? (
				<PopupText testID="rest-needs-hp">
					{isDead(state) ? "A dead character can't rest." : "A long rest needs at least 1 HP. Heal or stabilize first."}
				</PopupText>
			) : lines.length === 0 ? (
				<PopupText testID="rest-nothing">Nothing to recover.</PopupText>
			) : (
				<Lines lines={lines} choose={interrupted ? { chosen, onToggle: toggle } : undefined} />
			)}
			{allowed && lines.length ? (
				<View style={[styles.box, styles.switchRow, { backgroundColor: t.surface, borderColor: t.border }]}>
					<View style={styles.grow}>
						<Text style={[styles.diceTitle, { color: t.ink }]}>Interrupted rest</Text>
						<Text style={[styles.diceSub, { color: t.muted }]}>Only recover what you choose</Text>
					</View>
					<Switch value={interrupted} onValueChange={setInterrupted} accessibilityLabel="Interrupted rest" testID="rest-interrupted" />
				</View>
			) : null}
			<View style={styles.buttons}>
				<Button label="Cancel" variant="secondary" grow onPress={onClose} testID="rest-cancel" />
				<Button label="Take long rest" grow disabled={!allowed} onPress={rest} testID="rest-confirm" />
			</View>
		</View>
	);
}

/**
 * The before → after list, with a switch per line when the player chooses (interrupted rest).
 *
 * @param props.lines - The lines.
 * @param props.choose - The chosen keys and a toggle, or undefined for a plain list.
 * @returns The list.
 */
function Lines({ lines, choose }: { lines: RestLine[]; choose?: { chosen: Set<string>; onToggle: (key: string) => void } }) {
	const t = useTheme();
	return (
		<View style={[styles.box, { backgroundColor: t.surface, borderColor: t.border }]} testID="rest-lines">
			{lines.map((l) => (
				<View key={l.key} style={[styles.line, { borderBottomColor: t.border }]} testID={`rest-line-${l.key}`}>
					<Text style={[styles.text, styles.grow, { color: t.ink }]}>{l.label}</Text>
					<Text style={[styles.text, { color: t.ink }]}>
						{l.before} → {l.after}
					</Text>
					{choose ? (
						<Switch
							value={choose.chosen.has(l.key)}
							onValueChange={() => choose.onToggle(l.key)}
							accessibilityLabel={`Recover ${l.label}`}
							testID={`rest-choose-${l.key}`}
						/>
					) : null}
				</View>
			))}
		</View>
	);
}

const styles = StyleSheet.create({
	panel: { gap: 10 },
	diceRow: { flexDirection: "row", alignItems: "center", gap: 10 },
	grow: { flex: 1 },
	diceTitle: { fontFamily: FONTS.bodyBold, fontSize: 18 },
	diceSub: { fontFamily: FONTS.bodyItalic, fontSize: 15 },
	box: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
	switchRow: { flexDirection: "row", alignItems: "center", gap: 10 },
	line: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth },
	text: { fontFamily: FONTS.body, fontSize: 16 },
	result: { fontFamily: FONTS.bodySemiBold, fontSize: 16 },
	heading: { fontSize: 15 },
	buttons: { flexDirection: "row", gap: 10, marginTop: 4 },
});
