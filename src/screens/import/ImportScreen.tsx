/**
 * Import (docs/UI_DESIGN.md, "Builder, Level up and Import"): a popup card
 * over Home with four steps. 1 pick the app the file comes from and the file;
 * 2 what was read; 3 match what this device doesn't have (skipped when
 * everything matched); 4 done. Opened from Create New, Settings, and "Import
 * again" in an imported character's card menu, which starts at step 2.
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii, spacing } from "../../theme/tokens";
import { Button, usePopup } from "../../components/ui";
import { PopupProvider } from "../../components/ui/Popup";
import { Touchable } from "../../components/gestures";
import { CharacterCard } from "../../components/home/CharacterCard";
import { ClassBadge } from "../../components/home/cardArt";
import { useCardNames } from "../../components/home/useCardNames";
import { classIconKey } from "../../components/sheet/SheetHeader";
import { cardColorOf, cardMarbleOf, cardText } from "../../engine/home";
import { canCreateCharacter } from "../../purchases/entitlements";
import { useCharacterStore } from "../../store/characterStore";
import { overallStatus, useContentStore, type ContentStatus } from "../../store/contentStore";
import { useEntitlementStore } from "../../store/entitlementStore";
import { useSettingsStore } from "../../store/settingsStore";
import { retryDownloads } from "../../data/contentDownload";
import { getCharacterImport } from "../../db/characterDb";
import { readCharacterCraft } from "../../data/import/characterCraft";
import { readDragonLedger } from "../../data/import/dragonLedger";
import { readFightClub } from "../../data/import/fightClub";
import { portraitAddress } from "../../data/portraits";
import type { CharacterBundle } from "../../data/characterExport";
import { pickFile } from "../../data/import/file";
import { linkSite } from "../../data/import/shared";
import { answersAgain, applyFixes, candidates, changeFix, checkRows, dropCovered, findUnmatched, fixProblem, keepSkills, matchNames, type Fixes, type Unmatched } from "../../data/import/match";
import { SAMPLES, loreBardSampleText } from "../../data/import/sampleFile";
import { DOWNLOADS, loadCatalog, pendingKinds, saveImports, withFeatures } from "../../data/import/save";
import { ImportError, type Catalog, type ImportSource, type ImportedCharacter, type ReadFile, type RefKind } from "../../data/import/types";
import type { RootStackProps } from "../../navigation/types";
import type { Character } from "../../types/character";
import { openMatchPicker } from "./MatchPicker";

/** The apps a file can come from. */
const SOURCES: { key: ImportSource; label: string; help: string; read: (text: string) => ReadFile }[] = [
	{
		key: "dragonLedger",
		label: "Dragon Ledger JSON",
		help: "On Home, open the character's ⋮ menu → Export as JSON (or Settings → Export all characters), save the file, then pick it here.",
		read: readDragonLedger,
	},
	{
		key: "fightClub",
		label: "Fight Club 5e",
		help: "In Fight Club 5e, open the character, export it as an .xml file, save the file, then pick it here. Its scores, hit points and spell slots stay as they are; classes and spells use the 2024 rules here.",
		read: readFightClub,
	},
	{
		key: "characterCraft",
		label: "Character Craft",
		help: "In Character Craft, on the main menu, tap the share icon on the character's card, then Share. Save the .json file and pick it here. A picture from the web is downloaded when you import; one from your device isn't in the file.",
		read: readCharacterCraft,
	},
];

/** What going without a match is called; null when a match is required. */
const NO_MATCH: Record<RefKind, string | null> = {
	class: null,
	subclass: "Leave blank",
	species: "Leave blank",
	background: "Leave blank",
	spell: "Leave out",
	item: "Keep as custom item",
	condition: "Leave out",
	creature: "Leave out",
};

/** What each kind of content is called on its row. */
const KIND_LABELS: Record<RefKind, string> = {
	class: "Class",
	subclass: "Subclass",
	species: "Species",
	background: "Background",
	spell: "Spell",
	item: "Item",
	condition: "Condition",
	creature: "Companion or form",
};

/** Which step is showing. */
type Step = "source" | "check" | "fix" | "done";

/** A file that was read, with the compendium names it's matched against. */
interface Loaded {
	fileName: string | null;
	/** The file's text, to check it again when missing content arrives. */
	text: string;
	source: ImportSource;
	characters: ImportedCharacter[];
	/** One sentence for each character in the file that can't be imported. */
	problems: string[];
	catalog: Catalog;
	/** The kinds of content that weren't all here (still downloading, or failed) when the catalog was read. */
	pending: RefKind[];
}

/**
 * Whether a character uses something that may be missing only because its
 * download isn't finished or failed. Matching it now could lose content the
 * player can still get, so Import asks first.
 *
 * @param bundle - The character.
 * @param catalog - What's on this device.
 * @param pending - The kinds that aren't all here.
 * @returns True when it should wait, unless the player goes on anyway.
 */
function shouldWait(bundle: CharacterBundle, catalog: Catalog, pending: RefKind[]): boolean {
	return pending.length > 0 && findUnmatched([bundle], catalog).some((u) => pending.includes(u.kind));
}

/**
 * Import, with its own popup host: the screen is a native modal on iOS, which
 * covers the app-wide popup host, so its popups render here, inside it.
 *
 * @param props - The navigation props.
 * @returns The screen.
 */
export function ImportScreen(props: RootStackProps<"Import">) {
	return (
		<PopupProvider>
			<ImportScreenBody {...props} />
		</PopupProvider>
	);
}

/**
 * Import's card and its steps.
 *
 * Side effects: opens the file picker; reads the compendium's names; Import
 * downloads linked pictures, saves the characters and refreshes Home's list.
 *
 * @param props.navigation - Stack navigation (closes, or opens the new sheet).
 * @param props.route - Route params; `redoCharacterId` reads that character's kept file again.
 * @returns The screen.
 */
function ImportScreenBody({ navigation, route }: RootStackProps<"Import">) {
	const t = useTheme();
	const insets = useSafeAreaInsets();
	const { width } = useWindowDimensions();
	const popup = usePopup();
	const names = useCardNames();
	const redoId = route.params?.redoCharacterId;
	const listed = useCharacterStore((s) => s.characters);
	const purchases = useEntitlementStore((s) => s.purchaseState);
	const capOverride = useSettingsStore((s) => s.settings?.characterCapOverride ?? null);

	const [step, setStep] = useState<Step>("source");
	const [source, setSource] = useState<ImportSource>("dragonLedger");
	const [loaded, setLoaded] = useState<Loaded | null>(null);
	const [picked, setPicked] = useState<number[]>([]);
	const [fixes, setFixes] = useState<Fixes>({});
	/** The answers the player picked, which a new check keeps; the other ones are suggestions. */
	const answered = useRef<Fixes>({});
	/** The downloads as they were when the file was last checked. */
	const checkedFor = useRef<ContentStatus | null>(null);
	const [saved, setSaved] = useState<{ id: string; character: Character }[]>([]);
	/** The names of the saved characters whose picture couldn't be downloaded or stored. */
	const [noPicture, setNoPicture] = useState<string[]>([]);
	/** Whether the player chose to import without the missing content. */
	const [goOn, setGoOn] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const chosen = useMemo(() => (loaded ? picked.map((i) => loaded.characters[i]) : []), [loaded, picked]);
	const bundles = useMemo(() => chosen.map((c) => c.bundle), [chosen]);
	const unmatched = useMemo(() => (loaded ? findUnmatched(bundles, loaded.catalog, fixes) : []), [bundles, fixes, loaded]);
	const waiting = useMemo(() => (loaded ? bundles.filter((b) => shouldWait(b, loaded.catalog, loaded.pending)) : []), [bundles, loaded]);
	// The kinds the waiting characters miss, and how their downloads stand now.
	const missing = useMemo(() => (loaded ? [...new Set(findUnmatched(waiting, loaded.catalog).map((u) => u.kind))].filter((k) => loaded.pending.includes(k)) : []), [loaded, waiting]);
	const contentStatus = useContentStore((s) => s.status);
	const download = overallStatus(missing.map((k) => contentStatus[DOWNLOADS[k]]));
	// A character can't be saved without a class, and without any classes there's none to pick by hand.
	const needsClasses = missing.includes("class") && !loaded!.catalog.class.length;
	const blocked = waiting.length > 0 && (!goOn || needsClasses);
	// The websites the pictures will come from, so the player knows before anything is contacted.
	const sites = [...new Set(chosen.flatMap((c) => (c.portraitLink ? [linkSite(c.portraitLink)] : [])))].filter(Boolean);
	const problem = fixProblem(bundles, unmatched, fixes);
	// What will be saved. Answers with a problem can't be applied, so until it's solved these are the characters as read.
	// Another app's features are left out where the matched content gives them already.
	const finished = useMemo(
		() =>
			bundles.map((b) => {
				if (problem) return b;
				const fixed = applyFixes(b, fixes, loaded!.catalog);
				return loaded!.source === "dragonLedger" ? fixed : keepSkills(dropCovered(fixed, loaded!.catalog), loaded!.catalog);
			}),
		[bundles, fixes, loaded, problem],
	);
	const playable = listed.filter((c) => !c.isDraft).length;
	// Importing the last of them must still be allowed, so ask about the count just before it.
	const fits = chosen.length > 0 && canCreateCharacter(purchases, playable + chosen.length - 1, capOverride);

	/**
	 * Runs a step that can fail, one at a time, showing its message.
	 *
	 * @param work - The step.
	 * @param fallback - Shown when the error isn't written for the player.
	 * @returns Resolves when it settles.
	 */
	const run = async (work: () => Promise<void>, fallback: string) => {
		setBusy(true);
		setError(null);
		try {
			await work();
		} catch (e) {
			setError(e instanceof ImportError ? e.message : fallback);
		} finally {
			setBusy(false);
		}
	};

	/**
	 * Reads a file's text and moves to step 2.
	 *
	 * @param from - The app that made it.
	 * @param fileName - Its name, or null.
	 * @param text - Its text.
	 * @param keepPicked - True to keep the ticks, when the same file is checked again.
	 * @returns Resolves when read.
	 * @throws ImportError when the file or this device's content can't be used.
	 */
	const readText = async (from: ImportSource, fileName: string | null, text: string, keepPicked = false) => {
		const read = SOURCES.find((s) => s.key === from)?.read;
		if (!read) throw new ImportError("This app version can't read that kind of file yet.");
		const { characters: found, problems } = read(text);
		// Asked before the names are read: content that arrives in between then only leads to one more check, never to a miss.
		const status = useContentStore.getState().status;
		checkedFor.current = status;
		const pending = pendingKinds(status);
		const listed = await loadCatalog();
		// Another app's file names its content instead of using ids, and brings features of its own.
		const foreign = from !== "dragonLedger";
		// A class matched to another one takes the player's changes to its features along, so those are needed then too.
		const classMissing = !foreign && findUnmatched(found.map((c) => c.bundle), listed).some((u) => u.kind === "class" || u.kind === "subclass");
		const catalog = foreign || classMissing ? await withFeatures(listed) : listed;
		const characters = foreign ? found.map((c) => ({ ...c, bundle: matchNames(c.bundle, catalog) })) : found;
		if (!keepPicked) answered.current = {};
		setFixes(answersAgain(characters.map((c) => c.bundle), catalog, answered.current));
		setLoaded({ fileName, text, source: from, characters, problems, catalog, pending });
		if (!keepPicked) {
			setPicked(characters.map((_, i) => i));
			setGoOn(false);
		}
		setStep("check");
	};

	/** Opens the file picker and reads the file chosen. */
	const chooseFile = () =>
		run(async () => {
			const file = await pickFile();
			if (file) await readText(source, file.name, file.text);
		}, "This file couldn't be read. Try again.");

	// "Import again" skips step 1: the file is already here.
	useEffect(() => {
		if (!redoId) return;
		void run(async () => {
			const kept = await getCharacterImport(redoId);
			if (!kept) throw new ImportError("The original file isn't here any more.");
			await readText(kept.source as ImportSource, kept.fileName, kept.original);
		}, "The original file couldn't be read. Try again.");
		// Runs once per character: the functions it uses only change with this screen's own state.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [redoId]);

	// When content a character waits for has arrived, the file is checked again, so nobody has to open it a second time.
	// A download that failed can have brought some of it (ordinary items without the magic ones), so that counts too.
	// Only on step 2: on step 3 it would undo the matches the player is making.
	const arrived = step === "check" && missing.some((k) => ["ready", "failed"].includes(contentStatus[DOWNLOADS[k]]) && checkedFor.current?.[DOWNLOADS[k]] !== contentStatus[DOWNLOADS[k]]);
	useEffect(() => {
		// Once per change of the downloads, or a check that keeps failing would run forever.
		if (!arrived || busy) return;
		checkedFor.current = contentStatus;
		void run(() => readText(loaded!.source, loaded!.fileName, loaded!.text, true), "The file couldn't be checked again. Go back and choose it once more.");
		// The functions it uses only change with this screen's own state.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [arrived, busy, contentStatus]);

	/** Downloads the pictures that are only links, saves the characters and shows step 4. */
	const save = () =>
		run(async () => {
			// The buttons are off while there's a problem, so the finished characters can be saved.
			const results = await saveImports(
				finished.map((bundle, i) => ({ bundle, origin: { source: loaded!.source, fileName: loaded!.fileName, original: chosen[i].original }, portrait: chosen[i].portrait, portraitLink: chosen[i].portraitLink })),
			);
			setNoPicture(results.flatMap((r, i) => (r.pictureLost ? [finished[i].character.name] : [])));
			setSaved(results.map(({ id }, i) => ({ id, character: finished[i].character })));
			setStep("done");
			// They are saved already, so a failed refresh mustn't look like a failed import: Home reloads when it's next shown.
			await useCharacterStore
				.getState()
				.loadCharacterList()
				.catch(() => undefined);
		}, "The import couldn't be saved. Nothing was added. Try again.");

	// Android's Back button would close the screen mid-save, hiding whether it worked; a retry would then add everyone twice.
	useEffect(() => {
		if (!busy) return;
		return navigation.addListener("beforeRemove", (e) => e.preventDefault());
	}, [busy, navigation]);

	/** Goes back one step, or closes from the first one. */
	const back = () => {
		setError(null);
		if (step === "fix") setStep("check");
		else if (step === "check" && !redoId) setStep("source");
		else navigation.goBack();
	};

	const only = saved.length === 1 ? saved[0] : null;
	const things = unmatched.length === 1 ? "1 thing" : `${unmatched.length} things`;
	const [title, subtitle] = {
		source: ["Import a character", "Step 1 · Source"],
		check: [loaded?.fileName ?? "Import a character", "Step 2 · Check"],
		fix: [`${things} to check`, "Step 3 · Fix"],
		done: [only ? `${only.character.name} is ready` : `${saved.length} characters are ready`, "Imported"],
	}[step];

	/** Step 1: the apps, where to find the export, and in development a sample file. */
	const sourceStep = () => (
		<>
			<View style={styles.tiles}>
				{SOURCES.map((s) => (
					<Touchable
						key={s.key}
						onPress={() => setSource(s.key)}
						accessibilityRole="radio"
						accessibilityState={{ checked: s.key === source }}
						accessibilityLabel={s.label}
						style={[styles.tile, { backgroundColor: t.surface, borderColor: s.key === source ? t.accent : t.border }]}
						testID={`import-source-${s.key}`}
					>
						<Text style={[styles.tileText, { color: t.ink }]}>{s.label}</Text>
					</Touchable>
				))}
				<Text style={[styles.tile, styles.moreApps, { color: t.muted }]}>More apps coming soon</Text>
			</View>
			<View style={[styles.note, { borderColor: t.border, backgroundColor: t.surface }]}>
				<Text style={[styles.text, { color: t.ink }]}>{SOURCES.find((s) => s.key === source)?.help}</Text>
			</View>
			{__DEV__ ? (
				<Button
					label="Use the sample file (development)"
					variant="secondary"
					size="sm"
					disabled={busy}
					onPress={() => void run(() => readText(source, SAMPLES[source].fileName, SAMPLES[source].text()), "The sample file couldn't be read.")}
					testID="import-sample"
				/>
			) : null}
			{__DEV__ && source === "dragonLedger" ? (
				<Button
					label="Use the Lore Bard sample (development)"
					variant="secondary"
					size="sm"
					disabled={busy}
					onPress={() => void run(() => readText(source, "Maestro Lore.dragonledger.json", loreBardSampleText()), "The sample file couldn't be read.")}
					testID="import-sample-lore"
				/>
			) : null}
		</>
	);

	const waitingNames = waiting.map((b) => b.character.name).join(", ");

	/** Step 2: who is in the file (a pick list when there are several) and what was read. */
	const checkStep = () => (
		<>
			{loaded!.characters.map(({ bundle }, i) => {
				const text = cardText(bundle.character, names);
				const on = picked.includes(i);
				const several = loaded!.characters.length > 1;
				return (
					<Touchable
						key={i}
						disabled={!several || busy}
						onPress={() => setPicked(on ? picked.filter((p) => p !== i) : [...picked, i].sort((a, b) => a - b))}
						accessibilityRole={several ? "checkbox" : undefined}
						accessibilityState={several ? { checked: on } : undefined}
						accessibilityLabel={`${bundle.character.name}, ${text.typeLine}, level ${text.level}`}
						style={[styles.who, several && { borderColor: on ? t.accent : t.border, backgroundColor: t.surface, borderWidth: 1, borderRadius: radii.sm, padding: spacing.sm, opacity: on ? 1 : 0.6 }]}
						testID={`import-character-${i}`}
					>
						<ClassBadge classKey={classIconKey(text.primaryClassId)} size={several ? 40 : 56} />
						<View style={styles.grow}>
							<Text style={[styles.name, { color: t.ink }]}>{bundle.character.name}</Text>
							<Text style={[styles.small, { color: t.muted }]}>
								{text.typeLine} · Level {text.level}
							</Text>
						</View>
						{several ? <Text style={[styles.mark, { color: t.accent }]}>{on ? "✓" : ""}</Text> : null}
					</Touchable>
				);
			})}
			{loaded!.problems.map((p, i) => (
				<Text key={i} style={[styles.warn, { color: t.danger }]} testID={`import-unusable-${i}`}>
					Left out: {p}
				</Text>
			))}
			{chosen.map(({ bundle, leftOut }, i) =>
				leftOut ? (
					<Text key={i} style={[styles.warn, { color: t.danger }]} testID={`import-left-out-${i}`}>
						Left out {leftOut.length === 1 ? "1 feature" : `${leftOut.length} features`} from subclasses {bundle.character.name} doesn’t have: {leftOut.join(", ")}.
					</Text>
				) : null,
			)}
			{waiting.length ? (
				<View style={[styles.note, { borderColor: download === "failed" ? t.danger : t.border, backgroundColor: t.surface }]} testID="import-waiting">
					<Text style={[styles.warn, { color: download === "failed" ? t.danger : t.ink }]} accessibilityLiveRegion="polite" testID="import-waiting-text">
						{download === "failed"
							? `Some rules content for ${waitingNames} didn’t download. Check the internet connection, then try again.`
							: `Rules content for ${waitingNames} is still downloading. This page updates when it’s here.`}
					</Text>
					<Text style={[styles.text, { color: t.muted }]} testID="import-waiting-help">
						{needsClasses
							? "A character needs a class, so this can’t be imported until the classes are downloaded."
							: "Without it, some things may not be found: match them by hand, or they’re left out or kept as custom items. Import again later adds a complete copy."}
					</Text>
					<View style={styles.waitButtons}>
						{download === "failed" ? <Button label="Try again" size="sm" disabled={busy} onPress={() => void retryDownloads()} testID="import-retry" /> : null}
						{blocked && !needsClasses ? <Button label="Continue anyway" variant="secondary" size="sm" disabled={busy} onPress={() => setGoOn(true)} testID="import-go-on" /> : null}
					</View>
				</View>
			) : null}
			{checkRows(bundles, unmatched, finished.reduce((n, b) => n + b.features.filter((f) => loaded!.source === "dragonLedger" || f.grantSource === "manual").length, 0)).map((r) => (
				<Row key={r.key} mark="✓" color={t.success} label={r.label} value={r.value} testID={`import-check-${r.key}`} />
			))}
			{unmatched.length ? <Row mark="⚠" color={t.danger} label={`${things} not matched`} value="fix next" testID="import-check-unmatched" /> : null}
			{sites.length ? (
				<Text style={[styles.text, { color: t.muted }]} testID="import-picture-site">
					{sites.length > 1 || chosen.length > 1 ? "Pictures" : "The picture"} will be downloaded from {sites.join(", ")}.
				</Text>
			) : null}
			{chosen.length > 0 && !fits ? (
				<Text style={[styles.warn, { color: t.danger }]} testID="import-limit">
					The free version holds 3 characters. Upgrade to Adventurer, {chosen.length > 1 ? "import fewer, " : ""}or delete one first.
				</Text>
			) : null}
		</>
	);

	/**
	 * What an answer is called on its button.
	 *
	 * @param item - The unmatched thing.
	 * @returns The matched entry's name, or what no match means.
	 */
	const answer = (item: Unmatched) => {
		const id = fixes[item.key];
		if (id) return loaded!.catalog[item.kind].find((e) => e.id === id)?.name ?? id;
		return NO_MATCH[item.kind] ?? "Pick a class";
	};

	/** Step 3: one card per unmatched thing with its match. */
	const fixStep = () => (
		<>
			{unmatched.map((item) => (
				<View key={item.key} style={[styles.note, { borderColor: t.border, backgroundColor: t.surface }]}>
					<Text style={[styles.tileText, { color: t.ink }]}>
						“{item.name}” <Text style={[styles.small, { color: t.muted }]}>{KIND_LABELS[item.kind]}</Text>
					</Text>
					<View style={styles.matchRow}>
						<Text style={[styles.matchLabel, { color: t.muted, fontFamily: t.fontDisplay }]}>Match</Text>
						<Touchable
							disabled={busy}
							onPress={() =>
								openMatchPicker(popup, {
									name: item.name,
									entries: candidates(item, loaded!.catalog, fixes),
									noneLabel: NO_MATCH[item.kind],
									picked: fixes[item.key] ?? null,
									onPick: (id) => {
										const changed = changeFix(loaded!.characters.map((c) => c.bundle), loaded!.catalog, fixes, item, id);
										// Another class suggests its subclasses again, so an earlier pick for one is gone.
										answered.current = Object.fromEntries(Object.entries({ ...answered.current, [item.key]: id }).filter(([key, was]) => changed[key] === was));
										setFixes(changed);
									},
								})
							}
							accessibilityLabel={`${item.name}: ${answer(item)}. Change match`}
							style={[styles.match, { borderColor: t.border, backgroundColor: t.background }]}
							testID={`import-fix-${item.key}`}
						>
							<Text style={[styles.text, { color: t.ink }]}>{answer(item)} ▾</Text>
						</Touchable>
					</View>
				</View>
			))}
			{problem ? (
				<Text style={[styles.warn, { color: t.danger }]} testID="import-problem">
					{problem}
				</Text>
			) : null}
		</>
	);

	/** Step 4: the new cards. */
	const doneStep = () => (
		<>
			<View style={styles.cards}>
				{saved.map(({ id, character }) => {
					const text = cardText(character, names);
					return (
						<CharacterCard
							key={id}
							id={id}
							name={character.name}
							text={text}
							classKey={classIconKey(text.primaryClassId)}
							color={cardColorOf(character)}
							marble={cardMarbleOf(character)}
							// The picture is saved with the character, so its address comes from the refreshed list.
							portraitUri={portraitAddress(listed.find((c) => c.id === id)?.portraitUri)}
							width={only ? 190 : 130}
						/>
					);
				})}
			</View>
			{noPicture.length ? (
				<Text style={[styles.text, { color: t.muted }]} testID="import-no-picture">
					The picture for {noPicture.join(", ")} couldn’t be added, so the card has none.
				</Text>
			) : null}
			<View style={[styles.note, { borderColor: t.border, backgroundColor: t.surface }]}>
				<Text style={[styles.text, { color: t.ink }]}>Original file kept, so the import can be redone: card ⋮ menu → Import again.</Text>
			</View>
		</>
	);

	/**
	 * Opens the new character's sheet on top of Home. Import can be opened from
	 * another character's sheet (☰ → Settings), and two sheets in the stack
	 * would share one loaded character, so everything above Home closes first.
	 */
	const openSheet = () => {
		navigation.popTo("CharacterList", { tab: "characters" });
		navigation.navigate("CharacterSheet", { characterId: only!.id });
	};

	/** The buttons at the bottom of the step showing. */
	const footer = () => {
		if (step === "done") {
			// Off while Home's list refreshes: until then the screen can't close, and Open sheet would put a second sheet on top of it.
			return (
				<>
					<Button label="Back to Home" variant={only ? "secondary" : "primary"} grow disabled={busy} onPress={() => navigation.popTo("CharacterList", { tab: "characters" })} testID="import-home" />
					{only ? <Button label="Open sheet" grow disabled={busy} onPress={openSheet} testID="import-open" /> : null}
				</>
			);
		}
		const importNow = <Button label="Import" grow disabled={busy || !fits || blocked || problem !== null} onPress={() => void save()} testID="import-confirm" />;
		return (
			<>
				<Button label={step === "source" || (step === "check" && redoId) ? "Cancel" : "Back"} variant="secondary" grow disabled={busy} onPress={back} testID="import-back" />
				{step === "source" ? <Button label="Choose file…" grow disabled={busy || !!redoId} onPress={() => void chooseFile()} testID="import-choose" /> : null}
				{step === "check" && unmatched.length ? <Button label="Next" grow disabled={busy || !fits || blocked} onPress={() => setStep("fix")} testID="import-next" /> : null}
				{step === "fix" || (step === "check" && !unmatched.length) ? importNow : null}
			</>
		);
	};

	return (
		<View style={[styles.backdrop, { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.lg }]} testID="import">
			<View style={[styles.card, { backgroundColor: t.background, borderColor: t.accent, width: Math.min(560, width - spacing.lg * 2) }]}>
				<View style={[styles.header, { backgroundColor: t.accent }]}>
					<View style={styles.grow}>
						<Text style={[styles.title, { color: t.surface, fontFamily: t.fontDisplay }]} numberOfLines={2} accessibilityRole="header" testID="import-title">
							{title}
						</Text>
						<Text style={[styles.subtitle, { color: t.surface }]}>{subtitle.toUpperCase()}</Text>
					</View>
					<Touchable onPress={() => navigation.goBack()} disabled={busy} accessibilityLabel="Close" style={[styles.close, { borderColor: t.surface }]} testID="import-close">
						<Text style={[styles.closeText, { color: t.surface }]}>✕</Text>
					</Touchable>
				</View>
				<ScrollView contentContainerStyle={styles.body} testID={`import-step-${step}`}>
					{/* Import again has nothing to choose while its file is being read, or when it can't be. */}
					{step === "source" && !redoId ? sourceStep() : null}
					{step === "check" ? checkStep() : null}
					{step === "fix" ? fixStep() : null}
					{step === "done" ? doneStep() : null}
					{busy ? <ActivityIndicator color={t.accent} /> : null}
					{error ? (
						<Text style={[styles.warn, { color: t.danger }]} accessibilityLiveRegion="polite" testID="import-error">
							{error}
						</Text>
					) : null}
				</ScrollView>
				<View style={styles.footer}>{footer()}</View>
			</View>
		</View>
	);
}

/**
 * One line of step 2's checklist, read as one element.
 *
 * @param props.mark - ✓ or ⚠.
 * @param props.color - The mark's color.
 * @param props.label - What was read.
 * @param props.value - How much of it.
 * @param props.testID - Test id.
 * @returns The line.
 */
function Row({ mark, color, label, value, testID }: { mark: string; color: string; label: string; value: string; testID: string }) {
	const t = useTheme();
	return (
		<View style={[styles.row, { borderBottomColor: t.border }]} accessible accessibilityLabel={`${label}: ${value}`} testID={testID}>
			<Text style={[styles.mark, { color }]}>{mark}</Text>
			<Text style={[styles.rowLabel, { color: t.ink }]}>{label}</Text>
			<Text style={[styles.text, { color: t.muted }]}>{value}</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" },
	card: { maxHeight: "100%", borderWidth: 2, borderRadius: radii.md, overflow: "hidden" },
	header: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
	grow: { flex: 1 },
	title: { fontSize: 26 },
	subtitle: { fontFamily: FONTS.bodySemiBold, fontSize: 14, letterSpacing: 1.5 },
	close: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, alignItems: "center", justifyContent: "center" },
	closeText: { fontSize: 20 },
	body: { padding: spacing.lg, gap: spacing.md },
	tiles: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
	// Two per row: grows from just under half, leaving room for the gap.
	tile: { flexGrow: 1, flexBasis: "45%", borderWidth: 2, borderRadius: radii.sm, padding: spacing.md },
	moreApps: { borderColor: "transparent", fontFamily: FONTS.bodyItalic, fontSize: 15 },
	tileText: { fontFamily: FONTS.bodySemiBold, fontSize: 18 },
	small: { fontFamily: FONTS.bodyItalic, fontSize: 15 },
	text: { fontFamily: FONTS.body, fontSize: 16 },
	note: { borderWidth: 1, borderRadius: radii.sm, padding: spacing.md, gap: spacing.sm },
	who: { flexDirection: "row", alignItems: "center", gap: spacing.md },
	name: { fontFamily: FONTS.bodyBold, fontSize: 20 },
	row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
	mark: { fontSize: 18, width: 24, textAlign: "center" },
	rowLabel: { flex: 1, fontFamily: FONTS.bodySemiBold, fontSize: 17 },
	matchRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
	waitButtons: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
	matchLabel: { fontSize: 15 },
	match: { flex: 1, borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: spacing.md, paddingVertical: 10 },
	cards: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: spacing.md },
	warn: { fontFamily: FONTS.bodySemiBold, fontSize: 16 },
	footer: { flexDirection: "row", gap: spacing.md, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
});
