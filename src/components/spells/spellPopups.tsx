/**
 * The Spells pane's popups (docs/UI_DESIGN.md, "Spells pane" and "Pickers"):
 *
 * - Spell detail card: stat lines (casting time, range, components,
 *   duration), the rules text and At Higher Levels, with Add or Remove.
 * - Add spell picker: search; this source's list vs All classes; level,
 *   Ritual and Concentration chips; rows with + Add or ✓ Known and an
 *   off-list badge; Add to (source).
 * - Swap spell: the same list, to replace a spell picked for a feature.
 * - The prepare-limit note.
 */

import React, { useCallback, useMemo, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { Button, Chip, SegmentedControl, Switch, type PopupController, type SegmentOption } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import type { ActiveSpell, CharacterState, KnownSpellEntry } from "../../types/character";
import type { ContentSpell } from "../../types/content";
import { addSpell, componentsOf, grantOf, isKnownIn, levelName, onClassList, onNamedList, removeSpell, schoolName, swapSpell, type SpellSource } from "../../engine/spellbook";
import { PopupText } from "../rolls/RollViews";
import { shownRows } from "../../data/shownContent";
import { SpellTag } from "./SpellRowView";
import { castOptions, castSpell, type CastOption } from "../../engine/vitals";
import { spellDuration } from "../../engine/activeSpells";
import { higherLevelText, isSelfSpell } from "../../engine/spellEffects";
import { recordStateChange } from "../character/stateHistory";
import { ChoiceChips, choiceNow, startOnCharacter, type SpellStart } from "./startSpell";

/** Most rows the picker draws at once. */
export const PICKER_LIMIT = 50;

/**
 * The spell's level and school line ("1st-level Evocation", "Evocation cantrip").
 *
 * @param spell - The spell.
 * @returns The line.
 */
export function spellKindLine(spell: ContentSpell): string {
	return spell.level === 0 ? `${schoolName(spell.school)} cantrip` : `${levelName(spell.level).replace(" Level", "-level")} ${schoolName(spell.school)}`;
}

/**
 * The detail card's body: stat lines, text and At Higher Levels.
 *
 * @param props.spell - The spell.
 * @returns The body.
 */
export function SpellDetailBody({ spell }: { spell: ContentSpell }) {
	const t = useTheme();
	const comps = componentsOf(spell.components);
	const higher = higherLevelText(spell);
	/**
	 * One stat line of the detail card.
	 *
	 * @param label - The label.
	 * @param value - The value.
	 * @returns The line.
	 */
	const stat = (label: string, value: string) => (
		<View style={styles.stat} key={label}>
			<Text style={[styles.statLabel, { color: t.accent, fontFamily: t.fontDisplay }]}>{label}</Text>
			<Text style={[styles.statValue, { color: t.ink }]}>{value}</Text>
		</View>
	);
	return (
		<View testID="spell-detail-body">
			{stat("Casting time", spell.castingTime + (spell.ritual ? " (ritual)" : ""))}
			{stat("Range", spell.range)}
			{stat("Components", comps.short + (comps.material ? ` (${comps.material})` : ""))}
			{stat("Duration", (spell.concentration ? "Concentration, " : "") + spell.duration)}
			<View style={[styles.rule, { backgroundColor: t.border }]} />
			<PopupText>{spell.description ?? "No description."}</PopupText>
			{higher ? (
				<Text style={[styles.higher, { color: t.ink }]}>
					<Text style={{ fontFamily: FONTS.bodyBold }}>At Higher Levels. </Text>
					{higher}
				</Text>
			) : null}
		</View>
	);
}

/** What the detail card offers. */
export interface SpellDetailOptions {
	/** "Add to Paladin" button; omit for none. */
	add?: { label: string; onAdd: () => void };
	/** "Remove from spellbook" button; omit for none. */
	onRemove?: () => void;
	/** "Swap" button, for a spell picked for a feature; omit for none. */
	onSwap?: () => void;
	/** A note under the title ("Granted by Paladin's Smite"). */
	note?: string;
	/** "Cast" button: how the spell's source spends slots. Omit for none. */
	cast?: CastSource;
}

/**
 * Opens the spell detail card.
 *
 * Side effects: the Add, Remove and Swap buttons call their callbacks (which save, or open the Swap
 * window); Cast opens the Cast picker.
 *
 * @param popup - The popup controller.
 * @param spell - The spell.
 * @param options - Add / Remove / Swap buttons and a note.
 * @returns Nothing.
 */
export function openSpellDetail(popup: PopupController, spell: ContentSpell, options: SpellDetailOptions = {}): void {
	popup.open({
		title: spell.name,
		subtitle: options.note ? `${spellKindLine(spell)} · ${options.note}` : spellKindLine(spell),
		testID: "spell-detail",
		children: <SpellDetailBody spell={spell} />,
		actions: [
			...(options.onRemove ? [{ label: "Remove", variant: "secondary" as const, onPress: options.onRemove }] : []),
			...(options.onSwap ? [{ label: "Swap", variant: "secondary" as const, onPress: options.onSwap }] : []),
			{ label: options.add ? "Back" : "Close", variant: "secondary" as const },
			...(options.add ? [{ label: options.add.label, onPress: options.add.onAdd }] : []),
			...(options.cast ? [{ label: "Cast", onPress: () => openCastSpell(popup, spell, options.cast!) }] : []),
		],
	});
}

/** How a spell's source casts it, for the Cast picker (see `castOptions`). */
export type CastSource = Parameters<typeof castOptions>[2];

/**
 * Opens the Cast picker: each way to cast the spell (a slot level, a pact slot, each
 * feature's free cast, as a ritual). Casting spends it; a concentration spell also starts concentration, ending
 * the one held. A spell that lasts can also start on the character, with the "On me" switch.
 *
 * Side effects: opens a popup; choosing saves the character's state and adds a Roll history row.
 *
 * @param popup - The popup controller.
 * @param spell - The spell.
 * @param source - How its source spends slots, and whether the spell is prepared.
 */
export function openCastSpell(popup: PopupController, spell: ContentSpell, source: CastSource): void {
	const state = useCharacterStore.getState().activeState;
	if (!state) return;
	/** Closes the popup; set once it is open. */
	let close = () => {};
	close = popup.open({
		title: `Cast ${spell.name}`,
		subtitle: spell.concentration ? "Concentration" : spellKindLine(spell),
		testID: "spell-cast",
		children: <CastPanel spell={spell} source={source} state={state} onCast={() => close()} />,
		actions: [{ label: "Cancel", variant: "secondary" }],
	});
}

/**
 * The Cast picker's body: the "On me" switch for a spell that lasts, what has
 * to be picked for it, and a button per way to cast.
 *
 * "On me" starts on for a spell with a range of Self. With it on, the buttons
 * wait until the spell's choice is made (the damage type of Protection from Energy).
 *
 * Side effects: casting saves the character's state and adds a Roll history row.
 *
 * @param props.spell - The spell.
 * @param props.source - How its source spends slots, and whether the spell is prepared.
 * @param props.state - The character's state when the picker opened.
 * @param props.onCast - Called just before casting, to close the popup.
 * @returns The body.
 */
function CastPanel({ spell, source, state, onCast }: { spell: ContentSpell; source: CastSource; state: CharacterState; onCast: () => void }) {
	const t = useTheme();
	const lasts = spellDuration(spell.duration).lasts;
	const [wantsOnMe, setOnMe] = useState(lasts && isSelfSpell(spell));
	const [choice, setChoice] = useState<ActiveSpell["choice"]>();
	const needed = useMemo(() => (lasts ? choiceNow(spell) : null), [lasts, spell]);
	// Magic Weapon without a weapon it works on can still be cast on someone else's.
	const cantBeOnMe = !!needed && !needed.options.length;
	const onMe = wantsOnMe && !cantBeOnMe;
	const options = castOptions(state, spell, source);
	const held = state.combat?.concentration;
	const castable = options.some((o) => o.available);
	const waiting = onMe && !!needed && !choice;
	return (
		<View style={styles.castList}>
			{spell.concentration && held && held.spellId !== spell.id ? (
				<PopupText testID="spell-cast-replaces">Casting this ends your concentration on {held.name}.</PopupText>
			) : null}
			{/* Spent free casts are still listed, but don't say how to cast an unprepared spell. */}
			{options.length === 0 || (source.prepared === false && !castable) ? (
				<PopupText testID="spell-cast-none">
					{source.prepared === false ? "Prepare this spell to cast it." : "No slots of this level or higher."}
				</PopupText>
			) : null}
			{lasts && castable ? (
				<View style={styles.onMe}>
					<View style={styles.onMeText}>
						<Text style={[styles.pickName, { color: t.ink }]}>On me</Text>
						<Text style={[styles.pickSub, { color: t.muted }]}>{(cantBeOnMe && needed.none) || "Active on this character until it ends"}</Text>
					</View>
					<Switch value={onMe} onValueChange={setOnMe} disabled={cantBeOnMe} accessibilityLabel="On me" testID="spell-cast-on-me" />
				</View>
			) : null}
			{onMe && needed && castable ? <ChoiceChips title={needed.title} options={needed.options} value={choice?.value} onPick={setChoice} testID="spell-cast-choice" /> : null}
			{options.map((o, i) => (
				<Button
					key={i}
					label={o.label}
					variant={i === 0 ? "primary" : "secondary"}
					disabled={!o.available || waiting}
					onPress={() => {
						onCast();
						castWith(spell, o.choice, o.label, onMe ? { castLevel: slotLevel(o.choice.slotKey, source.pactLevel) ?? undefined, choice } : null);
					}}
					testID={`spell-cast-option-${i}`}
				/>
			))}
		</View>
	);
}

/**
 * The level of the slot a casting spends.
 *
 * @param slotKey - The slot pool ("3" or "pact"), or null for none.
 * @param pactLevel - The level of the character's pact slots, or null.
 * @returns The level, or null without a slot: then the spell is cast at its own level.
 */
function slotLevel(slotKey: string | null, pactLevel: number | null): number | null {
	if (slotKey === null) return null;
	return slotKey === "pact" ? pactLevel : Number(slotKey);
}

/**
 * Casts a spell the chosen way and logs it.
 *
 * Side effects: saves the character's state and adds a Roll history row.
 *
 * @param spell - The spell.
 * @param choice - Slot or free cast.
 * @param how - The option's label, for the log.
 * @param onMe - The slot level and choice when the spell also starts on the character, or null.
 */
function castWith(spell: ContentSpell, choice: CastOption["choice"], how: string, onMe: Pick<SpellStart, "castLevel" | "choice"> | null): void {
	const store = useCharacterStore.getState();
	const state = store.activeState;
	if (!state) return;
	// Only the count at the end of the label is left out of the log: a feature's name can have brackets too.
	const cast = castSpell(state, { ...choice, concentration: spell.concentration ? { spellId: spell.id, name: spell.name } : null });
	if (!cast) return;
	const next = onMe ? startOnCharacter(cast, spell, { ...onMe, castBy: "self", ...(spell.concentration ? { concentration: true } : {}) }) : cast;
	void store.saveState(next);
	void recordStateChange(
		{
			rollType: "cast",
			label: `Cast ${spell.name} (${how.replace(/\s*\([^()]*\)$/, "")})`,
			components: [],
			grandTotal: null,
			advantageState: null,
			rawD20Rolls: null,
			modifiers: null,
			context: { spellId: spell.id, slotKey: choice.slotKey },
		},
		state,
		next,
	);
}

/**
 * Opens the note shown when the prepare limit is reached.
 *
 * @param popup - The popup controller.
 * @param note - "6 of 6 spells prepared".
 * @param spellName - The spell tapped.
 * @returns Nothing.
 */
export function openPrepareLimit(popup: PopupController, note: string, spellName: string): void {
	popup.open({
		title: note,
		testID: "spell-limit",
		children: <PopupText>{`Unprepare a spell first, or long press to make ${spellName} always prepared.`}</PopupText>,
		actions: [{ label: "OK" }],
	});
}

/**
 * Opens the Add spell picker.
 *
 * Side effect: + Add saves the character's known spells.
 *
 * @param popup - The popup controller.
 * @param spells - Every spell row.
 * @param sources - The sources spells can be added to.
 * @param initialSourceId - The source selected at first.
 * @returns Nothing.
 */
export function openAddSpellPicker(popup: PopupController, spells: ContentSpell[], sources: SpellSource[], initialSourceId?: string): void {
	popup.open({
		title: "Add spell",
		subtitle: "Spellbook",
		testID: "add-spell",
		children: <AddSpellPanel popup={popup} spells={spells} sources={sources} initialSourceId={initialSourceId} />,
		actions: [{ label: "Done" }],
	});
}

/**
 * Opens the Swap window: the spells that can take the place of one picked for a feature. It starts on
 * the lists the feature names; "All spells" goes past them, and Remove takes the spell off with nothing in its place.
 *
 * Side effect: picking a spell, or Remove, saves the character's known spells.
 *
 * @param popup - The popup controller.
 * @param spells - Every spell row.
 * @param source - The class that has the spell.
 * @param spell - The spell to replace.
 * @param entry - Its known-spell entry.
 * @param listNames - The classes whose lists the feature allows; null when the feature isn't in the content.
 * @returns Nothing.
 */
export function openSwapSpell(popup: PopupController, spells: ContentSpell[], source: SpellSource, spell: ContentSpell, entry: KnownSpellEntry, listNames: string[] | null): void {
	/**
	 * The latest known spells, not the ones from when the window opened.
	 *
	 * @returns The known spells.
	 */
	const known = () => useCharacterStore.getState().activeState?.knownSpells ?? [];
	let close = () => {};
	/**
	 * Saves the known spells and closes the window. It stays open when that fails, to try again.
	 *
	 * @param next - The new list.
	 * @returns Resolves when saved, or when the error is shown.
	 */
	const save = async (next: KnownSpellEntry[]) => {
		try {
			await useCharacterStore.getState().updateKnownSpells(next);
			close();
		} catch {
			popup.open({ title: "Couldn't save", testID: "swap-spell-error", children: <PopupText>{`${spell.name} is still there. Try again.`}</PopupText>, actions: [{ label: "OK" }] });
		}
	};
	const feature = entry.pickedFor?.name ?? "Extra spell";
	close = popup.open({
		title: `Swap ${spell.name}`,
		subtitle: feature,
		testID: "swap-spell",
		children: (
			<AddSpellPanel
				popup={popup}
				spells={spells}
				sources={[source]}
				swap={{
					feature,
					listNames,
					onPick: (next) => void save(swapSpell(known(), entry, next)),
				}}
			/>
		),
		actions: [
			{ label: "Remove", variant: "secondary", closes: false, onPress: () => void save(removeSpell(known(), entry.contentId, source)) },
			{ label: "Cancel", variant: "secondary" },
		],
	});
}

/** Turns the Add spell list into a choice of one spell to swap in. */
export interface SwapChoice {
	/** The feature's name. */
	feature: string;
	/** The classes whose lists the feature allows; null when that isn't known, so every spell is offered. */
	listNames: string[] | null;
	/** Called with the spell picked. */
	onPick: (spell: ContentSpell) => void;
}

/**
 * The body of the Add spell picker and the Swap window.
 *
 * @param props.popup - The popup controller (for the detail card).
 * @param props.spells - Every spell row.
 * @param props.sources - The sources spells can be added to.
 * @param props.initialSourceId - The source selected at first.
 * @param props.swap - Picks one spell to swap in, in place of adding spells.
 * @returns The panel.
 */
export function AddSpellPanel({
	popup,
	spells,
	sources,
	initialSourceId,
	swap,
}: {
	popup: PopupController;
	spells: ContentSpell[];
	sources: SpellSource[];
	initialSourceId?: string;
	swap?: SwapChoice;
}) {
	const t = useTheme();
	const known = useCharacterStore((s) => s.activeState?.knownSpells ?? []);
	const updateKnownSpells = useCharacterStore((s) => s.updateKnownSpells);
	const [sourceId, setSourceId] = useState(initialSourceId ?? sources[0]?.id ?? "");
	const [query, setQuery] = useState("");
	const [scope, setScope] = useState<"list" | "all">(swap && !swap.listNames ? "all" : "list");
	const [level, setLevel] = useState<number | null>(null);
	const [ritual, setRitual] = useState(false);
	const [concentration, setConcentration] = useState(false);
	const source = sources.find((s) => s.id === sourceId) ?? sources[0];
	const isClass = source?.kind === "class";
	const listNames = swap?.listNames;
	/**
	 * Whether the rules let the source have a spell: it's on the class's list or, for a swap, on
	 * one of the feature's lists and of a level the class has slots for.
	 *
	 * @param sp - The spell.
	 * @returns True when they do.
	 */
	const allowed = useCallback(
		(sp: ContentSpell) => (listNames ? onNamedList(sp, listNames) && sp.level <= (source?.maxLevel ?? 0) : onClassList(sp, source?.id ?? "")),
		[listNames, source?.id, source?.maxLevel],
	);

	const matches = useMemo(() => {
		const q = query.trim().toLowerCase();
		return shownRows(spells)
			.filter(
				(sp) =>
					(!q || sp.name.toLowerCase().includes(q)) &&
					(level === null || sp.level === level) &&
					(!ritual || !!sp.ritual) &&
					(!concentration || !!sp.concentration) &&
					(scope === "all" || !isClass || allowed(sp)),
			)
			.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
	}, [spells, query, level, ritual, concentration, scope, isClass, allowed]);

	if (!source) {
		return <PopupText>No spellcasting source to add spells to yet.</PopupText>;
	}
	const sourceOptions: SegmentOption<string>[] = sources.map((s) => ({ value: s.id, label: s.name }));
	/**
	 * Adds a spell to the chosen source.
	 *
	 * Side effects: saves the known spells.
	 * @param sp - The spell.
	 */
	const add = (sp: ContentSpell) => void updateKnownSpells(addSpell(useCharacterStore.getState().activeState?.knownSpells ?? known, sp, source));
	/**
	 * What a row's button does: adds the spell, or swaps it in.
	 *
	 * Side effects: saves the known spells; a swap closes the window.
	 * @param sp - The spell.
	 */
	const pick = swap ? swap.onPick : add;
	const levels = [...new Set(spells.map((s) => s.level))].sort((a, b) => a - b);

	return (
		<View style={styles.panel}>
			<TextInput
				value={query}
				onChangeText={setQuery}
				placeholder="Search spells"
				placeholderTextColor={t.muted}
				style={[styles.input, { borderColor: t.border, backgroundColor: t.surface, color: t.ink }]}
				accessibilityLabel="Search spells"
				testID="add-spell-search"
			/>
			{sources.length > 1 ? (
				<View>
					<Text style={[styles.label, { color: t.accent, fontFamily: t.fontDisplay }]}>Add to</Text>
					<SegmentedControl options={sourceOptions} value={source.id} onChange={setSourceId} grow testID="add-spell-to" />
				</View>
			) : null}
			<View style={styles.chips}>
				{isClass && !(swap && !listNames) ? (
					<>
						<Chip label={swap ? swap.feature : `${source.name} list`} variant={scope === "list" ? "filled" : "outline"} onPress={() => setScope("list")} testID="add-spell-scope-list" />
						<Chip label={swap ? "All spells" : "All classes"} variant={scope === "all" ? "filled" : "outline"} onPress={() => setScope("all")} testID="add-spell-scope-all" />
					</>
				) : null}
				<Chip label="Ritual" variant={ritual ? "filled" : "outline"} onPress={() => setRitual(!ritual)} testID="add-spell-ritual" />
				<Chip label="Concentration" variant={concentration ? "filled" : "outline"} onPress={() => setConcentration(!concentration)} testID="add-spell-concentration" />
			</View>
			<View style={styles.chips}>
				<Chip label="Any level" variant={level === null ? "filled" : "outline"} onPress={() => setLevel(null)} testID="add-spell-level-any" />
				{levels.map((l) => (
					<Chip
						key={l}
						label={l === 0 ? "Cantrip" : String(l)}
						variant={level === l ? "filled" : "outline"}
						onPress={() => setLevel(level === l ? null : l)}
						testID={`add-spell-level-${l}`}
					/>
				))}
			</View>
			{matches.length === 0 ? (
				<Text testID="add-spell-none" style={[styles.none, { color: t.muted }]}>
					{query.trim() ? `No match for “${query.trim()}”.` : "No spells match these filters."}
				</Text>
			) : null}
			{matches.slice(0, PICKER_LIMIT).map((sp) => {
				const isKnown = isKnownIn(known, sp.id, source) || !!grantOf(source.granted ?? [], sp);
				const offList = isClass && !(swap && !listNames) && !allowed(sp);
				return (
					<View key={sp.id} style={[styles.pickRow, { borderBottomColor: t.border }]} testID={`add-spell-row-${sp.id}`}>
						<Touchable
							testID={`add-spell-row-${sp.id}-name`}
							accessibilityLabel={`${sp.name}, ${spellKindLine(sp)}`}
							accessibilityHint="Shows the spell"
							onPress={() =>
								openSpellDetail(popup, sp, isKnown ? {} : { add: { label: swap ? "Swap in" : `+ Add to ${source.name}`, onAdd: () => pick(sp) } })
							}
							style={styles.pickText}
						>
							<Text style={[styles.pickName, { color: t.ink }]}>{sp.name}</Text>
							<Text style={[styles.pickSub, { color: t.muted }]}>{spellKindLine(sp)}</Text>
						</Touchable>
						{offList ? <SpellTag label="off-list" /> : null}
						{isKnown ? (
							<Text style={[styles.knownMark, { color: t.muted }]} testID={`add-spell-row-${sp.id}-known`}>
								✓ Known
							</Text>
						) : (
							<Chip label={swap ? "Swap in" : "+ Add"} size="md" onPress={() => pick(sp)} testID={`add-spell-row-${sp.id}-add`} />
						)}
					</View>
				);
			})}
			{matches.length > PICKER_LIMIT ? (
				<Text style={[styles.none, { color: t.muted }]} testID="add-spell-more">
					{`${matches.length - PICKER_LIMIT} more; search or pick a level to narrow it down.`}
				</Text>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	castList: { gap: 8 },
	onMe: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 },
	onMeText: { flex: 1 },
	stat: { flexDirection: "row", gap: 8, paddingVertical: 2 },
	statLabel: { fontSize: 14, width: 104 },
	statValue: { flex: 1, fontFamily: FONTS.body, fontSize: 16 },
	rule: { height: StyleSheet.hairlineWidth, marginVertical: 8 },
	higher: { fontFamily: FONTS.body, fontSize: 16, marginTop: 8 },
	panel: { gap: 8 },
	input: { borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 12, paddingVertical: 8, fontFamily: FONTS.body, fontSize: 17 },
	label: { fontSize: 14, marginBottom: 4 },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	none: { fontFamily: FONTS.body, fontSize: 15, paddingVertical: 6 },
	pickRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth },
	pickText: { flex: 1 },
	pickName: { fontFamily: FONTS.bodySemiBold, fontSize: 17 },
	pickSub: { fontFamily: FONTS.bodyItalic, fontSize: 13 },
	knownMark: { fontFamily: FONTS.bodySemiBold, fontSize: 14 },
});
