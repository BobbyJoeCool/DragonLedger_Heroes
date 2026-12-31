/**
 * The Spells pane (docs/UI_DESIGN.md, "Spells pane"): the Spellbook, grouped
 * by where spells come from, each source under a sticky header with its
 * casting stats, then by spell level with slot pips; or All together, one
 * list by level under a pinned bar of source stats.
 */

import React, { useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { EmptyState, Pips, SegmentedControl, TaperedDivider, usePopup, type SegmentOption } from "../../components/ui";
import { Touchable } from "../../components/gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { useCharacterContent } from "../../components/character/useCharacterContent";
import { useSpellContent } from "../../components/spells/useSpellContent";
import { SpellLegend, SpellRowView } from "../../components/spells/SpellRowView";
import { openAddSpellPicker, openPrepareLimit, openSpellDetail, openSwapSpell } from "../../components/spells/spellPopups";
import {
	allTogether,
	buildSpellbook,
	levelName,
	removeSpell,
	slotLevelsFor,
	usesPactSlots,
	withSlotLevels,
	toggleAlwaysPrepared,
	togglePrepared,
	type SourceSpells,
	type SpellFilter,
	type SpellLevelGroup,
	type SpellRow,
	type SpellSource,
} from "../../engine/spellbook";
import { learnedSpells } from "../../engine/builder";
import { numberKeys } from "../../engine/byHand";
import type { Breakdown } from "../../engine/sheetStats";
import { classSlotsFor } from "../../data/classSlots";
import { MAX_PIPS, ResourceTracker } from "../../components/ui/Pips";
import { ByHand, HandMark, handWords, type HandNumber } from "../../components/character/numberByHand";
import { openSource } from "../../components/notes/sourcePopups";
import { BreakdownTable, PopupText } from "../../components/rolls/RollViews";
import { setFreeCastsUsed } from "../../engine/freeCasts";
import { signed } from "../../engine/rolls";
import type { KnownSpellEntry } from "../../types/character";

/** The view switch. */
const VIEW_OPTIONS: SegmentOption<"bySource" | "together">[] = [
	{ value: "bySource", label: "By source" },
	{ value: "together", label: "All together" },
];

/** The filter switch. */
const FILTER_OPTIONS: SegmentOption<SpellFilter>[] = [
	{ value: "all", label: "All" },
	{ value: "prepared", label: "Prepared" },
	{ value: "known", label: "Known" },
];

/**
 * A source's save DC, spell attack bonus and prepared count as chips. A long press shows where a
 * number comes from, and sets it by hand.
 *
 * @param props.source - The source.
 * @param props.idPrefix - Test id prefix; each chip adds "-dc", "-attack" or "-prepared".
 * @param props.short - Shorter labels, for All together's one line per source.
 * @returns The chips.
 */
function SourceNumbers({ source, idPrefix, short = false }: { source: SpellSource; idPrefix: string; short?: boolean }) {
	const t = useTheme();
	const popup = usePopup();
	const { numbers, prepared } = source;
	/**
	 * One outlined stat chip. A long press shows where its number comes from.
	 *
	 * @param label - Its text.
	 * @param id - Test id suffix.
	 * @param number - The number in it.
	 * @param breakdown - Where the number comes from, or null when it's from the class table.
	 * @returns The chip.
	 */
	const chip = (label: string, id: string, number: HandNumber, breakdown: Breakdown | null) => (
		<Touchable
			onLongPress={() =>
				popup.open({
					title: number.name,
					subtitle: source.name,
					testID: "spell-number",
					children: (
						<View>
							{breakdown ? (
								<BreakdownTable parts={breakdown.parts} totalLabel={number.name} total={breakdown.total} unsigned={!number.signed} onSource={(s) => openSource(popup, s)} testID="spell-number-breakdown" />
							) : (
								<PopupText>{`How many spells the ${source.name} table lets you prepare at your level.`}</PopupText>
							)}
							<ByHand popup={popup} number={number} />
						</View>
					),
				})
			}
			longPressLabel="Show where it comes from"
			accessibilityLabel={`${label}${handWords(number.worked)}`}
			style={[styles.statChip, { borderColor: t.surface }]}
			testID={`${idPrefix}-${id}`}
		>
			<Text style={[styles.statChipText, { color: t.surface }]}>
				{label}
				<HandMark worked={number.worked} size={12} />
			</Text>
		</Touchable>
	);
	return (
		<>
			{numbers
				? chip(`${short ? "DC" : "Save DC"} ${source.saveDc}`, "dc", { key: numberKeys.spellDc(source.id), name: `${source.name} spell save DC`, value: source.saveDc, worked: numbers.saveDc.worked }, numbers.saveDc)
				: null}
			{numbers
				? chip(
						short ? signed(source.attackBonus) : `Attack ${signed(source.attackBonus)}`,
						"attack",
						{ key: numberKeys.spellAttack(source.id), name: `${source.name} spell attack bonus`, value: source.attackBonus, worked: numbers.attack.worked, signed: true },
						numbers.attack,
					)
				: null}
			{prepared
				? chip(
						short ? `Prepared ${prepared.count}/${prepared.max}` : `Prepared ${prepared.count} / ${prepared.max}`,
						"prepared",
						{ key: numberKeys.prepared(source.id), name: `${source.name} prepared spells`, value: prepared.max, worked: prepared.worked },
						null,
					)
				: null}
		</>
	);
}

/**
 * A source's sticky header: name, kind chip and stat chips.
 *
 * @param props.source - The source.
 * @param props.speciesName - The species name, for the SPECIES chip.
 * @returns The header.
 */
function SourceHeader({ source, speciesName }: { source: SpellSource; speciesName: string | null }) {
	const t = useTheme();
	const title = source.subclassName ? `${source.name} · ${source.subclassName}` : source.name;
	const kind = source.kind !== "species" ? source.kind.toUpperCase() : `SPECIES${speciesName ? ` · ${speciesName.toUpperCase()}` : ""}`;
	return (
		<View style={[styles.sourceHeader, { backgroundColor: t.accent }]} testID={`spell-source-${source.id}`}>
			<View style={styles.sourceTitleRow}>
				<Text style={[styles.sourceTitle, { color: t.surface, fontFamily: t.fontDisplay }]} accessibilityRole="header">
					{title}
				</Text>
				<View style={[styles.kindChip, { borderColor: t.surface }]}>
					<Text style={[styles.kindText, { color: t.surface }]}>{kind}</Text>
				</View>
			</View>
			<View style={styles.statChips}>
				<View style={[styles.statChip, { borderColor: t.surface }]}>
					<Text style={[styles.statChipText, { color: t.surface }]}>{source.ability}</Text>
				</View>
				<SourceNumbers source={source} idPrefix={`spell-source-${source.id}`} />
			</View>
		</View>
	);
}

/**
 * Renders the Spells pane for the active character.
 *
 * Side effects: loads content rows; preparing, starring, adding, swapping, removing and
 * spending slots or free casts save the character's state.
 *
 * @returns The pane, or a spinner until the character and its content load.
 */
export function SpellsPane() {
	const t = useTheme();
	const popup = usePopup();
	const content = useCharacterContent();
	const spellContent = useSpellContent(content.classes);
	const state = useCharacterStore((s) => s.activeState);
	const classes = useCharacterStore((s) => s.activeClasses);
	const scores = useCharacterStore((s) => s.effectiveScores);
	const effects = useCharacterStore((s) => s.resolvedEffects);
	const level = useCharacterStore((s) => s.characterLevel);
	const updateKnownSpells = useCharacterStore((s) => s.updateKnownSpells);
	const updateSpellSlots = useCharacterStore((s) => s.updateSpellSlots);
	const [view, setView] = useState<"bySource" | "together">("bySource");
	const [filter, setFilter] = useState<SpellFilter>("all");
	const [expanded, setExpanded] = useState<Set<string>>(new Set());

	if (!state || !scores || !effects || !content.loaded || !spellContent.loaded) {
		return (
			<View style={styles.center}>
				<ActivityIndicator color={t.accent} testID="spells-pane-loading" />
			</View>
		);
	}

	const speciesName = content.race?.name ?? null;
	const byHand = state.numberOverrides;
	const book = buildSpellbook(
		{
			known: state.knownSpells,
			classes,
			classRows: content.classes,
			subclassRows: spellContent.subclasses,
			features: spellContent.features,
			spells: spellContent.spells,
			scores,
			level,
			speciesName,
			byHand,
			effects,
		},
		filter,
	);
	const sources = book.map((b) => b.source);
	// The picker can always add species spells, even for a character with no spellcasting class.
	const pickerSources: SpellSource[] = sources.some((s) => s.kind === "species")
		? sources
		: [...sources, { ...speciesSourceStub(speciesName) }];
	/**
	 * What to call the source of free casts saved without a name.
	 *
	 * @param entry - The spell's entry.
	 * @returns The class or species name.
	 */
	const sourceNameOf = (entry: KnownSpellEntry) =>
		entry.source === "class" ? (content.classes[entry.sourceClassId ?? ""]?.name ?? null) : (speciesName ?? "Species");
	/**
	 * The latest known spells from the store (not the render-time copy, so quick taps don't undo each other).
	 *
	 * @returns The known spells.
	 */
	const known = () => useCharacterStore.getState().activeState?.knownSpells ?? [];

	/**
	 * Tap on a state icon: prepares or unprepares, or explains the limit.
	 *
	 * Side effects: saves the known spells, or opens the limit popup.
	 * @param row - The row.
	 * @param source - Its source.
	 */
	const toggle = (row: SpellRow, source: SpellSource) => {
		const res = togglePrepared(known(), row, source);
		if (res.blocked) openPrepareLimit(popup, res.note, row.spell.name);
		else if (res.known !== known()) void updateKnownSpells(res.known);
	};
	/**
	 * Long press on a state icon: stars or unstars; a granted spell shows where it comes from.
	 *
	 * Side effects: saves the known spells, or opens the detail card.
	 * @param row - The row.
	 * @param source - Its source.
	 */
	const longToggle = (row: SpellRow, source: SpellSource) => {
		if (row.entry?.pickedFor) {
			detail(row, source);
			return;
		}
		if (row.grantedBy) {
			openSpellDetail(popup, row.spell, { note: `Always prepared: ${row.grantedBy}` });
			return;
		}
		const next = toggleAlwaysPrepared(known(), row, source);
		if (next !== known()) void updateKnownSpells(next);
	};
	/**
	 * Opens the Swap window for a spell the player picked for a feature.
	 *
	 * Side effects: opens a popup, which saves the known spells.
	 * @param row - The row.
	 * @param source - Its source.
	 * @param entry - The row's entry, picked for a feature.
	 */
	const swap = (row: SpellRow, source: SpellSource, entry: KnownSpellEntry) => {
		const feature = spellContent.features[entry.pickedFor?.featureId ?? ""];
		openSwapSpell(popup, spellContent.spells, source, row.spell, entry, learnedSpells(feature?.description)?.listNames ?? null);
	};
	/**
	 * Opens a spell's detail card, with Cast, Remove for spells the character added, and Swap for ones picked for a feature.
	 *
	 * Side effects: opens a popup; Remove saves the known spells; Swap and Cast open their own windows.
	 * @param row - The row.
	 * @param source - Its source.
	 */
	const detail = (row: SpellRow, source: SpellSource) =>
		openSpellDetail(popup, row.spell, {
			note: row.grantedBy ? `Always prepared: ${row.grantedBy}` : undefined,
			cast: {
				// The character's pact slot level, whichever source the spell is from (2024 multiclassing).
				pactLevel: sources.find((s) => usesPactSlots(s))?.maxLevel ?? null,
				pactFirst: usesPactSlots(source),
				species: source.kind !== "class",
				sourceNameOf,
				prepared: row.state !== "unprepared",
				// 2024 Wizards cast rituals from their spellbook without preparing them.
				unpreparedRitual: row.known && /wizard$/i.test(source.id),
			},
			onRemove: row.entry && !row.grantedBy ? () => void updateKnownSpells(removeSpell(known(), row.spell.id, source)) : undefined,
			onSwap: row.entry?.pickedFor ? () => swap(row, source, row.entry!) : undefined,
		});
	/**
	 * The source a row belongs to.
	 *
	 * @param row - The row.
	 * @returns Its source.
	 */
	const sourceOf = (row: SpellRow) => sources.find((s) => s.id === row.sourceId)!;

	/**
	 * Renders one spell row wired to the pane's actions.
	 *
	 * @param row - The row.
	 * @param badge - The badge text, or null.
	 * @returns The row.
	 */
	const renderRow = (row: SpellRow, badge: string | null) => {
		const source = sourceOf(row);
		const entry = row.entry;
		return (
			<SpellRowView
				key={`${row.sourceId}-${row.spell.id}`}
				row={row}
				badge={badge}
				onToggle={() => toggle(row, source)}
				onLongToggle={() => longToggle(row, source)}
				onDetail={() => detail(row, source)}
				onFreeCasts={
					entry?.freeCasts ? (index, left) => void updateKnownSpells(setFreeCastsUsed(known(), entry, index, entry.freeCasts![index].max - left)) : undefined
				}
			/>
		);
	};

	/**
	 * The right side of a level line: slot pips for class spells, or a note for species and feat spells.
	 *
	 * @param source - The source (null in All together, where slots are shared).
	 * @param group - The level.
	 * @returns The element, or null.
	 */
	const levelRight = (source: SpellSource | null, group: SpellLevelGroup) => {
		if (source && source.kind !== "class") {
			// How many free casts each spell of this level has; a note is only right when they all have the same.
			const counts = new Set([...group.rows, ...group.hidden].map((r) => (r.entry?.freeCasts ?? []).reduce((sum, c) => sum + c.max, 0)));
			const [each] = counts;
			if (group.level > 0 && (counts.size !== 1 || each === 0)) return null;
			const text = group.level === 0 ? "at will" : `${each} free cast${each === 1 ? "" : "s"} per long rest`;
			return <Text style={[styles.levelNote, { color: t.muted }]}>{text}</Text>;
		}
		if (group.level === 0) return <Text style={[styles.levelNote, { color: t.muted }]}>at will</Text>;
		const key = source && usesPactSlots(source) ? "pact" : String(group.level);
		return slotPips(key, `${levelName(group.level)} slots`, `spell-slots-${source?.id ?? "all"}-${group.level}`);
	};

	/**
	 * Pips for one slot pool; tapping one spends or restores a slot.
	 *
	 * Side effects: saves the character's slots.
	 *
	 * @param key - The pool's key in spellSlots ("1"…"9" or "pact").
	 * @param label - Accessibility label.
	 * @param testID - Test id prefix for the pips.
	 * @returns The pips, or null when the pool is empty.
	 */
	const slotPips = (key: string, label: string, testID: string) => {
		const slot = state.spellSlots[key];
		const setByHand = numberKeys.slots(key) in byHand;
		if (!slot || (slot.max === 0 && !setByHand)) return null;
		/**
		 * Saves how many slots are left.
		 *
		 * Side effect: saves the character's slots.
		 *
		 * @param current - Slots left.
		 */
		const change = (current: number) => {
			const slots = useCharacterStore.getState().activeState?.spellSlots ?? {};
			const { over, ...pool } = slots[key];
			// A slot given back by hand starts over: used slots hidden by a lower maximum are forgotten.
			void updateSpellSlots({ ...slots, [key]: { ...pool, current, ...(over && current <= pool.current ? { over } : {}) } });
		};
		return (
			<View style={styles.slots}>
				{slot.max === 0 ? (
					<Text style={[styles.levelNote, { color: t.muted }]}>no slots</Text>
				) : slot.max > MAX_PIPS ? (
					// Only a pool set by hand is this big.
					<ResourceTracker current={slot.current} max={slot.max} label={label} onChange={change} testID={testID} />
				) : (
					<Pips current={slot.current} max={slot.max} size={16} label={label} onChange={change} testID={testID} />
				)}
				{setByHand ? (
					<Text accessibilityLabel="Set by hand" style={{ color: t.muted }}>
						<HandMark worked={slot.max} />
					</Text>
				) : null}
			</View>
		);
	};

	/**
	 * Opens how many slots a pool has, where it can be set by hand.
	 *
	 * Side effects: reads the class rows for what the classes give; opens a popup.
	 *
	 * @param key - The pool's key in spellSlots.
	 * @param name - The pool's name ("1st Level slots").
	 * @returns Resolves when the popup is open.
	 */
	const openSlots = async (key: string, name: string) => {
		const slot = useCharacterStore.getState().activeState?.spellSlots[key];
		if (!slot) return;
		const own = numberKeys.slots(key);
		// Without the class rows the popup still opens, to change or clear the number.
		const before = slot.own;
		const worked = own in byHand ? ((before !== undefined ? before : (await classSlotsFor(classes, byHand, {}).catch((): typeof state.spellSlots => ({})))[key]?.max) ?? 0) : undefined;
		popup.open({
			title: name,
			subtitle: `${slot.current} of ${slot.max} left`,
			testID: "spell-slots",
			children: (
				<View>
					<PopupText>Your class levels decide how many you have. Tap a pip to use a slot or get one back.</PopupText>
					<ByHand popup={popup} number={{ key: own, name, value: slot.max, worked }} label="Set how many by hand" />
				</View>
			),
		});
	};

	/**
	 * Renders a level: its line (name and slots or note), its rows and the "+ N more" control.
	 *
	 * @param group - The level group.
	 * @param source - The source, or null in All together.
	 * @param badgeFor - The badge for each row.
	 * @returns The block.
	 */
	const levelBlock = (group: SpellLevelGroup, source: SpellSource | null, badgeFor: (r: SpellRow) => string | null) => {
		const key = `${source?.id ?? "all"}-${group.level}`;
		const pool = source && usesPactSlots(source) ? "pact" : String(group.level);
		const open = expanded.has(key);
		const rows = open ? [...group.rows, ...group.hidden] : group.rows;
		return (
			<View key={key} testID={`spell-level-${key}`}>
				<View style={styles.levelLine}>
					<Touchable
						// Cantrips have no slots, and neither do species and feat spells.
						onLongPress={state.spellSlots[pool] && group.level > 0 && (!source || source.kind === "class") ? () => void openSlots(pool, pool === "pact" ? "Pact slots" : `${levelName(group.level)} slots`) : undefined}
						longPressLabel="Show how many slots"
						testID={`spell-level-${key}-title`}
					>
						<Text style={[styles.levelTitle, { color: t.accent, fontFamily: t.fontDisplay }]}>{levelName(group.level)}</Text>
					</Touchable>
					{levelRight(source, group)}
				</View>
				<View style={[styles.levelRule, { backgroundColor: t.accent }]} />
				{rows.map((r) => renderRow(r, badgeFor(r)))}
				{!open && group.hidden.length ? (
					<Touchable
						testID={`spell-more-${key}`}
						accessibilityLabel={`Show ${group.hidden.length} more`}
						onPress={() => setExpanded(new Set(expanded).add(key))}
						style={styles.more}
					>
						<Text style={[styles.moreText, { color: t.accent }]}>
							{`+ ${group.hidden.length} more ${levelName(group.level).replace(" Level", "-level")} ${source?.name ?? ""} spells`}
						</Text>
					</Touchable>
				) : null}
			</View>
		);
	};

	// Children of the ScrollView; sticky ones are recorded by index.
	const children: React.ReactElement[] = [];
	const sticky: number[] = [];
	children.push(
		<View key="top" style={styles.top}>
			<View style={styles.titleRow}>
				<Text style={[styles.title, { color: t.accent, fontFamily: t.fontDisplay }]} accessibilityRole="header">
					Spellbook
				</Text>
				<Touchable
					testID="spells-add"
					accessibilityLabel="Add spell"
					onPress={() => openAddSpellPicker(popup, spellContent.spells, pickerSources)}
					style={styles.plus}
				>
					<Text style={[styles.plusText, { color: t.accent }]}>+</Text>
				</Touchable>
			</View>
			<TaperedDivider />
			<View style={styles.switches}>
				<SegmentedControl options={VIEW_OPTIONS} value={view} onChange={setView} testID="spells-view" />
				<SegmentedControl options={FILTER_OPTIONS} value={filter} onChange={setFilter} testID="spells-filter" />
			</View>
		</View>,
	);

	const hasRows = book.some((b) => b.levels.length > 0);
	if (book.length === 0) {
		children.push(
			<EmptyState
				key="empty"
				title="No spells yet"
				message="Spells from your class, subclass or species show up here."
				actions={[{ label: "+ Add a spell", onPress: () => openAddSpellPicker(popup, spellContent.spells, pickerSources) }]}
				testID="spells-empty"
			/>,
		);
	} else if (view === "bySource") {
		for (const b of book) {
			const levels = withSlotLevels(b.levels, slotLevelsFor(b.source, state.spellSlots, byHand));
			sticky.push(children.length);
			children.push(<SourceHeader key={`h-${b.source.id}`} source={b.source} speciesName={speciesName} />);
			children.push(
				<View key={`b-${b.source.id}`} style={styles.body}>
					{levels.length ? (
						levels.map((g) => levelBlock(g, b.source, (r) => (r.fromSubclass ? b.source.subclassBadge : null)))
					) : (
						<Text style={[styles.none, { color: t.muted }]}>{filter === "all" ? "No spells yet." : "None match this filter."}</Text>
					)}
				</View>,
			);
		}
	} else {
		sticky.push(children.length);
		children.push(
			<PinnedBar
				key="pinned"
				book={book}
				pactPips={(source) =>
					usesPactSlots(source) && state.spellSlots.pact ? (
						<>
							<Touchable onLongPress={() => void openSlots("pact", "Pact slots")} longPressLabel="Show how many slots" hitSlop={10} testID="spell-slots-pact-title">
								<Text style={[styles.pinnedBadgeText, { color: t.accent }]}>Pact</Text>
							</Touchable>
							{slotPips("pact", "Pact slots", "spell-slots-pact")}
						</>
					) : null
				}
			/>,
		);
		children.push(
			<View key="together" style={styles.body}>
				{withSlotLevels(allTogether(book), slotLevelsFor(null, state.spellSlots, byHand)).map((g) =>
					levelBlock(g, null, (r) => {
						const s = sourceOf(r);
						return s.kind === "species" ? speciesName ?? s.name : r.fromSubclass && s.subclassBadge ? `${s.name} · ${s.subclassBadge}` : s.name;
					}),
				)}
				{!hasRows ? <Text style={[styles.none, { color: t.muted }]}>None match this filter.</Text> : null}
			</View>,
		);
	}
	children.push(<SpellLegend key="legend" />);

	return (
		<ScrollView testID="spells-pane" stickyHeaderIndices={sticky} contentContainerStyle={styles.content}>
			{children}
		</ScrollView>
	);
}

/**
 * The All together view's pinned bar: one stats line per source, with the same number chips as By source's headers.
 *
 * Pact Magic slots don't belong to a spell level, so a Warlock's pact pips sit on its line here.
 *
 * @param props.book - The spellbook.
 * @param props.pactPips - The pact slot pips for a source, or null.
 * @returns The bar.
 */
function PinnedBar({ book, pactPips }: { book: SourceSpells[]; pactPips: (source: SpellSource) => React.ReactNode }) {
	const t = useTheme();
	return (
		<View style={[styles.pinned, { backgroundColor: t.accent }]} testID="spells-pinned">
			{book.map(({ source }) => {
				const pips = pactPips(source);
				const parts = [source.ability, source.kind !== "class" ? "free casts" : source.subclassName].filter(Boolean);
				return (
					<View key={source.id} style={styles.pinnedLine}>
						<View style={[styles.pinnedBadge, { borderColor: t.surface, backgroundColor: t.surface }]}>
							<Text style={[styles.pinnedBadgeText, { color: t.accent }]}>{source.name}</Text>
						</View>
						<Text style={[styles.pinnedText, { color: t.surface }]} numberOfLines={1}>
							{parts.join(" · ")}
						</Text>
						<SourceNumbers source={source} idPrefix={`spell-pinned-${source.id}`} short />
						{pips ? <View style={[styles.pinnedPips, { backgroundColor: t.surface }]}>{pips}</View> : null}
					</View>
				);
			})}
		</View>
	);
}

/**
 * A species source for the picker when the character has no species spells yet.
 *
 * @param speciesName - The species name, or null.
 * @returns The source (its stats are unused by the picker).
 */
function speciesSourceStub(speciesName: string | null): SpellSource {
	return {
		id: "species",
		kind: "species",
		name: speciesName ?? "Species",
		subclassName: null,
		subclassBadge: null,
		ability: "CHA",
		saveDc: 0,
		attackBonus: 0,
		prepared: null,
		fullList: false,
		maxLevel: 9,
	};
}

const styles = StyleSheet.create({
	center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
	// Room at the end so the last row can scroll clear of the floating dice button.
	content: { paddingBottom: 96 },
	top: { paddingHorizontal: 12, paddingTop: 12 },
	titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
	title: { fontSize: 24 },
	plus: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
	plusText: { fontSize: 32, lineHeight: 36 },
	switches: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8, marginVertical: 8 },
	sourceHeader: { paddingHorizontal: 12, paddingVertical: 8, gap: 6 },
	sourceTitleRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
	sourceTitle: { fontSize: 20 },
	kindChip: { borderWidth: 1, borderRadius: radii.full, paddingHorizontal: 8 },
	kindText: { fontFamily: FONTS.bodySemiBold, fontSize: 11, letterSpacing: 1 },
	statChips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	statChip: { borderWidth: 1, borderRadius: radii.full, paddingHorizontal: 10, paddingVertical: 1 },
	statChipText: { fontFamily: FONTS.bodySemiBold, fontSize: 14 },
	body: { paddingHorizontal: 12, paddingBottom: 8 },
	levelLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 },
	levelTitle: { fontSize: 18 },
	slots: { flexDirection: "row", alignItems: "center" },
	levelNote: { fontFamily: FONTS.bodyItalic, fontSize: 14 },
	levelRule: { height: 1.5, marginTop: 2 },
	more: { paddingVertical: 10, paddingLeft: 48 },
	moreText: { fontFamily: FONTS.bodyItalic, fontSize: 16 },
	none: { fontFamily: FONTS.body, fontSize: 15, paddingVertical: 8 },
	pinned: { paddingHorizontal: 12, paddingVertical: 6, gap: 4 },
	// Wraps: a long subclass name and three chips don't fit on a phone's line.
	pinnedLine: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8, rowGap: 4 },
	pinnedBadge: { borderWidth: 1, borderRadius: radii.full, paddingHorizontal: 8 },
	pinnedBadgeText: { fontFamily: FONTS.bodyBold, fontSize: 12 },
	pinnedPips: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: radii.full, paddingHorizontal: 6, paddingVertical: 3 },
	pinnedText: { flexShrink: 1, fontFamily: FONTS.bodySemiBold, fontSize: 14 },
});
