/**
 * Home's Compendium tab (docs/UI_DESIGN.md, "Compendium tab"):
 *
 * - Tablet landscape: three columns: categories with counts and the source
 *   check boxes; the list (search, filter chips, rows); the entry.
 * - Tablet portrait: the list (with the categories as chips) and the entry.
 * - Phone: one at a time, with a back button.
 *
 * "Bookmarks" is the first category: with nothing searched it lists
 * Bookmarks and Recently viewed; a search there looks through every
 * category. An entry offers ☆ Bookmark, and Add to [character] ▾ for spells,
 * items and feats. Kinds the player can write have + New in their list and Copy
 * on every entry; the player's own entries have Edit and Delete too. Monster
 * attacks roll for a chosen character and are saved to their Roll history.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Chip, EmptyState, usePopup } from "../../components/ui";
import { Touchable } from "../../components/gestures";
import { Icon } from "../../components/icons/Icon";
import { ActionList } from "../../components/notes/notesShared";
import { EntryView } from "../../components/compendium/EntryView";
import { useCompendium, useSourcesWithContent } from "../../components/compendium/useCompendium";
import { addEntryToCharacter, openPickCharacter, showNotice } from "../../components/compendium/compendiumPopups";
import { openDeleteEntry } from "../../components/custom/customPopups";
import { useRoller } from "../../components/rolls/useRoller";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { useSettingsStore } from "../../store/settingsStore";
import { useCharacterStore } from "../../store/characterStore";
import { getByIds } from "../../db/contentDb";
import {
	canAddEntry,
	COMPENDIUM_CATEGORIES,
	DEFAULT_SOURCE_TOGGLES,
	categoryInfo,
	groupsOf,
	isBookmarked,
	jsonList,
	monsterAttack,
	pushRecent,
	resolveRefs,
	searchEntries,
	toggleBookmark,
	type CompendiumEntry,
	type MonsterAttack,
} from "../../engine/compendium";
import { customKindOf, isOwnEntry } from "../../engine/customEntries";
import type { RootStackParamList } from "../../navigation/types";
import type { Character, CompendiumCategory, CompendiumRef, ContentSourceKey } from "../../types/character";
import type { ContentAction, ContentMonster } from "../../types/content";

/** The list being shown: a category, or "home" (Bookmarks and Recently viewed). */
export type CompendiumView = CompendiumCategory | "home";

/** The source check boxes, in order. */
const SOURCE_BOXES: { key: ContentSourceKey; label: string }[] = [
	{ key: "srd", label: "SRD 5.2 (2024)" },
	{ key: "open5e", label: "Open5e" },
	{ key: "homebrew", label: "Homebrew" },
	{ key: "legacy2014", label: "Legacy 2014" },
];

/** How the page is laid out at a width. */
export type CompendiumLayout = "three" | "two" | "one";

/**
 * Picks the layout for a window size.
 *
 * @param width - Window width in points.
 * @param height - Window height in points; omitted, the window counts as landscape.
 * @returns Three columns from 1000 wide in landscape (a 12.9" iPad in portrait is 1024 wide but gets two), list + entry from 700, else one at a time.
 */
export function compendiumLayout(width: number, height = 0): CompendiumLayout {
	if (width >= 1000 && width > height) return "three";
	if (width >= 700) return "two";
	return "one";
}

/**
 * A test-id-friendly form of a filter chip ("CR 0–1" → "cr-0-1").
 *
 * @param label - The chip label.
 * @returns The slug.
 */
export function chipSlug(label: string): string {
	return label
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");
}

/**
 * The Compendium tab.
 *
 * Side effects: reads the content tables; opening an entry saves Recently
 * viewed; Bookmark saves the bookmarks; Add to and attack rolls write to the
 * chosen character; Delete deletes one of the player's own entries.
 *
 * @param props.open - An entry to open (one that was just written), with its category's list.
 * @param props.onOpened - Called once `open` is showing, to forget it.
 * @param props.onWrite - Opens the page for writing an entry: + New, Copy and Edit.
 * @returns The page.
 */
export function CompendiumPage({ open, onOpened, onWrite }: { open?: CompendiumRef; onOpened?: () => void; onWrite: (params: RootStackParamList["CustomEntry"]) => void }) {
	const t = useTheme();
	const insets = useSafeAreaInsets();
	const popup = usePopup();
	const roller = useRoller();
	const { width, height } = useWindowDimensions();
	const layout = compendiumLayout(width, height);
	const data = useCompendium();
	const withContent = useSourcesWithContent();
	const settings = useSettingsStore((s) => s.settings);
	const setSettings = useSettingsStore((s) => s.setSettings);
	const characters = useCharacterStore((s) => s.characters);
	const [view, setView] = useState<CompendiumView>("home");
	const [query, setQuery] = useState("");
	const [group, setGroup] = useState<string | null>(null);
	const [selected, setSelected] = useState<CompendiumRef | null>(null);
	const [rollFor, setRollFor] = useState<string | null>(null);
	const [rollSaveFailed, setRollSaveFailed] = useState<string | null>(null);

	const toggles = settings?.contentSources ?? DEFAULT_SOURCE_TOGGLES;
	const bookmarks = useMemo(() => settings?.compendiumBookmarks ?? [], [settings?.compendiumBookmarks]);
	const recent = useMemo(() => settings?.compendiumRecent ?? [], [settings?.compendiumRecent]);
	const allEntries = useMemo(() => COMPENDIUM_CATEGORIES.flatMap((c) => data.entries[c.key]), [data.entries]);
	const listEntries = view === "home" ? allEntries : data.entries[view];
	const groups = useMemo(() => (view === "home" ? [] : groupsOf(data.entries[view])), [view, data.entries]);
	const results = useMemo(() => searchEntries(listEntries, query, group), [listEntries, query, group]);

	// A source switch can take the chosen group away; drop the filter then, so the list isn't left empty.
	useEffect(() => {
		if (group !== null && !groups.includes(group)) setGroup(null);
	}, [group, groups]);
	const selectedEntry = selected ? data.entries[selected.category].find((e) => e.id === selected.id) ?? null : null;
	const selectedRow = selected ? data.rows[selected.category].get(selected.id) ?? null : null;

	/**
	 * Shows a list: a category or Bookmarks. Clears the search and filter chip.
	 *
	 * @param next - The list.
	 */
	const openView = (next: CompendiumView) => {
		setView(next);
		setQuery("");
		setGroup(null);
		if (layout === "one") setSelected(null);
	};

	/**
	 * Opens an entry and puts it first in Recently viewed.
	 *
	 * Side effect: saves Recently viewed.
	 *
	 * @param e - The entry.
	 */
	const openEntry = (e: CompendiumRef) => {
		const ref = { category: e.category, id: e.id };
		setSelected(ref);
		const next = pushRecent(useSettingsStore.getState().settings?.compendiumRecent ?? recent, ref);
		if (next !== recent) setSettings({ compendiumRecent: next }).catch(() => undefined);
	};

	// An entry that was just written opens in its category's list.
	useEffect(() => {
		if (!open) return;
		openView(open.category);
		openEntry(open);
		onOpened?.();
		// Only when there's another entry to open: the functions are new on every render.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open]);

	/**
	 * Adds or removes the open entry's bookmark.
	 *
	 * Side effect: saves the bookmarks.
	 */
	const flipBookmark = () => {
		if (!selected) return;
		setSettings({ compendiumBookmarks: toggleBookmark(bookmarks, selected) }).catch(() =>
			showNotice(popup, "Something went wrong", "Couldn't save the bookmark. Try again."),
		);
	};

	/**
	 * Switches a content source on or off.
	 *
	 * Side effect: saves the content source switches.
	 *
	 * @param key - The source.
	 */
	const flipSource = (key: ContentSourceKey) => {
		setSettings({ contentSources: { ...toggles, [key]: !toggles[key] } }).catch(() =>
			showNotice(popup, "Something went wrong", "Couldn't save the change. Try again."),
		);
	};

	/**
	 * Add to [character] ▾: picks a character (straight away when there's only one), then adds.
	 *
	 * Side effects: opens popups; saves the character.
	 */
	const addToCharacter = () => {
		if (!selectedEntry || !selectedRow) return;
		const playable = characters.filter((c) => !c.isDraft);
		/**
		 * Adds the entry to the chosen character.
		 *
		 * @param c - The character.
		 */
		const add = (c: Character) => void addEntryToCharacter(popup, selectedEntry, selectedRow, c);
		if (playable.length === 1) add(playable[0]);
		else openPickCharacter(popup, characters, `Add ${selectedEntry.name} to…`, add);
	};

	/**
	 * Rolls a monster attack for the character chosen to roll for, asking for one first.
	 *
	 * Side effects: opens popups; saves the roll to that character's Roll history,
 * and shows a note when that fails.
	 *
	 * @param attack - The attack.
	 */
	const rollAttack = useCallback(
		(attack: MonsterAttack) => {
			const monsterName = selectedEntry?.name ?? "Monster";
			/**
			 * Rolls for a character.
			 *
			 * @param characterId - Whose Roll history it goes in.
			 */
			const roll = (characterId: string) => {
				setRollSaveFailed(null);
				const name = characters.find((c) => c.id === characterId)?.name ?? "the character";
				/** Notes that the roll wasn't saved. */
				const onSaveError = () => setRollSaveFailed(name);
				roller.fastRoll({
					title: `${monsterName}: ${attack.name}`,
					kindLabel: "Attack roll",
					bonusLabel: "Attack bonus",
					kind: "attack",
					parts: [{ label: `${monsterName} to hit`, amount: attack.attackBonus }],
					rollType: "attack",
					testID: "compendium-roll",
					characterId,
					onSaveError,
					damage: attack.damage
						? {
								title: `${monsterName}: ${attack.name}`,
								spec: attack.damage,
								parts: [{ label: "Damage bonus", amount: attack.damage.modifier }],
								testID: "compendium-roll",
								characterId,
								onSaveError,
							}
						: undefined,
				});
			};
			const still = rollFor && characters.some((c) => c.id === rollFor && !c.isDraft) ? rollFor : null;
			if (still) roll(still);
			else
				openPickCharacter(popup, characters, "Roll for…", (c) => {
					setRollFor(c.id);
					roll(c.id);
				});
		},
		[characters, popup, rollFor, roller, selectedEntry?.name],
	);

	/**
	 * Roll attack: rolls the monster's only attack, or asks which.
	 *
	 * Side effects: reads the monster's actions; opens popups; saves the roll.
	 */
	const rollAnyAttack = () => {
		if (!selectedRow) return;
		const m = selectedRow as unknown as ContentMonster;
		const ids = [m.actionIds, m.bonusActionIds, m.reactionIds, m.legendaryActionIds].flatMap((raw) => jsonList(raw));
		getByIds<ContentAction>("contentActions", ids)
			.then((rows) => {
				const attacks = rows.map(monsterAttack).filter((a): a is MonsterAttack => !!a);
				if (attacks.length === 0) return showNotice(popup, m.name, `${m.name} has no attack rolls.`);
				if (attacks.length === 1) return rollAttack(attacks[0]);
				let close = () => {};
				close = popup.open({
					title: "Roll attack",
					subtitle: m.name,
					testID: "compendium-pick-attack",
					children: (
						<ActionList
							testID="compendium-pick-attack"
							rows={attacks.map((a, i) => ({ key: String(i), icon: "🎲", label: a.name, run: () => rollAttack(a) }))}
							onPick={(r) => {
								close();
								r.run();
							}}
						/>
					),
					actions: [{ label: "Cancel", variant: "secondary" }],
				});
			})
			.catch(() => showNotice(popup, "Something went wrong", "Couldn't read the attacks. Try again."));
	};

	/** The categories column (three-column layout), with the source check boxes. */
	const categoryColumn = () => (
		<ScrollView style={[styles.catColumn, { borderRightColor: t.border }]} contentContainerStyle={{ paddingBottom: 20, paddingLeft: insets.left }} testID="compendium-categories">
			<CategoryRow glyph="☆" label="Bookmarks" count={bookmarks.length} selected={view === "home"} onPress={() => openView("home")} testID="compendium-cat-home" />
			{COMPENDIUM_CATEGORIES.map((c) => (
				<CategoryRow
					key={c.key}
					glyph={c.glyph}
					label={c.label}
					count={data.entries[c.key].length}
					selected={view === c.key}
					onPress={() => openView(c.key)}
					testID={`compendium-cat-${c.key}`}
				/>
			))}
			<Text style={[styles.sourcesTitle, { color: t.muted, fontFamily: t.fontDisplay }]}>Sources</Text>
			{SOURCE_BOXES.map((s) => {
				const available = s.key !== "legacy2014" && !!withContent?.has(s.key);
				const checked = available && toggles[s.key];
				const note = s.key === "legacy2014" ? "coming soon" : available ? null : "no entries yet";
				return (
					<Touchable
						key={s.key}
						onPress={() => available && flipSource(s.key)}
						disabled={!available}
						accessibilityRole="checkbox"
						accessibilityLabel={note ? `${s.label}, ${note}` : s.label}
						accessibilityState={{ checked, disabled: !available }}
						style={[styles.sourceRow, { opacity: available ? 1 : 0.5 }]}
						testID={`compendium-source-${s.key}`}
					>
						<View style={[styles.box, { borderColor: t.accent, backgroundColor: checked ? t.accent : "transparent" }]}>
							{checked ? <Text style={styles.boxTick}>✓</Text> : null}
						</View>
						<Text style={[styles.sourceText, { color: t.ink }]}>
							{s.label}
							{note ? <Text style={{ color: t.muted }}>{` · ${note}`}</Text> : null}
						</Text>
					</Touchable>
				);
			})}
		</ScrollView>
	);

	/** The category chips across the top of the list (two-column layout). */
	const categoryChips = () => (
		<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipStrip} testID="compendium-category-chips">
			<Chip label="☆ Bookmarks" size="md" variant={view === "home" ? "filled" : "outline"} onPress={() => openView("home")} testID="compendium-cat-home" />
			{COMPENDIUM_CATEGORIES.map((c) => (
				<Chip key={c.key} label={c.label} size="md" variant={view === c.key ? "filled" : "outline"} onPress={() => openView(c.key)} testID={`compendium-cat-${c.key}`} />
			))}
		</ScrollView>
	);

	/** The Bookmarks list's sections, shown when nothing is searched. */
	const homeSections = () => {
		const marked = resolveRefs(bookmarks, data.entries);
		const seen = resolveRefs(recent, data.entries);
		return (
			<View testID="compendium-home">
				<Text accessibilityRole="header" style={[styles.sectionTitle, { color: t.accent, fontFamily: t.fontDisplay }]}>
					Bookmarks
				</Text>
				{marked.length === 0 ? (
					<Text style={[styles.hint, { color: t.muted }]} testID="compendium-no-bookmarks">
						Open an entry and tap ☆ Bookmark to keep it here.
					</Text>
				) : (
					marked.map((e) => <EntryRow key={`b-${e.category}-${e.id}`} entry={e} chip={categoryInfo(e.category).singular} selected={isSel(e)} onPress={() => openEntry(e)} testID={`compendium-bookmarked-${e.category}-${e.id}`} />)
				)}
				{seen.length ? (
					<>
						<Text accessibilityRole="header" style={[styles.subTitle, { color: t.muted, fontFamily: t.fontDisplay }]}>
							Recently viewed
						</Text>
						{seen.map((e) => (
							<EntryRow key={`r-${e.category}-${e.id}`} entry={e} chip={categoryInfo(e.category).singular} selected={isSel(e)} onPress={() => openEntry(e)} testID={`compendium-recent-${e.category}-${e.id}`} />
						))}
					</>
				) : null}
				{layout === "one" ? (
					<>
						<Text accessibilityRole="header" style={[styles.subTitle, { color: t.muted, fontFamily: t.fontDisplay }]}>
							Categories
						</Text>
						{COMPENDIUM_CATEGORIES.map((c) => (
							<CategoryRow key={c.key} glyph={c.glyph} label={c.label} count={data.entries[c.key].length} selected={false} onPress={() => openView(c.key)} testID={`compendium-cat-${c.key}`} />
						))}
					</>
				) : null}
			</View>
		);
	};

	/**
	 * Whether an entry is the open one.
	 *
	 * @param e - The entry.
	 * @returns True when selected.
	 */
	const isSel = (e: CompendiumEntry) => !!selected && selected.category === e.category && selected.id === e.id;

	/** The list column: search, chips, then the rows (or Bookmarks and Recently viewed). */
	const listColumn = () => {
		const searching = query.trim() !== "" || group !== null;
		const placeholder = view === "home" ? "Search everything" : `Search ${data.entries[view].length} ${categoryInfo(view).label.toLowerCase()}`;
		const showHome = view === "home" && !searching;
		const writes = view === "home" ? null : customKindOf(view);
		return (
			<View style={[layout === "one" ? styles.flex : styles.listColumn, { borderRightColor: t.border }]} testID="compendium-list">
				{layout === "one" && view !== "home" ? (
					<Touchable onPress={() => openView("home")} accessibilityRole="button" accessibilityLabel="Back to categories" style={styles.back} testID="compendium-back-categories">
						<Text style={[styles.backText, { color: t.accent }]}>‹ {categoryInfo(view).label}</Text>
					</Touchable>
				) : null}
				{layout === "two" ? categoryChips() : null}
				<View style={styles.listHead}>
					<View style={styles.searchRow}>
						<TextInput
							value={query}
							onChangeText={setQuery}
							placeholder={placeholder}
							placeholderTextColor={t.muted}
							accessibilityLabel={placeholder}
							returnKeyType="search"
							style={[styles.search, { borderColor: t.border, backgroundColor: t.surface, color: t.ink }]}
							testID="compendium-search"
						/>
						{writes ? <Button label="+ New" size="sm" onPress={() => onWrite({ kind: writes.kind })} testID="compendium-new" /> : null}
					</View>
					{groups.length ? (
						<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipStrip} keyboardShouldPersistTaps="handled">
							<Chip label="All" variant={group === null ? "filled" : "outline"} onPress={() => setGroup(null)} testID="compendium-chip-all" />
							{groups.map((g) => (
								<Chip key={g} label={g} variant={group === g ? "filled" : "outline"} onPress={() => setGroup(group === g ? null : g)} testID={`compendium-chip-${chipSlug(g)}`} />
							))}
						</ScrollView>
					) : null}
				</View>
				{showHome ? (
					<ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.listPad}>
						{homeSections()}
					</ScrollView>
				) : (
					<FlatList
						data={results}
						keyExtractor={(e) => `${e.category}-${e.id}`}
						keyboardShouldPersistTaps="handled"
						keyboardDismissMode="on-drag"
						contentContainerStyle={styles.listPad}
						initialNumToRender={20}
						renderItem={({ item }) => (
							<EntryRow
								entry={item}
								chip={view === "home" ? categoryInfo(item.category).singular : item.chip}
								selected={isSel(item)}
								onPress={() => openEntry(item)}
								testID={`compendium-row-${item.category}-${item.id}`}
							/>
						)}
						ListEmptyComponent={
							<Text style={[styles.hint, { color: t.muted }]} testID="compendium-none">
								{!data.loaded
									? "Loading…"
									: query.trim()
										? `No match for “${query.trim()}”.`
										: listEntries.length === 0
											? "Nothing here. Is its source switched off?"
											: "Nothing matches this filter."}
							</Text>
						}
					/>
				)}
			</View>
		);
	};

	/** The entry column: the card, then Bookmark and Add to or Roll attack. */
	const entryColumn = () => {
		if (!selectedEntry || !selectedRow) {
			return (
				<View style={styles.flex} testID="compendium-entry-empty">
					<EmptyState
						icon={<Icon category="menu" name="spells" size={34} color={t.accent} />}
						title="Pick an entry"
						message="Choose a category and an entry to read it here."
					/>
				</View>
			);
		}
		const marked = isBookmarked(bookmarks, selectedEntry);
		const playable = characters.filter((c) => !c.isDraft);
		const addLabel = playable.length === 1 ? `Add to ${playable[0].name || "hero"}` : "Add to… ▾";
		const rollName = characters.find((c) => c.id === rollFor)?.name;
		const writes = customKindOf(selectedEntry.category);
		return (
			<View style={styles.flex}>
				{layout === "one" ? (
					<Touchable onPress={() => setSelected(null)} accessibilityRole="button" accessibilityLabel="Back to the list" style={styles.back} testID="compendium-back">
						<Text style={[styles.backText, { color: t.accent }]}>‹ Back</Text>
					</Touchable>
				) : null}
				{/* Keyed by entry, so a new entry starts at its title with fresh detail state. */}
				<ScrollView key={`${selectedEntry.category}-${selectedEntry.id}`} style={styles.flex} contentContainerStyle={[styles.entryPad, { paddingRight: 20 + (layout === "one" ? 0 : insets.right) }]} testID="compendium-entry-scroll">
					<EntryView entry={selectedEntry} row={selectedRow} classNames={data.classNames} onAttack={selectedEntry.category === "monsters" ? rollAttack : undefined} />
				</ScrollView>
				{selectedEntry.category === "monsters" && rollName ? (
					<Touchable onPress={() => setRollFor(null)} accessibilityRole="button" accessibilityLabel={`Rolls go to ${rollName}. Change`} style={styles.rollFor} testID="compendium-rolls-for">
						<Text style={[styles.hint, { color: t.muted }]}>
							Rolls go to {rollName}'s Roll history · <Text style={{ color: t.accent }}>Change</Text>
						</Text>
					</Touchable>
				) : null}
				{selectedEntry.category === "monsters" && rollSaveFailed ? (
					<Text style={[styles.hint, styles.rollFor, { color: t.danger }]} testID="compendium-roll-save-error">
						Couldn't save that roll to {rollSaveFailed}'s Roll history.
					</Text>
				) : null}
				{writes ? (
					<View style={styles.ownRow}>
						<Button label="Copy" size="sm" variant="secondary" onPress={() => onWrite({ kind: writes.kind, copyOfId: selectedEntry.id })} testID="compendium-copy" />
						{isOwnEntry(selectedRow) ? (
							<>
								<Button label="Edit" size="sm" variant="secondary" onPress={() => onWrite({ kind: writes.kind, editId: selectedEntry.id })} testID="compendium-edit" />
								<Button label="Delete" size="sm" variant="secondary" onPress={() => void openDeleteEntry(popup, writes.kind, selectedEntry, () => setSelected(null))} testID="compendium-delete" />
							</>
						) : null}
					</View>
				) : null}
				<View style={[styles.footer, { borderTopColor: t.border, paddingRight: 16 + (layout === "one" ? 0 : insets.right) }]}>
					<Button label={marked ? "★ Bookmarked" : "☆ Bookmark"} variant="secondary" grow onPress={flipBookmark} testID="compendium-bookmark" />
					{canAddEntry(selectedEntry) ? <Button label={addLabel} grow onPress={addToCharacter} testID="compendium-add" /> : null}
					{selectedEntry.category === "monsters" ? <Button label="Roll attack" grow onPress={rollAnyAttack} testID="compendium-roll-attack" /> : null}
				</View>
			</View>
		);
	};

	const allOff = data.loaded && allEntries.length === 0;
	if (allOff && layout === "one") {
		return (
			<EmptyState
				icon={<Icon category="menu" name="spells" size={34} color={t.accent} />}
				title="No entries to show"
				message="Every content source is switched off. Turn one on in Settings → Content sources."
				testID="compendium-all-off"
			/>
		);
	}

	return (
		<View style={[styles.page, { backgroundColor: t.background }]} testID="compendium">
			{layout === "three" ? categoryColumn() : null}
			{/* A phone goes back to the list when the open entry is gone (deleted, or its source switched off). */}
			{layout !== "one" || !selectedEntry ? listColumn() : null}
			{layout !== "one" || selectedEntry ? entryColumn() : null}
		</View>
	);
}

/**
 * One category in the categories column: glyph, label and count.
 *
 * @param props.glyph - The glyph.
 * @param props.label - The label.
 * @param props.count - Entries shown.
 * @param props.selected - Highlights the row.
 * @param props.onPress - Opens the category.
 * @param props.testID - Test id.
 * @returns The row.
 */
function CategoryRow({ glyph, label, count, selected, onPress, testID }: { glyph: string; label: string; count: number; selected: boolean; onPress: () => void; testID: string }) {
	const t = useTheme();
	return (
		<Touchable
			onPress={onPress}
			accessibilityRole="button"
			accessibilityLabel={`${label}, ${count}`}
			accessibilityState={{ selected }}
			style={[styles.catRow, { borderLeftColor: selected ? t.accent : "transparent", backgroundColor: selected ? t.surface : "transparent" }]}
			testID={testID}
		>
			<Text style={[styles.glyph, { color: t.accent }]}>{glyph}</Text>
			<Text style={[styles.catLabel, { color: t.ink, fontFamily: selected ? FONTS.bodyBold : FONTS.body }]}>{label}</Text>
			<Text style={[styles.count, { color: t.muted }]}>{count}</Text>
		</Touchable>
	);
}

/**
 * One list row: name, italic second line, and a chip.
 *
 * @param props.entry - The entry.
 * @param props.chip - The chip's label.
 * @param props.selected - Highlights the row (the open entry).
 * @param props.onPress - Opens the entry.
 * @param props.testID - Test id.
 * @returns The row.
 */
function EntryRow({ entry, chip, selected, onPress, testID }: { entry: CompendiumEntry; chip: string; selected: boolean; onPress: () => void; testID: string }) {
	const t = useTheme();
	return (
		<Touchable
			onPress={onPress}
			accessibilityRole="button"
			accessibilityLabel={`${entry.name}, ${entry.sub}, ${chip}`}
			accessibilityState={{ selected }}
			style={[styles.row, { borderBottomColor: t.border, borderLeftColor: selected ? t.accent : "transparent", backgroundColor: selected ? t.surface : "transparent" }]}
			testID={testID}
		>
			<View style={styles.flex}>
				<Text style={[styles.rowName, { color: t.ink }]}>{entry.name}</Text>
				<Text style={[styles.rowSub, { color: t.muted }]} numberOfLines={1}>
					{entry.sub}
				</Text>
			</View>
			<Chip label={chip} />
		</Touchable>
	);
}

const styles = StyleSheet.create({
	page: { flex: 1, flexDirection: "row" },
	flex: { flex: 1 },
	catColumn: { width: 250, flexGrow: 0, borderRightWidth: StyleSheet.hairlineWidth },
	catRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 11, paddingHorizontal: 14, borderLeftWidth: 4 },
	glyph: { fontSize: 18, width: 22, textAlign: "center" },
	catLabel: { flex: 1, fontSize: 19 },
	count: { fontFamily: FONTS.body, fontSize: 15 },
	sourcesTitle: { fontSize: 15, marginTop: 18, marginBottom: 4, paddingHorizontal: 14 },
	sourceRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 7, paddingHorizontal: 14 },
	box: { width: 22, height: 22, borderWidth: 2, borderRadius: 4, alignItems: "center", justifyContent: "center" },
	boxTick: { color: "#FFFFFF", fontSize: 14, fontFamily: FONTS.bodyBold },
	sourceText: { flex: 1, fontFamily: FONTS.body, fontSize: 16 },
	listColumn: { width: 360, borderRightWidth: StyleSheet.hairlineWidth },
	listHead: { paddingHorizontal: 12, paddingTop: 10, gap: 8 },
	searchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
	search: { flex: 1, borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 12, paddingVertical: 9, fontFamily: FONTS.body, fontSize: 17 },
	chipStrip: { gap: 6, paddingHorizontal: 12, paddingVertical: 6, alignItems: "center" },
	listPad: { paddingBottom: 24, paddingTop: 6 },
	row: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderLeftWidth: 4 },
	rowName: { fontFamily: FONTS.bodySemiBold, fontSize: 18 },
	rowSub: { fontFamily: FONTS.bodyItalic, fontSize: 14 },
	sectionTitle: { fontSize: 24, paddingHorizontal: 12, marginTop: 6 },
	subTitle: { fontSize: 16, paddingHorizontal: 12, marginTop: 16, marginBottom: 2 },
	hint: { fontFamily: FONTS.body, fontSize: 15, paddingHorizontal: 12, paddingVertical: 8 },
	entryPad: { padding: 20 },
	footer: { flexDirection: "row", gap: 10, padding: 14, borderTopWidth: StyleSheet.hairlineWidth },
	ownRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 14, paddingVertical: 8 },
	back: { paddingHorizontal: 12, paddingVertical: 10 },
	backText: { fontFamily: FONTS.bodySemiBold, fontSize: 18 },
	rollFor: { paddingHorizontal: 8 },
});
