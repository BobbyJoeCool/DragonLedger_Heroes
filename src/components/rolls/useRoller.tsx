/**
 * Opens the roll popups (docs/UI_DESIGN.md, "Interaction rules → Rolls"):
 *
 * - Tap a bonus: a fast roll, with the advantage the character's effects always give when the setting is on.
 * - Advantage that depends on the situation ("against spells") is a button on the
 *   result: it adds a second d20 to the same roll. A save that fails by itself says so.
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
import { addRollHistoryEntry, updateRollHistoryRoll } from "../../db/characterDb";
import type { RollHistoryEntry } from "../../types/character";
import { useSettingsStore } from "../../store/settingsStore";
import type { AdvantageState } from "../../engine/dice";
import {
	advantageForTest,
	automaticFailures,
	describeBonusDice,
	diceForTest,
	rollBonusDice,
	describeAdvantage,
	describeCritRule,
	exhaustionParts,
	formatDamage,
	readD20Test,
	rollD20Test,
	rollDamage,
	signed,
	situationLabel,
	type AdvantageSituation,
	type AdvantageSource,
	type BonusPart,
	type D20Test,
	type D20TestKind,
	type D20TestResult,
	type DamageSpec,
} from "../../engine/rolls";
import type { DiceBonus } from "../../engine/mechanicalEffects";
import { situationText } from "../../engine/situationText";
import type { CritRule } from "../../types/character";
import { conditionsWithin } from "../../engine/conditionEffects";
import { isIncapacitated } from "../../engine/vitals";
import { openSource } from "../notes/sourcePopups";
import { ByHand, type HandNumber } from "../character/numberByHand";
import { BreakdownTable, D20ResultView, DamageResultView, PopupText, Situations } from "./RollViews";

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
	/** For checks and saves: the ability, so what's for one ability (Haste, Enhance Ability) knows it. */
	ability?: string;
	/** For skill checks: the skill ("stealth"), so Guidance and a Cloak of Elvenkind know the ones they're for. */
	skillKey?: string;
	/** Roll history type ("attack", "initiative", "abilityCheck", "savingThrow"). */
	rollType: string;
	/** Damage offered after an attack roll. */
	damage?: DamageRequest;
	/** Test id prefix for the popups. */
	testID: string;
	/** Called with the result right after rolling (e.g. to store initiative). */
	onResult?: (result: D20TestResult) => void;
	/** Called instead of onResult when a situation added afterwards changes the roll. */
	onChange?: (result: D20TestResult) => void;
	/**
	 * Save the roll to this character instead of the open one. The open
	 * character's effects and Exhaustion then don't apply (a monster's attack).
	 */
	characterId?: string;
	/** Called when the roll can't be saved to Roll history. */
	onSaveError?: (error: unknown) => void;
}

/** A roll on the screen, with what a situation added later needs to work it out again. */
interface RolledD20 {
	req: D20Request;
	/** Every d20 rolled for it, the first one first. */
	dice: number[];
	/** Advantage picked before rolling, or null. */
	chosen: AdvantageState;
	/** What counted by itself. */
	sources: AdvantageSource[];
	situations: AdvantageSituation[];
	/** What makes the save fail whatever was rolled. */
	fails: string[];
	/** The id of its Roll history row once it's saved; undefined when it isn't. */
	saved: Promise<string | undefined>;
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
		 * @returns Resolves with the new row's id when saved.
		 */
		(entry: Omit<RollHistoryEntry, "id" | "createdAt" | "characterId">, characterId?: string): Promise<string | undefined> =>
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

	const openD20 = useCallback(
		/**
		 * Shows a roll, with a button for each situation the player can add to it or take back.
		 * A change is worked out from the same dice and replaces the roll in Roll history.
		 *
		 * Side effects: opens a popup; a situation changes the roll's Roll history row.
		 *
		 * @param roll - The roll.
		 * @param picked - The keys of the situations that count.
		 * @param result - How it stands with those.
		 */
		function open(roll: RolledD20, picked: readonly string[], result: D20TestResult) {
			const { req, fails } = roll;
			const sources = sourcesWith(roll, picked);
			// With situations the state can change, so the formula line says it instead of the title.
			const sub = result.advantage && !roll.situations.length ? `${req.kindLabel} · ${result.advantage}` : req.kindLabel;
			const damage = req.damage;
			/** Closes the popup; set once it is open. */
			let close = () => {};
			/**
			 * Adds a situation to the roll, or takes it back.
			 *
			 * Side effects: may roll the second d20; changes the Roll history row; replaces the popup.
			 *
			 * @param key - The situation.
			 */
			const toggle = (key: string) => {
				const next = picked.includes(key) ? picked.filter((k) => k !== key) : [...picked, key];
				const changed = readD20Test(roll.dice, result.parts, roll.chosen, sourcesWith(roll, next));
				// A second d20 is kept, so taking a situation back and adding it again doesn't roll a new one.
				const dice = changed.dice.length > roll.dice.length ? changed.dice : roll.dice;
				close();
				(req.onChange ?? req.onResult)?.(changed);
				roll.saved
					.then((id) => (id ? updateRollHistoryRoll(id, historyOf(roll, next, changed)) : undefined))
					.catch((e: unknown) => req.onSaveError?.(e));
				open({ ...roll, dice }, next, changed);
			};
			close = popup.open({
				title: req.title,
				subtitle: sub,
				testID: `${req.testID}-result`,
				children: (
					<View>
						<D20ResultView result={result} reason={reasonFor(roll.chosen, sources)} fails={fails} testID={req.testID} />
						<Situations situations={roll.situations} picked={picked} onToggle={toggle} testID={req.testID} />
					</View>
				),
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
		[popup, showDamage],
	);

	const showD20 = useCallback(
		(req: D20Request, chosen: AdvantageState, useAuto: boolean) => {
			const own = !req.characterId;
			const { always, situations, fails } = own ? ownAdvantage(req) : NO_ADVANTAGE;
			const sources = useAuto ? always : [];
			const parts = own ? [...req.parts, ...exhaustionParts(exhaustionNow(), req.number?.worked !== undefined), ...rollBonusDice(ownDice(req.kind, req.skillKey))] : req.parts;
			const result: D20TestResult = rollD20Test(parts, chosen, sources);
			req.onResult?.(result);
			const roll: Omit<RolledD20, "saved"> = { req, dice: result.dice, chosen, sources, situations, fails };
			const saved = recordRoll(
				{
					rollType: req.rollType,
					label: `${req.title} ${req.kindLabel.toLowerCase()}`,
					modifiers: parts,
					...historyOf(roll, [], result),
				},
				req.characterId,
			);
			// Told once here; a later change to a roll that wasn't saved has nothing to change.
			const id = saved.catch((e: unknown) => {
				req.onSaveError?.(e);
				return undefined;
			});
			openD20({ ...roll, saved: id }, [], result);
		},
		[openD20, recordRoll],
	);

	const fastRoll = useCallback((req: D20Request) => showD20(req, null, autoNow()), [showD20]);

	const rollOptions = useCallback(
		(req: D20Request) => {
			const parts = req.characterId ? req.parts : [...req.parts, ...exhaustionParts(exhaustionNow(), req.number?.worked !== undefined)];
			const total = parts.reduce((s, p) => s + p.amount, 0);
			const dice = req.characterId ? null : describeBonusDice(ownDice(req.kind, req.skillKey));
			const ahead = req.characterId ? [] : advantageAhead(ownAdvantage(req), autoNow());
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
						{ahead.map((line, i) => (
							<PopupText key={line} testID={`${req.testID}-advantage-note-${i}`}>
								{line}
							</PopupText>
						))}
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

/** What a roll gets from the character's effects. */
type OwnAdvantage = ReturnType<typeof advantageForTest> & { fails: string[] };

/** For a roll that isn't the character's own. */
const NO_ADVANTAGE: OwnAdvantage = { always: [], situations: [], fails: [] };

/**
 * Reads the advantage the active character's effects give a d20 test, at roll time.
 *
 * @param test - The test.
 * @returns What always counts, the situations, and what makes it fail by itself.
 */
export function ownAdvantage(test: Omit<D20Test, "incapacitated">): OwnAdvantage {
	const { resolvedEffects, activeState, activeConditionRows } = useCharacterStore.getState();
	if (!resolvedEffects) return NO_ADVANTAGE;
	const full = { ...test, incapacitated: !!activeState && isIncapacitated(activeState, (c) => conditionsWithin(c, activeConditionRows).keys()) };
	return { ...advantageForTest(resolvedEffects.advantages, full), fails: automaticFailures(resolvedEffects.saveFailures, full) };
}

/**
 * The sources of a roll, with the situations picked for it.
 *
 * @param roll - The roll.
 * @param picked - The keys of the situations.
 * @returns The sources, a situation's with when it counts.
 */
function sourcesWith({ sources, situations }: Pick<RolledD20, "sources" | "situations">, picked: readonly string[]): AdvantageSource[] {
	return [...sources, ...situations.flatMap((s) => (picked.includes(s.key) ? [{ state: s.state, reason: `${s.reason} (${situationText(s.when)})` }] : []))];
}

/**
 * Explains the sources together with the player's choice, so a cancelled roll says so.
 *
 * @param chosen - Advantage picked before rolling, or null.
 * @param sources - The sources that count.
 * @returns The sentence, or null when nothing but the player's choice counts.
 */
function reasonFor(chosen: AdvantageState, sources: AdvantageSource[]): string | null {
	if (!sources.length) return null;
	return describeAdvantage(chosen ? [{ state: chosen, reason: "your choice" }, ...sources] : sources);
}

/**
 * What Roll history keeps of a d20 test that a situation can change.
 *
 * @param roll - The roll.
 * @param picked - The keys of the situations that count.
 * @param result - How it stands.
 * @returns The fields of its row.
 */
function historyOf(
	roll: Pick<RolledD20, "sources" | "situations" | "fails">,
	picked: readonly string[],
	result: D20TestResult,
): Pick<RollHistoryEntry, "components" | "grandTotal" | "advantageState" | "rawD20Rolls" | "context"> {
	return {
		components: [{ label: "d20", formula: result.dice.length > 1 ? "2d20" : "1d20", rolls: result.dice, subtotal: result.natural }],
		grandTotal: result.total,
		advantageState: result.advantage,
		rawD20Rolls: result.dice,
		context: { reasons: sourcesWith(roll, picked).map((s) => s.reason), natural: result.natural, ...(roll.fails.length ? { fails: roll.fails } : {}) },
	};
}

/**
 * Says before a roll what the character's effects do to it.
 *
 * @param own - What they give, from {@link ownAdvantage}.
 * @param auto - Whether what always applies counts by itself (the app setting).
 * @returns A sentence each; none when nothing applies.
 */
export function advantageAhead({ always, situations, fails }: OwnAdvantage, auto: boolean): string[] {
	const list = always.map((s) => `${s.state === "advantage" ? "Advantage" : "Disadvantage"} (${s.reason})`).join(", ");
	return [
		...(list ? [auto ? `Counts by itself: ${list}.` : `Not counted, since automatic advantage is off in Settings: ${list}.`] : []),
		...situations.map((s) => `${situationLabel(s)} (${s.reason}). Add it after rolling.`),
		...(fails.length ? [`Fails automatically, whatever is rolled: ${fails.join(", ")}.`] : []),
	];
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
export function autoNow(): boolean {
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
