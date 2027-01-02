/**
 * Home: a top bar with the Characters, Compendium and Settings tabs, the tab's
 * page, and a bottom bar with the wordmark, + CREATE NEW and the database pill.
 * The Characters tab shows each character as a trading card in a grid.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, Keyboard, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { portraitAddress } from "../../data/portraits";
import { useCharacterStore } from "../../store/characterStore";
import { useEntitlementStore } from "../../store/entitlementStore";
import { useSettingsStore } from "../../store/settingsStore";
import { canCreateCharacter } from "../../purchases/entitlements";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { Touchable } from "../../components/gestures";
import { Button, EmptyState, usePopup, type PopupController } from "../../components/ui";
import { Icon } from "../../components/icons/Icon";
import { ActionList } from "../../components/notes/notesShared";
import { DownloadBar } from "../../components/home/DownloadBar";
import { CharacterCard } from "../../components/home/CharacterCard";
import { openCardColor, openCardMenu, openCreateNew, openDeleteCharacter, openEditCard } from "../../components/home/homePopups";
import { openPickKind } from "../../components/custom/customPopups";
import { useCardNames } from "../../components/home/useCardNames";
import { classIconKey } from "../../components/sheet/SheetHeader";
import { shareCharacters, exportTitle } from "../../data/characterExport";
import { getImportedCharacterIds } from "../../db/characterDb";
import {
	HOME_SORTS,
	cardColorOf,
	cardMarbleOf,
	cardText,
	gridColumns,
	moveInOrder,
	searchCharacters,
	sortCharacters,
	type HomeSort,
} from "../../engine/home";
import { SettingsPage } from "../settings/SettingsPage";
import { CompendiumPage } from "../compendium/CompendiumPage";
import type { RootStackProps } from "../../navigation/types";
import type { Character } from "../../types/character";

const LOGO_WORDMARK = require("../../../assets/brand/logo-wordmark.png");
const EMBLEM = require("../../../assets/brand/emblem.png");

/** Home's tabs. */
export type HomeTab = "characters" | "compendium" | "settings";

/** The tabs with their labels, left to right. */
const TABS: { value: HomeTab; label: string }[] = [
	{ value: "characters", label: "Characters" },
	{ value: "compendium", label: "Compendium" },
	{ value: "settings", label: "Settings" },
];

/** Space between cards and around the grid. */
const GAP = 14;

/**
 * Shows a short error in a popup.
 *
 * @param popup - The popup controller.
 * @param message - What went wrong.
 */
export function showError(popup: PopupController, message: string): void {
	popup.open({ title: "Something went wrong", children: <ErrorText message={message} />, actions: [{ label: "OK" }], testID: "home-error" });
}

/**
 * An error popup's text.
 *
 * @param props.message - What went wrong.
 * @returns The text.
 */
function ErrorText({ message }: { message: string }) {
	const t = useTheme();
	return <Text style={[styles.body, { color: t.ink }]}>{message}</Text>;
}

/**
 * The Home screen.
 *
 * Side effects: loads the character list on mount and each time Home regains focus, and which of them were imported; card actions write to the database.
 *
 * @param props.navigation - Stack navigation (opens the sheet and the builder).
 * @param props.route - Route params; `tab` picks the starting tab, `entry` the Compendium entry to open.
 * @returns The screen.
 */
export function HomeScreen({ navigation, route }: RootStackProps<"CharacterList">) {
	const t = useTheme();
	const insets = useSafeAreaInsets();
	const popup = usePopup();
	const { width, height } = useWindowDimensions();
	const characters = useCharacterStore((s) => s.characters);
	const listLoaded = useCharacterStore((s) => s.listLoaded);
	const loadList = useCharacterStore((s) => s.loadCharacterList);
	const purchaseState = useEntitlementStore((s) => s.purchaseState);
	const capOverride = useSettingsStore((s) => s.settings?.characterCapOverride ?? null);
	const names = useCardNames();
	const [tab, setTab] = useState<HomeTab>(route.params?.tab ?? "characters");
	const [query, setQuery] = useState("");
	const [sort, setSort] = useState<HomeSort>("custom");
	const [reordering, setReordering] = useState(false);
	const [glowId, setGlowId] = useState<string | null>(null);
	const [importedIds, setImportedIds] = useState<string[]>([]);
	const [inView, setInView] = useState(true);
	/** The characters Home has seen; null until the list is read. */
	const known = useRef<Set<string> | null>(null);
	const wide = Math.min(width, height) >= 600;

	// Load the list now, and again whenever Home comes back into view: play on a
	// sheet (HP, inventory, slots…) changes a character's Last updated time.
	useEffect(() => {
		void loadList();
		const stopFocus = navigation.addListener("focus", () => {
			setInView(true);
			void loadList();
		});
		const stopBlur = navigation.addListener("blur", () => setInView(false));
		return () => {
			stopFocus();
			stopBlur();
		};
	}, [loadList, navigation]);

	// Follows the params object, not just its tab: asking twice for the same tab must work after the player switched away.
	useEffect(() => {
		if (route.params?.tab) setTab(route.params.tab);
	}, [route.params]);

	// A character that wasn't there before (new or imported) gets a glowing card. The first ones
	// read when the app starts aren't new, and neither are the samples, whichever reload shows them first.
	useEffect(() => {
		if (!listLoaded) return;
		const before = known.current;
		if (before) {
			const { sampleIds } = useCharacterStore.getState();
			const added = characters.filter((c) => !before.has(c.id) && !sampleIds.includes(c.id));
			if (added.length) setGlowId(added[added.length - 1].id);
		}
		known.current = new Set(characters.map((c) => c.id));
	}, [characters, listLoaded]);

	/** Forgets the new card once it glows. Otherwise it would glow again whenever its card is drawn anew, as when the player comes back from Settings. */
	const handleGlow = useCallback(() => setGlowId(null), []);

	// Which characters have a kept file, for the card menu's Import again. Without the list the row is just missing.
	useEffect(() => {
		let cancelled = false;
		getImportedCharacterIds()
			.then((ids) => {
				if (!cancelled) setImportedIds(ids);
			})
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [characters]);

	/** Forgets the entry to open once the Compendium shows it. Otherwise it would open again each time the player comes back to the tab. */
	const clearEntry = useCallback(() => navigation.setParams({ entry: undefined }), [navigation]);

	/** Opens Import, which checks the character limit itself once it knows how many are in the file. */
	const handleImport = useCallback(() => navigation.navigate("Import"), [navigation]);

	/** Opens the builder, unless the free tier's character limit is reached. */
	const handleBuilder = useCallback(() => {
		const playable = characters.filter((c) => !c.isDraft);
		if (!canCreateCharacter(purchaseState, playable.length, capOverride)) {
			popup.open({
				title: "Character limit",
				children: <ErrorText message="Upgrade to Adventurer to create more than 3 characters." />,
				actions: [{ label: "OK" }],
				testID: "character-limit",
			});
			return;
		}
		navigation.navigate("CreateWizard");
	}, [characters, purchaseState, capOverride, navigation, popup]);

	/**
	 * Opens a character: the sheet, or the builder for a draft.
	 *
	 * @param c - The character.
	 */
	const handleOpen = (c: Character) => {
		if (c.isDraft) navigation.navigate("CreateWizard", { characterId: c.id });
		else navigation.navigate("CharacterSheet", { characterId: c.id });
	};

	const ordered = useMemo(() => sortCharacters(characters, reordering ? "custom" : sort), [characters, sort, reordering]);
	const shown = useMemo(() => (reordering ? ordered : searchCharacters(ordered, query, names)), [ordered, query, names, reordering]);
	const columns = gridColumns(width, height);
	const cardWidth = Math.floor((width - insets.left - insets.right - GAP * (columns + 1)) / columns);

	/**
	 * Moves a character one step in My order and saves it.
	 *
	 * @param id - The character.
	 * @param delta - -1 earlier, 1 later.
	 */
	const move = (id: string, delta: -1 | 1) => {
		const ids = moveInOrder(ordered.map((c) => c.id), id, delta);
		useCharacterStore
			.getState()
			.reorderCharacters(ids)
			.catch(() => showError(popup, "Couldn't save the new order. Try again."));
	};

	/**
	 * Opens a card's ⋮ menu.
	 *
	 * @param c - The character.
	 */
	const openMenu = (c: Character) => {
		const text = cardText(c, names);
		/**
		 * Shows a card action's error.
		 *
		 * @param m - The message.
		 */
		const onError = (m: string) => showError(popup, m);
		openCardMenu(popup, c.name, {
			onEdit: () => openEditCard(popup, c, onError),
			onColor: () => openCardColor(popup, c.id, text, classIconKey(text.primaryClassId), onError),
			onExport: () => {
				shareCharacters([c.id], exportTitle(c.name)).catch(() => onError(`Couldn't export ${c.name}.`));
			},
			onImportAgain: importedIds.includes(c.id) ? () => navigation.navigate("Import", { redoCharacterId: c.id }) : undefined,
			onReorder: () => {
				setQuery("");
				setReordering(true);
			},
			onDelete: () => openDeleteCharacter(popup, c, onError),
		});
	};

	/** Opens the sort menu. */
	const openSort = () => {
		let close = () => {};
		close = popup.open({
			title: "Sort characters",
			testID: "home-sort",
			children: (
				<ActionList
					testID="home-sort"
					rows={HOME_SORTS.map((s) => ({ key: s.value, icon: s.value === sort ? "✓" : " ", label: s.label, run: () => setSort(s.value) }))}
					onPick={(r) => {
						close();
						r.run();
					}}
				/>
			),
		});
	};

	/** The Characters tab's page. */
	const charactersPage = () => {
		if (characters.length === 0) {
			return (
				<EmptyState
					icon={<Icon category="menu" name="add-character" size={34} color={t.accent} />}
					title="No heroes yet"
					message="Build a character step by step, or bring one in from another app."
					actions={[
						{ label: "Character Builder", onPress: handleBuilder },
						{ label: "Import character", onPress: handleImport },
					]}
					testID="home-empty"
				/>
			);
		}
		if (shown.length === 0) {
			return (
				<EmptyState
					icon={<Icon category="menu" name="search" size={34} color={t.accent} />}
					title={`No match for “${query.trim()}”`}
					message="Try a name, species or class."
					actions={[{ label: "Show all", onPress: () => setQuery("") }]}
					testID="home-no-match"
				/>
			);
		}
		return (
			<ScrollView keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.grid, { padding: GAP, gap: GAP, paddingLeft: GAP + insets.left }]} testID="home-grid">
				{reordering ? (
					<View style={[styles.reorderBar, { backgroundColor: t.surface, borderColor: t.accent }]} testID="home-reorder-bar">
						<Text style={[styles.body, styles.flex, { color: t.ink }]}>Move cards with ← and →. Home keeps this order.</Text>
						<Button label="Done" size="sm" onPress={() => setReordering(false)} testID="home-reorder-done" />
					</View>
				) : null}
				{shown.map((c, i) => {
					const text = cardText(c, names);
					return (
						<CharacterCard
							key={c.id}
							id={c.id}
							name={c.name}
							text={text}
							classKey={classIconKey(text.primaryClassId)}
							color={cardColorOf(c)}
							marble={cardMarbleOf(c)}
							portraitUri={portraitAddress(c.portraitUri)}
							width={cardWidth}
							isDraft={c.isDraft}
							// Characters are added while the builder or Import covers Home, so the glow waits until the player can see it.
							glow={inView && c.id === glowId}
							onGlow={handleGlow}
							onOpen={() => handleOpen(c)}
							onMenu={() => openMenu(c)}
							reorder={
								reordering
									? { onEarlier: i > 0 ? () => move(c.id, -1) : undefined, onLater: i < shown.length - 1 ? () => move(c.id, 1) : undefined }
									: undefined
							}
						/>
					);
				})}
			</ScrollView>
		);
	};

	return (
		<View style={[styles.screen, { backgroundColor: t.background }]} testID="home">
			<View style={[styles.topBar, { backgroundColor: t.chrome, paddingTop: insets.top + 6, paddingLeft: insets.left + 12, paddingRight: insets.right + 12 }]}>
				<View style={styles.tabs} accessibilityRole="tablist">
					{TABS.map((tb) => {
						const selected = tb.value === tab;
						return (
							<Touchable
								key={tb.value}
								onPress={() => {
									Keyboard.dismiss();
									setTab(tb.value);
									setReordering(false);
								}}
								accessibilityRole="tab"
								accessibilityLabel={tb.label}
								style={[styles.tab, { borderBottomColor: selected ? t.danger : "transparent" }]}
								testID={`home-tab-${tb.value}`}
							>
								<Text style={[styles.tabText, { color: selected ? t.chromeInk : t.chromeMuted, fontSize: wide ? 22 : 18 }]}>{tb.label}</Text>
							</Touchable>
						);
					})}
				</View>
				{tab === "characters" ? (
					<View style={[styles.searchRow, wide ? styles.searchWide : null]}>
						<TextInput
							value={query}
							onChangeText={setQuery}
							placeholder="Search characters"
							placeholderTextColor={t.chromeMuted}
							accessibilityLabel="Search characters"
							editable={!reordering}
							style={[styles.search, { backgroundColor: t.chromeActive, color: t.chromeInk }]}
							testID="home-search"
						/>
						<Touchable onPress={openSort} accessibilityLabel="Sort characters" style={styles.sortButton} testID="home-sort-button">
							<Text style={[styles.sortGlyph, { color: t.chromeInk }]}>☰</Text>
						</Touchable>
					</View>
				) : null}
			</View>

			<DownloadBar />

			<View style={styles.flex}>
				{tab === "characters" ? charactersPage() : null}
				{tab === "compendium" ? <CompendiumPage open={route.params?.entry} onOpened={clearEntry} onWrite={(params) => navigation.navigate("CustomEntry", params)} /> : null}
				{tab === "settings" ? <SettingsPage onImport={handleImport} onContentHelp={() => navigation.navigate("CustomContentHelp")} /> : null}
			</View>

			<View style={[styles.bottomBar, { backgroundColor: t.chrome, paddingBottom: insets.bottom + 8, paddingLeft: insets.left + 12, paddingRight: insets.right + 12 }]}>
				<View style={styles.bottomSide} accessible accessibilityLabel="DragonLedger">
					<Image source={wide ? LOGO_WORDMARK : EMBLEM} style={wide ? styles.wordmark : styles.emblem} resizeMode="contain" />
				</View>
				<Touchable
					onPress={() => {
						Keyboard.dismiss();
						openCreateNew(popup, handleBuilder, handleImport, () => openPickKind(popup, (kind) => navigation.navigate("CustomEntry", { kind })));
					}}
					accessibilityLabel="Create new"
					style={[styles.create, { backgroundColor: t.danger }]}
					testID="home-create-new"
				>
					<Text style={[styles.createText, { fontSize: wide ? 22 : 17 }]}>+ CREATE NEW</Text>
				</Touchable>
				<View style={[styles.bottomSide, styles.pillSide]}>
					<View
						style={[styles.pill, { borderColor: t.chromeMuted, backgroundColor: t.chromeActive }]}
						accessible
						accessibilityLabel="Database connected, local, LAN off"
						testID="home-db-pill"
					>
						<View style={[styles.dot, { backgroundColor: t.success }]} />
						{/* A phone has no room for the words beside Create New: just the dot, and the label above for screen readers. */}
						{wide ? (
							<View>
								<Text style={[styles.pillTitle, { color: t.chromeInk }]}>Database connected</Text>
								<Text style={[styles.pillText, { color: t.chromeMuted }]}>Local · LAN off</Text>
							</View>
						) : null}
					</View>
				</View>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	screen: { flex: 1 },
	flex: { flex: 1 },
	body: { fontFamily: FONTS.body, fontSize: 17, lineHeight: 23 },
	topBar: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, paddingBottom: 6 },
	tabs: { flexDirection: "row", gap: 18 },
	tab: { paddingVertical: 8, borderBottomWidth: 3 },
	tabText: { fontFamily: FONTS.bodySemiBold },
	searchRow: { flexDirection: "row", alignItems: "center", gap: 8, width: "100%" },
	searchWide: { width: 380 },
	search: { flex: 1, borderRadius: radii.full, paddingHorizontal: 16, paddingVertical: 8, fontFamily: FONTS.body, fontSize: 17 },
	sortButton: { padding: 8 },
	sortGlyph: { fontSize: 22 },
	grid: { flexDirection: "row", flexWrap: "wrap" },
	reorderBar: { width: "100%", flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: radii.md, padding: 12 },
	bottomBar: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 8 },
	// Room for the emblem and the database dot even when large text makes Create New wide: the button shrinks and its text wraps.
	bottomSide: { flex: 1, minWidth: 40 },
	pillSide: { alignItems: "flex-end" },
	wordmark: { width: 160, height: 48 },
	emblem: { width: 40, height: 40 },
	create: { flexShrink: 1, borderRadius: 30, paddingHorizontal: 26, paddingVertical: 12 },
	createText: { color: "#FFFFFF", textAlign: "center", fontFamily: FONTS.bodyBold, letterSpacing: 2 },
	pill: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 24, paddingHorizontal: 12, paddingVertical: 6 },
	dot: { width: 10, height: 10, borderRadius: 5 },
	pillTitle: { fontFamily: FONTS.bodySemiBold, fontSize: 15 },
	pillText: { fontFamily: FONTS.body, fontSize: 13 },
});
