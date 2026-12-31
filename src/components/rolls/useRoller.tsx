/**
 * Opens the roll popups (docs/UI_DESIGN.md, "Interaction rules → Rolls"):
 *
 * - Tap a bonus: a fast roll, with automatic advantage from conditions when the setting is on.
 * - Long press: the bonus breakdown, then Roll / Roll with Advantage / Roll with Disadvantage.
 * - After an attack: Roll damage and Roll crit (highlighted on a natural 20).
 * - Dice from active spells (Bless, Bane, Guidance) are rolled along and named in the result.
 * - Damage: tap rolls; long press shows the breakdown with Roll damage / Roll crit.
 *
 * Every roll is written to Roll history: the open character's, or, for a
 * request with a `characterId` (a monster attack from the Compendium), that
 * character's.
 */

import React, { useCallback, useMemo } from "react";
import { View } from "react-native";
import { usePopup, RadioCard, Button } from "../ui";
import { useCharacterStore } from "../../store/characterStore";
import { addRollHistoryEntry } from "../../db/characterDb";
import type { RollHistoryEntry } from "../../types/character";
import { useSettingsStore } from "../../store/settingsStore";
import type { AdvantageState } from "../../engine/dice";
import {
	conditionAdvantage,
	describeBonusDice,
	diceForTest,
	rollBonusDice,
	describeAdvantage,
	describeCritRule,
	exhaustionParts,
	formatDamage,
	rollD20Test,
	rollDamage,
	signed,
	type BonusPart,
	type D20TestKind,
	type D20TestResult,
	type DamageSpec,
} from "../../engine/rolls";
import type { DiceBonus } from "../../engine/mechanicalEffects";
import type { CritRule } from "../../types/character";
import { openSource } from "../notes/sourcePopups";
import { ByHand, type HandNumber } from "../character/numberByHand";
import { BreakdownTable, D20ResultView, DamageResultView, PopupText } from "./RollViews";

/** Damage that can follow an attack roll. */
export interface DamageRequest {
	/** What is dealing damage ("Greataxe"). */
	title: string;
	spec: DamageSpec;
	/** Where the modifier comes from, for the breakdown. */
	parts: BonusPart[];
	/** Something to say under the breakdown (which spell adds dice). */
	note?: string | null;
	/** The damage modifier as a number that can be set by hand; omit when it can't. */
	number?: HandNumber;
	/** Test id prefix for the damage popups. */
	testID: string;
	/** Save the roll to this character instead of the open one. */
	characterId?: string;
	/** Called when the roll can't be saved to Roll history. */
	onSaveError?: (error: unknown) => void;
}

/** A d20 test to roll. */
export interface D20Request {
	/** Popup title ("Greataxe", "Initiative"). */
	title: string;
	/** Subtitle kind ("Attack roll", "Initiative"). */
	kindLabel: string;
	/** Name of the bonus in breakdowns ("Attack bonus"). */
	bonusLabel: string;
	kind: D20TestKind;
	/** Bonus parts, without Exhaustion (added automatically). */
	parts: BonusPart[];
	/** The bonus as a number that can be set by hand; omit when it can't (a monster's attack). */
	number?: HandNumber;
	/** For saves: the ability, so Restrained applies to Dexterity saves. */
	saveAbility?: string;
	/** For skill checks: the skill ("stealth"), so Guidance knows the ones it's for. */
	skillKey?: string;
	/** Roll history type ("attack", "initiative", "abilityCheck", "savingThrow"). */
	rollType: string;
	/** Damage offered after an attack roll. */
	damage?: DamageRequest;
	/** Test id prefix for the popups. */
	testID: string;
	/** Called with the result right after rolling (e.g. to store initiative). */
	onResult?: (result: D20TestResult) => void;
	/**
	 * Save the roll to this character instead of the open one. The open
	 * character's conditions and Exhaustion then don't apply (a monster's attack).
	 */
	characterId?: string;
	/** Called when the roll can't be saved to Roll history. */
	onSaveError?: (error: unknown) => void;
}

/** The roll actions a component can call. */
export interface Roller {
	/** Tap: roll now, with automatic advantage when on. */
	fastRoll: (req: D20Request) => void;
	/** Long press: breakdown and the three ways to roll. */
	rollOptions: (req: D20Request) => void;
	/** Tap damage: roll normal damage now. */
	fastDamage: (req: DamageRequest) => void;
	/** Long press damage: breakdown, Roll damage, Roll crit and the crit rule. */
	damageOptions: (req: DamageRequest) => void;
}

/**
 * Gives a component the roll actions, wired to popups, settings and Roll history.
 *
 * Side effects (when the actions run): opens popups and inserts Roll history rows.
 *
 * @returns The actions.
 */
export function useRoller(): Roller {
	const popup = usePopup();
	const recordActive = useCharacterStore((s) => s.recordRoll);
	const recordRoll = useCallback(
		/**
		 * Saves a roll to the given character, or the open one.
		 *
		 * Side effect: inserts a rollHistory row.
		 *
		 * @param entry - The roll.
		 * @param characterId - Whose history it goes in; omit for the open character.
		 * @returns Resolves when saved.
		 */
		(entry: Omit<RollHistoryEntry, "id" | "createdAt" | "characterId">, characterId?: string): Promise<unknown> =>
			characterId ? addRollHistoryEntry({ ...entry, characterId }) : recordActive(entry),
		[recordActive],
	);

	const showDamage = useCallback(
		(req: DamageRequest, crit: boolean) => {
			const rule = crit ? critRuleNow() : null;
			const result = rollDamage(req.spec, rule);
			void recordRoll({
				rollType: "damage",
				label: `${req.title} damage${crit ? " (critical)" : ""}`,
				// One component per damage type, so each type's total is kept (for resistances).
				components: (result.parts ?? [result]).map((r) => ({
					label: result.parts ? (r.from ?? `${req.title} (${r.damageType ?? "damage"})`) : req.title,
					formula: r.formula,
					rolls: r.dice.map((d) => d.value),
					subtotal: result.parts ? r.total : r.total - r.modifier,
				})),
				grandTotal: result.total,
				advantageState: null,
				rawD20Rolls: null,
				modifiers: req.parts,
				context: { crit: rule, damageType: result.damageType, ...(result.parts ? { parts: result.parts.map((r) => ({ damageType: r.damageType, total: r.total, ...(r.from ? { from: r.from } : {}) })) } : {}) },
			}, req.characterId).catch((e: unknown) => req.onSaveError?.(e));
			const close = popup.open({
				title: req.title,
				subtitle: crit ? "Damage roll · Critical" : "Damage roll",
				testID: `${req.testID}-damage-result`,
				children: <DamageResultView result={result} testID={`${req.testID}-damage`} />,
				actions: [
					{
						label: "Roll again",
						variant: "secondary",
						closes: false,
						onPress: () => {
							close();
							showDamage(req, crit);
						},
					},
				],
			});
		},
		[popup, recordRoll],
	);

	const showD20 = useCallback(
		(req: D20Request, chosen: AdvantageState, useAuto: boolean) => {
			const own = !req.characterId;
			const sources = useAuto && own ? conditionAdvantage(conditionsNow(), req.kind, req.saveAbility) : [];
			const parts = own ? [...req.parts, ...exhaustionParts(exhaustionNow(), req.number?.worked !== undefined), ...rollBonusDice(ownDice(req.kind, req.skillKey))] : req.parts;
			const result: D20TestResult = rollD20Test(parts, chosen, sources);
			req.onResult?.(result);
			// Explain automatic sources together with the player's choice, so a cancelled roll says so.
			const reason = sources.length
				? describeAdvantage(chosen ? [{ state: chosen, reason: "your choice" }, ...sources] : sources)
				: null;
			void recordRoll({
				rollType: req.rollType,
				label: `${req.title} ${req.kindLabel.toLowerCase()}`,
				components: [{ label: "d20", formula: result.dice.length > 1 ? "2d20" : "1d20", rolls: result.dice, subtotal: result.natural }],
				grandTotal: result.total,
				advantageState: result.advantage,
				rawD20Rolls: result.dice,
				modifiers: parts,
				context: { reasons: sources.map((s) => s.reason), natural: result.natural },
			}, req.characterId).catch((e: unknown) => req.onSaveError?.(e));
			const sub = result.advantage ? `${req.kindLabel} · ${result.advantage}` : req.kindLabel;
			const damage = req.damage;
			const close = popup.open({
				title: req.title,
				subtitle: sub,
				testID: `${req.testID}-result`,
				children: <D20ResultView result={result} reason={reason} testID={req.testID} />,
				actions: damage
					? [
							{
								label: "Roll damage",
								onPress: () => {
									close();
									showDamage(damage, false);
								},
								closes: false,
							},
							{
								label: "Roll crit",
								variant: "secondary",
								highlighted: result.isNat20,
								onPress: () => {
									close();
									showDamage(damage, true);
								},
								closes: false,
							},
						]
					: [],
			});
		},
		[popup, recordRoll, showDamage],
	);

	const fastRoll = useCallback((req: D20Request) => showD20(req, null, autoNow()), [showD20]);

	const rollOptions = useCallback(
		(req: D20Request) => {
			const parts = req.characterId ? req.parts : [...req.parts, ...exhaustionParts(exhaustionNow(), req.number?.worked !== undefined)];
			const total = parts.reduce((s, p) => s + p.amount, 0);
			const dice = req.characterId ? null : describeBonusDice(ownDice(req.kind, req.skillKey));
			/**
			 * Makes the handler for one of the three roll buttons.
			 *
			 * @param state - Advantage, disadvantage or null.
			 * @returns The button's handler.
			 */
			const pick = (state: AdvantageState) => () => showD20(req, state, autoNow());
			popup.open({
				title: req.title,
				subtitle: `${req.bonusLabel} · ${signed(total)}`,
				testID: `${req.testID}-options`,
				children: (
					<View>
						<BreakdownTable parts={parts} totalLabel={req.bonusLabel} onSource={(s) => openSource(popup, s)} testID={`${req.testID}-breakdown`} />
						{dice ? <PopupText testID={`${req.testID}-dice-note`}>{dice}</PopupText> : null}
						{req.number ? <ByHand popup={popup} number={req.number} /> : null}
					</View>
				),
				actions: [
					{ label: "Roll", onPress: pick(null) },
					{ label: "Roll with Advantage", variant: "secondary", onPress: pick("advantage") },
					{ label: "Roll with Disadvantage", variant: "secondary", onPress: pick("disadvantage") },
				],
			});
		},
		[popup, showD20],
	);

	const fastDamage = useCallback((req: DamageRequest) => showDamage(req, false), [showDamage]);

	const damageOptions = useCallback(
		(req: DamageRequest) => {
			const close = popup.open({
				title: req.title,
				subtitle: `Damage · ${formatDamage(req.spec)}`,
				testID: `${req.testID}-damage-options`,
				children: (
					<View>
						<BreakdownTable
							parts={req.parts}
							totalLabel="Damage modifier"
							total={req.spec.modifier}
							onSource={(s) => openSource(popup, s)}
							testID={`${req.testID}-damage-breakdown`}
						/>
						{req.note ? <PopupText testID={`${req.testID}-damage-note`}>{req.note}</PopupText> : null}
						{req.number ? <ByHand popup={popup} number={req.number} /> : null}
						<Button
							label="Critical hit rule…"
							variant="secondary"
							size="sm"
							testID={`${req.testID}-crit-rule`}
							onPress={() => openCritRule(popup, req.spec)}
						/>
					</View>
				),
				actions: [
					{
						label: "Roll damage",
						closes: false,
						onPress: () => {
							close();
							showDamage(req, false);
						},
					},
					{
						label: "Roll crit",
						variant: "secondary",
						closes: false,
						onPress: () => {
							close();
							showDamage(req, true);
						},
					},
				],
			});
		},
		[popup, showDamage],
	);

	return useMemo(() => ({ fastRoll, rollOptions, fastDamage, damageOptions }), [fastRoll, rollOptions, fastDamage, damageOptions]);
}

/**
 * Reads the active character's condition ids at roll time.
 *
 * @returns Condition content ids.
 */
function conditionsNow(): string[] {
	return (useCharacterStore.getState().activeState?.conditions ?? []).map((c) => c.conditionContentId);
}

/**
 * Reads the dice the active character's effects add to a d20 test, at roll time.
 *
 * @param kind - The kind of test.
 * @param skillKey - For a skill check, the skill.
 * @returns The dice; none when no character is loaded.
 */
export function ownDice(kind: D20TestKind, skillKey?: string): DiceBonus[] {
	return diceForTest(useCharacterStore.getState().resolvedEffects?.diceBonuses ?? [], kind, skillKey);
}

/**
 * Reads the active character's Exhaustion level at roll time.
 *
 * @returns The level, 0 when no character is loaded.
 */
function exhaustionNow(): number {
	return useCharacterStore.getState().activeState?.exhaustionLevel ?? 0;
}

/**
 * Reads the crit rule setting at roll time.
 *
 * @returns The rule, the 2024 default when settings haven't loaded.
 */
function critRuleNow(): CritRule {
	return useSettingsStore.getState().settings?.critRule ?? "rollTwice";
}

/**
 * Reads the fast-roll automatic advantage setting at roll time.
 *
 * @returns True when on (the default when settings haven't loaded).
 */
function autoNow(): boolean {
	return useSettingsStore.getState().settings?.fastRollAutoAdvantage ?? true;
}

/**
 * Opens the Critical hits setting (one app-wide rule), with examples using the given damage.
 *
 * Side effect: saves the chosen rule to app settings.
 *
 * @param popup - The popup controller.
 * @param example - Damage to show the examples with.
 */
function openCritRule(popup: ReturnType<typeof usePopup>, example: DamageSpec) {
	popup.open({
		title: "Critical hits",
		subtitle: "App setting",
		testID: "crit-rule",
		children: <CritRuleChoice example={example} />,
	});
}

/** The three crit rules in display order. */
const CRIT_RULES: { rule: CritRule; label: string; note?: string }[] = [
	{ rule: "rollTwice", label: "Roll dice twice", note: " (2024 rules as written)" },
	{ rule: "maxPlusRoll", label: "Max dice + roll" },
	{ rule: "double", label: "Roll once, double it" },
];

/**
 * The crit rule radio cards, live from the settings store.
 *
 * Side effect: selecting a card saves the rule.
 *
 * @param props.example - Damage the examples use.
 * @returns The choices.
 */
function CritRuleChoice({ example }: { example: DamageSpec }) {
	const rule = useSettingsStore((s) => s.settings?.critRule ?? "rollTwice");
	const setCritRule = useSettingsStore((s) => s.setCritRule);
	return (
		<View>
			{CRIT_RULES.map((r) => (
				<RadioCard
					key={r.rule}
					label={r.label}
					description={`${describeCritRule(r.rule, example)}${r.note ?? ""}`}
					selected={rule === r.rule}
					onPress={() => void setCritRule(r.rule)}
					testID={`crit-rule-${r.rule}`}
				/>
			))}
			<PopupText>One app-wide setting. Every crit roll reads it.</PopupText>
		</View>
	);
}
