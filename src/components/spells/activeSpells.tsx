/**
 * Active spells in the Conditions box (docs/UI_DESIGN.md, "Active spells"):
 * a badge per spell with its time left, the card with what it does to the
 * numbers, and the list the + picks one from.
 */

import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { Button, Chip, type PopupController } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { getAllShown } from "../../data/shownContent";
import { useCharacterStore } from "../../store/characterStore";
import { activeSpellName, activeSpellsOf, spellDuration, timeLabel } from "../../engine/activeSpells";
import { castLevelsThatMatter, spellEffectList, spellSourceKey } from "../../engine/spellEffects";
import type { ActiveSpell } from "../../types/character";
import type { ContentSpell } from "../../types/content";
import { EffectSwitches } from "../notes/featurePopups";
import { PopupText } from "../rolls/RollViews";
import { PICKER_LIMIT, SpellDetailBody, spellKindLine } from "./spellPopups";
import { ChoiceChips, choiceNow, endSpells, startFromPicker } from "./startSpell";

/**
 * A spell id without its source, for test ids: "srd-2024_mage-armor" is "mage-armor".
 *
 * @param spellId - The content id.
 * @returns The end of it.
 */
function shortId(spellId: string): string {
	return spellId.split("_").pop() ?? spellId;
}

/**
 * The badges of the spells active on the character. The one they concentrate
 * on isn't here: the concentration chip shows it, with its time.
 *
 * - Tap: offers to end it. Long press: its card and effects.
 *
 * @param props.popup - The popup controller.
 * @returns The badges, or nothing when no spell is active.
 */
export function ActiveSpellBadges({ popup }: { popup: PopupController }) {
	const spells = useCharacterStore((s) => s.activeState?.activeSpells);
	return (
		<>
			{(spells ?? [])
				.filter((s) => !s.concentration)
				.map((s) => (
					<Chip
						key={s.id}
						label={[activeSpellName(s), timeLabel(s.timeLeft)].filter(Boolean).join(" · ")}
						size="md"
						onPress={() => offerEnd(popup, s)}
						onLongPress={() => openActiveSpell(popup, s.spellId, s.id)}
						testID={`active-spell-${shortId(s.spellId)}`}
					/>
				))}
		</>
	);
}

/**
 * Asks before ending a spell.
 *
 * Side effects: opens a popup; End saves the character's state.
 *
 * @param popup - The popup controller.
 * @param spell - The active spell.
 */
function offerEnd(popup: PopupController, spell: ActiveSpell): void {
	const name = activeSpellName(spell);
	popup.open({
		title: `End ${name}?`,
		subtitle: "Active spell",
		testID: "active-spell-end",
		actions: [
			{ label: "Cancel", variant: "secondary" },
			{ label: "End", onPress: () => endSpells(name, [spell.id]) },
		],
	});
}

/**
 * Opens an active spell: what it does to the numbers, each with a switch, then the spell's card.
 *
 * Side effects: opens a popup; the switches save the character's settings and End spell saves their state.
 *
 * @param popup - The popup controller.
 * @param spellId - The spell's content id.
 * @param entryId - The one badge it was opened from; left out for every casting of the spell.
 */
export function openActiveSpell(popup: PopupController, spellId: string, entryId?: string): void {
	const entries = activeSpellsOf(useCharacterStore.getState().activeState).filter((s) => s.spellId === spellId && (entryId === undefined || s.id === entryId));
	if (!entries.length) return;
	const name = entries.length === 1 ? activeSpellName(entries[0]) : entries[0].name;
	const time = entries.length === 1 ? timeLabel(entries[0].timeLeft) : null;
	popup.open({
		title: name,
		subtitle: time ? `Active spell · ${time} left` : "Active spell",
		testID: "active-spell",
		children: <ActiveSpellPanel spellId={spellId} />,
		actions: [
			{ label: "Close", variant: "secondary" },
			{ label: "End spell", onPress: () => endSpells(name, entries.map((s) => s.id)) },
		],
	});
}

/**
 * The effects and card of an active spell.
 *
 * @param props.spellId - The spell's content id.
 * @returns The panel.
 */
function ActiveSpellPanel({ spellId }: { spellId: string }) {
	const active = useCharacterStore((s) => s.activeState?.activeSpells);
	const rows = useCharacterStore((s) => s.activeSpellRows);
	const classes = useCharacterStore((s) => s.activeClasses);
	const overrides = useCharacterStore((s) => s.activeSettings.featureOverrides);
	const key = spellSourceKey(spellId);
	const effects = useMemo(() => spellEffectList(active ?? [], rows, classes, overrides).filter((e) => e.source.key === key && e.counts), [active, rows, classes, overrides, key]);
	const spell = rows[spellId];
	if (!spell) return <PopupText testID="active-spell-missing">This spell isn't in the Compendium anymore, so the app can't tell what it does.</PopupText>;
	return (
		<View style={styles.panel}>
			<EffectSwitches sourceKey={key} effects={effects} what="spell" text={null} />
			<SpellDetailBody spell={spell} />
		</View>
	);
}

/**
 * The list of spells that can be active on the character: every one that
 * lasts, from the sources that are switched on. Picking one starts it, after
 * its level or choice when it has one that matters.
 *
 * Side effects: reads the content tables; starting saves the character's state.
 *
 * @param props.onStarted - Called after a spell started.
 * @returns The list, or what's left to pick for one spell.
 */
export function ActiveSpellPicker({ onStarted }: { onStarted: () => void }) {
	const t = useTheme();
	const [spells, setSpells] = useState<ContentSpell[] | null>(null);
	const [query, setQuery] = useState("");
	const [picked, setPicked] = useState<ContentSpell | null>(null);

	useEffect(() => {
		let cancelled = false;
		void getAllShown<ContentSpell>("contentSpells")
			.catch(() => [])
			.then((rows) => {
				if (!cancelled) setSpells(rows.filter((s) => spellDuration(s.duration).lasts).sort((a, b) => a.name.localeCompare(b.name)));
			});
		return () => {
			cancelled = true;
		};
	}, []);

	if (picked) return <SpellPicks spell={picked} onBack={() => setPicked(null)} onStarted={onStarted} />;
	if (!spells) return <PopupText>Loading spells…</PopupText>;
	const q = query.trim().toLowerCase();
	const matches = spells.filter((s) => s.name.toLowerCase().includes(q));

	/**
	 * Starts a spell, or asks what's left to pick for it.
	 *
	 * Side effect: may save the character's state.
	 *
	 * @param spell - The spell tapped.
	 */
	const pick = (spell: ContentSpell) => {
		if (choiceNow(spell) || castLevelsThatMatter(spell).length > 1) {
			setPicked(spell);
			return;
		}
		startFromPicker(spell, {});
		onStarted();
	};

	return (
		<View style={styles.panel}>
			<PopupText>Pick a spell that is active on this character, whoever cast it.</PopupText>
			<TextInput
				value={query}
				onChangeText={setQuery}
				placeholder="Search spells"
				placeholderTextColor={t.muted}
				style={[styles.input, { borderColor: t.border, backgroundColor: t.surface, color: t.ink }]}
				accessibilityLabel="Search spells"
				testID="active-spell-search"
			/>
			{matches.length === 0 ? (
				<Text testID="active-spell-none" style={[styles.sub, { color: t.muted }]}>
					{q ? `No spell that lasts matches “${query.trim()}”.` : "No spells downloaded yet."}
				</Text>
			) : null}
			{matches.slice(0, PICKER_LIMIT).map((s) => (
				<Touchable
					key={s.id}
					onPress={() => pick(s)}
					accessibilityLabel={`${s.name}, ${spellKindLine(s)}, ${s.duration}`}
					accessibilityHint="Makes it active on this character"
					style={[styles.row, { borderBottomColor: t.border }]}
					testID={`active-spell-pick-${shortId(s.id)}`}
				>
					<Text style={[styles.name, { color: t.ink }]}>{s.name}</Text>
					<Text style={[styles.sub, { color: t.muted }]}>{`${spellKindLine(s)} · ${s.duration}`}</Text>
				</Touchable>
			))}
			{matches.length > PICKER_LIMIT ? <Text style={[styles.sub, { color: t.muted }]}>{`${matches.length - PICKER_LIMIT} more; search to narrow it down.`}</Text> : null}
		</View>
	);
}

/**
 * What's left to pick for a spell before it starts: its choice, and the level it was cast at when a higher one does more.
 *
 * Side effect: Start saves the character's state.
 *
 * @param props.spell - The spell.
 * @param props.onBack - Goes back to the list.
 * @param props.onStarted - Called after it started.
 * @returns The choices with Back and Start.
 */
function SpellPicks({ spell, onBack, onStarted }: { spell: ContentSpell; onBack: () => void; onStarted: () => void }) {
	const t = useTheme();
	const [choice, setChoice] = useState<ActiveSpell["choice"]>();
	const [castLevel, setCastLevel] = useState(spell.level);
	const needed = useMemo(() => choiceNow(spell), [spell]);
	const levels = useMemo(() => castLevelsThatMatter(spell), [spell]);
	return (
		<View style={styles.panel} testID="active-spell-picks">
			<Text style={[styles.name, { color: t.ink }]}>{spell.name}</Text>
			{needed ? <ChoiceChips title={needed.title} options={needed.options} value={choice?.value} onPick={setChoice} testID="active-spell-choice" /> : null}
			{levels.length > 1 ? (
				<ChoiceChips
					title="Cast at level"
					options={levels.map((l) => ({ value: String(l), label: String(l) }))}
					value={String(castLevel)}
					onPick={(o) => setCastLevel(Number(o.value))}
					testID="active-spell-level"
				/>
			) : null}
			<View style={styles.buttons}>
				<Button label="Back" variant="secondary" grow onPress={onBack} testID="active-spell-back" />
				<Button
					label="Start"
					grow
					disabled={!!needed && !choice}
					onPress={() => {
						startFromPicker(spell, { castLevel, choice });
						onStarted();
					}}
					testID="active-spell-start"
				/>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	panel: { gap: 10 },
	input: { borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 12, paddingVertical: 8, fontFamily: FONTS.body, fontSize: 17 },
	row: { paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
	name: { fontFamily: FONTS.bodySemiBold, fontSize: 17 },
	sub: { fontFamily: FONTS.bodyItalic, fontSize: 14 },
	buttons: { flexDirection: "row", gap: 8 },
});
