/**
 * The Notes pane's feature popups (docs/UI_DESIGN.md, "Notes pane"; board 24):
 * the long-press actions (pin, edit text, track uses, switch effects off,
 * restore rules text, hide), the effects of a feature or an item, and adding a custom feature. Changes to content features are saved
 * as overrides in the character's settings; custom features are "manual"
 * characterFeatures rows.
 */

import React, { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { Button, SegmentedControl, Stepper, Switch, type PopupController } from "../ui";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { getCharacterSettings, getCharacterState, saveCharacterSettings, saveCharacterState } from "../../db/characterDb";
import { featureResourceKey, setFeatureOverride, type CustomFeatureOptions, type FeatureRow } from "../../engine/features";
import { describeEffect } from "../../engine/effectText";
import { characterEffectList, isSwitchedOff, withEditedText, withSwitch, type RuleFeature, type SourcedEffect } from "../../engine/featureText";
import type { EffectSource } from "../../engine/mechanicalEffects";
import { madeChoices } from "../../engine/openChoices";
import { itemEffectList, itemSourceKey, type ItemEffect } from "../../engine/itemEffects";
import { itemFor } from "../../engine/inventory";
import type { CharacterClass, CharacterFeature, FeatureOverride, InventoryEntry } from "../../types/character";
import type { ContentItem } from "../../types/content";
import { ActionList, LabelledField, notesStyles, type NotesAction } from "./notesShared";
import { PopupText } from "../rolls/RollViews";

type Uses = NonNullable<FeatureOverride["uses"]>;
type ResetOn = Uses["resetOn"];

const RESET_OPTIONS = [
	{ value: "longRest" as const, label: "Long rest" },
	{ value: "shortRest" as const, label: "Short rest" },
];

/** Fields to set on a feature's override; undefined clears one. */
type OverrideChange = Partial<Record<keyof FeatureOverride, FeatureOverride[keyof FeatureOverride] | undefined>>;

/** Override saves run one after another, so they reach the database in order. */
let overrideQueue: Promise<void> = Promise.resolve();

/** Overrides with saves still queued, by character id: later changes build on these. */
const pendingOverrides = new Map<string, Record<string, FeatureOverride>>();

/**
 * Saves a change to one feature's override, and resets its pool when its uses
 * change. The new overrides are worked out at once (on top of any save still
 * queued for that character) and written in order against the character the
 * change was made on, so quick changes all stick and switching characters
 * can't move one to another.
 *
 * Side effects: saves the character's settings; when `uses` is given, saves
 * its pool too (on the saved state if the character has been closed).
 *
 * @param key - The feature key.
 * @param change - The fields to change (undefined clears one), or a function that works them out from the feature's latest override.
 * @param characterId - The character it belongs to; defaults to the active one.
 * @returns Resolves when this save is done; at once with no character.
 */
export function saveFeatureOverride(
	key: string,
	change: OverrideChange | ((now: FeatureOverride) => OverrideChange),
	characterId?: string,
): Promise<void> {
	/**
	 * The overrides with this change in them.
	 *
	 * @param from - The overrides it's made on.
	 * @returns The new overrides.
	 */
	const changed = (from: Record<string, FeatureOverride> | undefined) =>
		setFeatureOverride(from, key, typeof change === "function" ? change(from?.[key] ?? {}) : change);
	const store = useCharacterStore.getState();
	const id = characterId ?? store.activeCharacterId;
	if (!id) return Promise.resolve();
	// Worked out now while the character is open; otherwise from its saved settings when the save runs.
	const featureOverrides =
		store.activeCharacterId === id ? changed(pendingOverrides.get(id) ?? store.activeSettings.featureOverrides) : null;
	if (featureOverrides) pendingOverrides.set(id, featureOverrides);
	overrideQueue = overrideQueue
		.catch(() => {})
		.then(async () => {
			const latest = useCharacterStore.getState();
			if (latest.activeCharacterId !== id) {
				// The character isn't open: merge into its saved settings instead.
				const saved = await getCharacterSettings(id);
				await saveCharacterSettings(id, { ...saved, featureOverrides: featureOverrides ?? changed(saved.featureOverrides) });
			} else {
				const next = featureOverrides ?? changed(latest.activeSettings.featureOverrides);
				await latest.saveSettings({ ...latest.activeSettings, featureOverrides: next });
			}
			if (typeof change !== "function" && "uses" in change) await savePool(id, featureResourceKey(key), change.uses as Uses | undefined);
		})
		.finally(() => {
			if (featureOverrides && pendingOverrides.get(id) === featureOverrides) pendingOverrides.delete(id);
		});
	return overrideQueue;
}

/**
 * Resets a feature's pool to its new maximum (or removes it), on the open
 * character's state, or on the saved state of a character that has been closed.
 *
 * Side effect: saves the character's state.
 *
 * @param characterId - The character the pool belongs to.
 * @param poolKey - The pool's key in classResources.
 * @param uses - The new uses, or undefined to remove the pool.
 * @returns Resolves when saved.
 */
async function savePool(characterId: string, poolKey: string, uses: Uses | undefined): Promise<void> {
	/**
	 * The pools with this one changed.
	 *
	 * @param pools - The current pools.
	 * @returns The new pools.
	 */
	const change = (pools: Record<string, { current: number; max: number }>) => {
		const next = { ...pools };
		if (uses) next[poolKey] = { current: uses.max, max: uses.max };
		else delete next[poolKey];
		return next;
	};
	const store = useCharacterStore.getState();
	if (store.activeCharacterId === characterId && store.activeState) {
		await store.updateResources(change(store.activeState.classResources));
		return;
	}
	const state = await getCharacterState(characterId);
	await saveCharacterState(characterId, { ...state, classResources: change(state.classResources) });
}

/**
 * Opens a feature's long-press actions.
 *
 * Side effects: opens a popup; each action saves the character's settings (or deletes a custom feature or an added feat).
 *
 * @param popup - The popup controller.
 * @param row - The feature.
 * @param onChoices - Opens the choices window, where an increase or feat picked for a level can be taken back.
 */
export function openFeatureActions(popup: PopupController, row: FeatureRow, onChoices: () => void): void {
	const rows: NotesAction[] = [
		{
			key: "pin",
			icon: "📌",
			label: row.pinned ? "Unpin" : "Pin to top",
			hint: row.pinned ? undefined : "stays at the top of Notes",
			run: () => void saveFeatureOverride(row.key, { pinned: !row.pinned }),
		},
		{ key: "edit", icon: "✎", label: "Edit text", hint: "your own wording", run: () => openEditFeatureText(popup, row) },
		{ key: "uses", icon: "◐", label: row.uses ? "Change uses" : "Track uses", hint: "adds pips to Resources", run: () => openTrackUses(popup, row) },
	];
	if (effectsNow().some((e) => e.source.key === row.key)) {
		rows.push({ key: "effects", icon: "±", label: "Effects", hint: "switch off or on", run: () => openFeatureEffects(popup, { kind: "feature", key: row.key, name: row.name }) });
	}
	const { activeFeatures, activeClasses } = useCharacterStore.getState();
	// A pick shows on the feature it was made for ("Ability Score Improvement"), and a feat also on a row of its own.
	if (madeChoices(activeFeatures, activeClasses).some((m) => row.key === m.choice.slot.featureId || row.key === `saved:${m.rowId}`)) {
		rows.push({ key: "take-back", icon: "↶", label: "Take back a choice", hint: "opens your choices", run: onChoices });
	}
	if (row.edited && !row.customId) {
		rows.push({ key: "restore", icon: "⇅", label: "Restore rules text", run: () => void saveFeatureOverride(row.key, { text: undefined }) });
	}
	if (row.customId) {
		rows.push({ key: "delete", icon: "✕", label: "Delete", danger: true, run: () => openDeleteCustom(popup, row) });
	} else if (row.removableId) {
		rows.push({ key: "remove", icon: "✕", label: "Remove feat", hint: "takes it off this character", danger: true, run: () => openRemoveFeat(popup, row) });
	} else {
		rows.push({
			key: "hide",
			icon: row.hidden ? "◉" : "✕",
			label: row.hidden ? "Show" : "Hide",
			hint: row.hidden ? undefined : "Show hidden brings it back",
			danger: !row.hidden,
			run: () => void saveFeatureOverride(row.key, { hidden: !row.hidden }),
		});
	}
	/** Closes the popup; set once it is open. */
	let close = () => {};
	close = popup.open({
		title: row.name,
		subtitle: "Feature actions",
		testID: "feature-actions",
		children: (
			<ActionList
				rows={rows}
				testID="feature-action"
				onPick={(r) => {
					close();
					r.run();
				}}
			/>
		),
	});
}

/**
 * Every effect of a character's features, with the player's own text and switches applied.
 *
 * @param s - The character's features, rules features, classes and settings.
 * @returns The effects, the ones switched off included.
 */
function effectsFor(s: { activeFeatures: CharacterFeature[]; activeRules: RuleFeature[]; activeClasses: CharacterClass[]; activeSettings: { featureOverrides?: Record<string, FeatureOverride> } }): SourcedEffect[] {
	const overrides = s.activeSettings.featureOverrides;
	return characterEffectList(withEditedText(s.activeFeatures, overrides), s.activeRules, s.activeClasses, overrides);
}

/**
 * The open character's effects, read once.
 *
 * @returns The effects, the ones switched off included.
 */
function effectsNow(): SourcedEffect[] {
	return effectsFor(useCharacterStore.getState());
}

/**
 * The open character's effects, kept up to date.
 *
 * @returns The effects, the ones switched off included.
 */
export function useFeatureEffects(): SourcedEffect[] {
	const activeFeatures = useCharacterStore((s) => s.activeFeatures);
	const activeRules = useCharacterStore((s) => s.activeRules);
	const activeClasses = useCharacterStore((s) => s.activeClasses);
	const activeSettings = useCharacterStore((s) => s.activeSettings);
	return useMemo(() => effectsFor({ activeFeatures, activeRules, activeClasses, activeSettings }), [activeFeatures, activeRules, activeClasses, activeSettings]);
}

/**
 * The effects of the open character's items, kept up to date.
 *
 * @returns The effects, the ones that don't count included.
 */
function useItemEffects(): ItemEffect[] {
	const inventory = useCharacterStore((s) => s.activeState?.inventory);
	const items = useCharacterStore((s) => s.activeItems);
	const classes = useCharacterStore((s) => s.activeClasses);
	const overrides = useCharacterStore((s) => s.activeSettings.featureOverrides);
	return useMemo(() => itemEffectList(inventory ?? [], items, classes, overrides), [inventory, items, classes, overrides]);
}

/**
 * Opens the effects of a feature or an item, each with a switch, and its text.
 *
 * Side effects: opens a popup; the switches save the character's settings.
 *
 * @param popup - The popup controller.
 * @param source - The feature, or one of an item's effects' sources.
 */
export function openFeatureEffects(popup: PopupController, source: EffectSource): void {
	popup.open({
		title: source.name,
		subtitle: "Effects on this character",
		testID: "feature-effects",
		children: source.kind === "item" ? <ItemEffectsPanel itemKey={source.key} /> : <FeatureEffectsPanel featureKey={source.key} />,
	});
}

/**
 * A feature's effects popup.
 *
 * @param props.featureKey - The feature's key.
 * @returns The panel.
 */
function FeatureEffectsPanel({ featureKey }: { featureKey: string }) {
	const effects = useFeatureEffects().filter((e) => e.source.key === featureKey);
	const override = useCharacterStore((s) => s.activeSettings.featureOverrides?.[featureKey]);
	const rule = useCharacterStore((s) => s.activeRules.find((r) => (r.rowKey ?? r.id) === featureKey));
	const row = useCharacterStore((s) => s.activeFeatures.find((f) => featureKey === `custom:${f.id}` || featureKey === `saved:${f.id}`));
	const text = override?.text ?? rule?.text ?? row?.description ?? row?.snapshot?.text ?? null;
	return <EffectSwitches sourceKey={featureKey} effects={effects} what="feature" text={text} />;
}

/**
 * An item's effects popup, which also says why its effects don't count when they don't.
 *
 * @param props.itemKey - The item's source key (engine/itemEffects).
 * @returns The panel.
 */
function ItemEffectsPanel({ itemKey }: { itemKey: string }) {
	const effects = useItemEffects().filter((e) => e.source.key === itemKey);
	const items = useCharacterStore((s) => s.activeItems);
	const entry = useCharacterStore((s) => s.activeState?.inventory.find((e) => itemSourceKey(e.id) === itemKey));
	const item = entry ? itemFor(entry, items) : null;
	return <EffectSwitches sourceKey={itemKey} effects={effects} what="item" text={item?.description ?? null} note={entry && item ? waitingNote(entry, item, effects) : null} />;
}

/**
 * Why some of an item's effects don't count now, apart from its switches.
 *
 * @param entry - The inventory entry.
 * @param item - Its item.
 * @param effects - Its effects.
 * @returns A sentence, or null when they all count.
 */
function waitingNote(entry: InventoryEntry, item: ContentItem, effects: ItemEffect[]): string | null {
	const waiting = effects.filter((e) => !e.counts);
	if (!waiting.length) return null;
	const subject = waiting.length === effects.length ? "This item's effects don't" : "Some of these don't";
	const needs = [!entry.equipped && waiting.some((e) => e.use === "worn") ? "worn or held" : null, item.requiresAttunement && !entry.attuned ? "attuned" : null].filter(Boolean);
	if (needs.length) return `${subject} count until it's ${needs.join(" and ")}.`;
	return `${subject} count: another ${item.name} already gives the same.`;
}

/** What a switch leaves alone, by what gives the effects. */
const STAYS = { feature: "The feature stays on the sheet.", item: "The item stays as it is.", spell: "The spell stays active.", condition: "The condition stays, and its switches are remembered for the next time." };

/**
 * The switches of a feature's, an item's, an active spell's or a condition's effects: one for all of them when
 * there are several, one per effect, then the text.
 *
 * Side effect: the switches save the character's settings.
 *
 * @param props.sourceKey - The key the switches are kept under.
 * @param props.effects - The effects.
 * @param props.what - What gives them, for the wording.
 * @param props.text - The rules text, or null.
 * @param props.note - Something to say above the switches, or null.
 * @returns The panel's content.
 */
export function EffectSwitches({ sourceKey, effects, what, text, note = null }: { sourceKey: string; effects: SourcedEffect[]; what: "feature" | "item" | "spell" | "condition"; text: string | null; note?: string | null }) {
	const t = useTheme();
	const override = useCharacterStore((s) => s.activeSettings.featureOverrides?.[sourceKey]);
	const level = useCharacterStore((s) => s.characterLevel);
	const allOff = !!override?.switchedOff;
	const [failed, setFailed] = useState(false);
	const keys = effects.map((e) => e.effectKey);
	/**
	 * Saves a switch, and says so when that fails: the store puts it back as it was.
	 *
	 * Side effect: saves the character's settings.
	 *
	 * @param change - What changes.
	 */
	const save = (change: Parameters<typeof saveFeatureOverride>[1]) => {
		setFailed(false);
		saveFeatureOverride(sourceKey, change).catch(() => setFailed(true));
	};
	if (!effects.length)
		return (
			<>
				<PopupText testID="feature-effects-none">{what === "condition" ? "This condition doesn't change anything the sheet counts." : `This ${what} doesn't change any numbers.`}</PopupText>
				{text ? <PopupText testID="feature-effects-text">{text}</PopupText> : null}
			</>
		);

	/**
	 * Switches one effect off or on.
	 *
	 * Side effect: saves the character's settings.
	 *
	 * @param effectKey - The effect.
	 * @param on - Whether it counts.
	 */
	const setEffect = (effectKey: string, on: boolean) =>
		save((now) => ({ effectsOff: withSwitch(now.effectsOff, effectKey, on, keys) }));

	// With one effect, a second switch for the whole source would do the same thing. It stays while it's
	// off, or one that lost its other effects could never be switched back on.
	const showAll = effects.length > 1 || allOff;
	return (
		<View style={notesStyles.form}>
			{note ? <PopupText testID="feature-effects-note">{note}</PopupText> : null}
			{failed ? <PopupText testID="feature-effects-failed">That didn't save, so nothing changed. Try again.</PopupText> : null}
			{showAll ? (
				<View style={notesStyles.row}>
					<Text style={[notesStyles.body, notesStyles.flex, { color: t.ink, fontFamily: FONTS.bodySemiBold }]}>{`Whole ${what}`}</Text>
					<Switch
						value={!allOff}
						onValueChange={(on) => save({ switchedOff: !on })}
						accessibilityLabel={`Whole ${what}`}
						testID="feature-effects-all"
					/>
				</View>
			) : null}
			{effects.map((e, i) => {
				const label = `${describeEffect(e.effect, level)}${e.source.detail ? ` (${e.source.detail})` : ""}`;
				return (
					<View key={e.effectKey} style={notesStyles.row}>
						<Text style={[notesStyles.body, notesStyles.flex, { color: e.off ? t.muted : t.ink }]}>{label}</Text>
						<Switch
							value={!isSwitchedOff(override?.effectsOff, e.effectKey, keys)}
							disabled={allOff}
							onValueChange={(on) => setEffect(e.effectKey, on)}
							accessibilityLabel={label}
							testID={`feature-effect-${i}`}
						/>
					</View>
				);
			})}
			<Text style={[notesStyles.body, { color: t.muted, fontSize: 15 }]}>
				{`Off means it doesn't count for this character. ${STAYS[what]}`}
			</Text>
			{text ? <PopupText testID="feature-effects-text">{text}</PopupText> : null}
		</View>
	);
}

/**
 * Opens the text editor for a feature: the player's own wording replaces the rules text.
 *
 * Side effects: opens a popup; Save saves the character's settings.
 *
 * @param popup - The popup controller.
 * @param row - The feature.
 */
export function openEditFeatureText(popup: PopupController, row: FeatureRow): void {
	/** Closes the popup; set once it is open. */
	let close = () => {};
	close = popup.open({
		title: row.name,
		subtitle: "Edit text",
		testID: "feature-edit",
		children: (
			<TextForm
				initial={row.text}
				label="Text"
				onCancel={() => close()}
				onSave={(text) => {
					close();
					void saveFeatureOverride(row.key, { text });
				}}
			/>
		),
	});
}

/**
 * A text field with Cancel and Save.
 *
 * @param props.initial - The starting text.
 * @param props.label - The field label.
 * @param props.onCancel - Called by Cancel.
 * @param props.onSave - Called by Save with the text.
 * @returns The form.
 */
function TextForm({ initial, label, onCancel, onSave }: { initial: string; label: string; onCancel: () => void; onSave: (text: string) => void }) {
	const [text, setText] = useState(initial);
	return (
		<View style={notesStyles.form}>
			<LabelledField label={label} value={text} onChangeText={setText} multiline testID="feature-edit-text" />
			<View style={notesStyles.buttons}>
				<View style={notesStyles.flex}>
					<Button label="Cancel" variant="secondary" onPress={onCancel} testID="feature-edit-cancel" />
				</View>
				<View style={notesStyles.flex}>
					<Button label="Save" onPress={() => onSave(text)} testID="feature-edit-save" />
				</View>
			</View>
		</View>
	);
}

/**
 * Opens Track uses: how many uses and when they come back; Stop tracking removes the pool.
 *
 * Side effects: opens a popup; saving saves the character's settings and resources.
 *
 * @param popup - The popup controller.
 * @param row - The feature.
 */
export function openTrackUses(popup: PopupController, row: FeatureRow): void {
	/** Closes the popup; set once it is open. */
	let close = () => {};
	close = popup.open({
		title: row.name,
		subtitle: "Track uses",
		testID: "feature-uses",
		children: (
			<UsesForm
				initial={row.uses ?? null}
				onStop={
					row.uses
						? () => {
								close();
								void saveFeatureOverride(row.key, { uses: undefined });
							}
						: undefined
				}
				onSave={(max, resetOn) => {
					close();
					void saveFeatureOverride(row.key, { uses: { name: row.name, max, resetOn } });
				}}
			/>
		),
	});
}

/**
 * The uses count, reset choice and buttons.
 *
 * @param props.initial - The current uses, or null.
 * @param props.onStop - Called by Stop tracking; omit to hide it.
 * @param props.onSave - Called with the count and reset.
 * @returns The form.
 */
function UsesForm({ initial, onStop, onSave }: { initial: Uses | null; onStop?: () => void; onSave: (max: number, resetOn: ResetOn) => void }) {
	const t = useTheme();
	const [max, setMax] = useState(initial?.max ?? 1);
	const [resetOn, setResetOn] = useState<ResetOn>(initial?.resetOn ?? "longRest");
	return (
		<View style={notesStyles.form}>
			<Text style={[notesStyles.body, { color: t.ink }]}>The uses show as pips here and in Resources, and come back on the rest you pick.</Text>
			<View style={notesStyles.row}>
				<Text style={[notesStyles.body, { color: t.ink }]}>Uses</Text>
				<Stepper value={max} onChange={setMax} min={1} max={20} accessibilityLabel="Uses" testID="feature-uses-max" />
			</View>
			<SegmentedControl options={RESET_OPTIONS} value={resetOn} onChange={setResetOn} grow testID="feature-uses-reset" />
			<View style={notesStyles.buttons}>
				{onStop ? (
					<View style={notesStyles.flex}>
						<Button label="Stop tracking" variant="secondary" onPress={onStop} testID="feature-uses-stop" />
					</View>
				) : null}
				<View style={notesStyles.flex}>
					<Button label="Save" onPress={() => onSave(max, resetOn)} testID="feature-uses-save" />
				</View>
			</View>
		</View>
	);
}

/**
 * Asks before deleting a custom feature.
 *
 * Side effects: opens a popup; Delete removes the feature row, its override and its pool.
 *
 * @param popup - The popup controller.
 * @param row - The custom feature.
 */
function openDeleteCustom(popup: PopupController, row: FeatureRow): void {
	popup.open({
		title: `Delete ${row.name}?`,
		subtitle: "Custom feature",
		testID: "feature-delete",
		actions: [
			{ label: "Cancel", variant: "secondary" },
			{
				label: "Delete",
				onPress: () => {
					void (async () => {
						await saveFeatureOverride(row.key, { pinned: undefined, hidden: undefined, text: undefined, uses: undefined });
						if (row.customId) await useCharacterStore.getState().removeFeature(row.customId);
					})();
				},
			},
		],
	});
}

/**
 * Asks before removing a feat the player added, then removes it.
 *
 * Side effects: opens a popup; Remove deletes the feat's characterFeatures row
 * and reloads the character, then clears its overrides. If the delete fails,
 * the overrides are kept and a notice says so.
 *
 * @param popup - The popup controller.
 * @param row - The feat (row.removableId is its characterFeatures id).
 */
function openRemoveFeat(popup: PopupController, row: FeatureRow): void {
	popup.open({
		title: `Remove ${row.name}?`,
		subtitle: "Added feat",
		testID: "feature-remove",
		actions: [
			{ label: "Cancel", variant: "secondary" },
			{
				label: "Remove",
				onPress: () => {
					void (async () => {
						if (!row.removableId) return;
						// Remove first: if that fails, the feat keeps its text, pin and uses, and the player is told.
						try {
							await useCharacterStore.getState().removeFeature(row.removableId);
						} catch {
							popup.open({
								title: "Couldn't remove it",
								subtitle: row.name,
								testID: "feature-remove-failed",
								children: <PopupText>{`${row.name} is still on this character. Try again.`}</PopupText>,
								actions: [{ label: "OK" }],
							});
							return;
						}
						await saveFeatureOverride(row.key, { pinned: undefined, hidden: undefined, text: undefined, uses: undefined });
					})();
				},
			},
		],
	});
}

/**
 * Opens + Add custom feature: name, source, uses and description.
 *
 * Side effects: opens a popup; Add inserts a characterFeatures row (and saves its uses).
 *
 * @param popup - The popup controller.
 */
export function openAddCustomFeature(popup: PopupController): void {
	/** Closes the popup; set once it is open. */
	let close = () => {};
	close = popup.open({
		title: "New feature",
		subtitle: "Features & Traits",
		testID: "feature-new",
		children: (
			<CustomFeatureForm
				onCancel={() => close()}
				onAdd={(feature) => {
					close();
					void addCustomFeature(feature);
				}}
			/>
		),
	});
}

/** What the custom feature form collects. */
interface NewFeature {
	name: string;
	source: string;
	description: string;
	uses: { max: number; resetOn: ResetOn } | null;
}

/**
 * Saves a new custom feature, then its tracked uses.
 *
 * Side effects: inserts a characterFeatures row; saves settings and resources when it has uses.
 *
 * @param feature - The new feature.
 * @returns Resolves when saved.
 */
export async function addCustomFeature(feature: NewFeature): Promise<void> {
	const store = useCharacterStore.getState();
	const characterId = store.activeCharacterId;
	if (!characterId) return;
	const options: CustomFeatureOptions = feature.source ? { customSource: feature.source } : {};
	const id = await store.addFeature({
		characterId,
		grantSource: "manual",
		sourceContentId: null,
		grantedById: null,
		// Its text can count from here ("and it increases by 1 whenever you gain a level").
		grantedAtLevel: store.characterLevel || null,
		isAutomatic: false,
		chosenOptions: options,
		mechanicalEffectsOverride: null,
		snapshot: null,
		name: feature.name,
		description: feature.description || null,
	});
	if (feature.uses) await saveFeatureOverride(`custom:${id}`, { uses: { name: feature.name, ...feature.uses } }, characterId);
}

/**
 * The custom feature form.
 *
 * @param props.onCancel - Called by Cancel.
 * @param props.onAdd - Called by Add with the trimmed fields.
 * @returns The form.
 */
function CustomFeatureForm({ onCancel, onAdd }: { onCancel: () => void; onAdd: (f: NewFeature) => void }) {
	const t = useTheme();
	const [name, setName] = useState("");
	const [source, setSource] = useState("");
	const [hasUses, setHasUses] = useState(false);
	const [max, setMax] = useState(1);
	const [resetOn, setResetOn] = useState<ResetOn>("longRest");
	const [description, setDescription] = useState("");
	return (
		<View style={notesStyles.form}>
			<LabelledField label="Name" value={name} onChangeText={setName} placeholder="Blessing of the Forge" autoFocus testID="feature-new-name" />
			<LabelledField label="Source" value={source} onChangeText={setSource} placeholder="Boon (DM)" testID="feature-new-source" />
			<View style={notesStyles.row}>
				<View>
					<Text style={[notesStyles.body, { color: t.ink, fontWeight: "600" }]}>Has uses</Text>
					{hasUses ? <Text style={{ color: t.muted }}>{`${max} per ${resetOn === "longRest" ? "long" : "short"} rest`}</Text> : null}
				</View>
				<Switch value={hasUses} onValueChange={setHasUses} accessibilityLabel="Has uses" testID="feature-new-uses" />
			</View>
			{hasUses ? (
				<>
					<View style={notesStyles.row}>
						<Text style={[notesStyles.body, { color: t.ink }]}>Uses</Text>
						<Stepper value={max} onChange={setMax} min={1} max={20} accessibilityLabel="Uses" testID="feature-new-max" />
					</View>
					<SegmentedControl options={RESET_OPTIONS} value={resetOn} onChange={setResetOn} grow testID="feature-new-reset" />
				</>
			) : null}
			<LabelledField label="Description" value={description} onChangeText={setDescription} placeholder="What it does…" multiline testID="feature-new-description" />
			<View style={notesStyles.buttons}>
				<View style={notesStyles.flex}>
					<Button label="Cancel" variant="secondary" onPress={onCancel} testID="feature-new-cancel" />
				</View>
				<View style={notesStyles.flex}>
					<Button
						label="Add"
						disabled={!name.trim()}
						onPress={() =>
							onAdd({ name: name.trim(), source: source.trim(), description: description.trim(), uses: hasUses ? { max, resetOn } : null })
						}
						testID="feature-new-add"
					/>
				</View>
			</View>
		</View>
	);
}
