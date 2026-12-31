/**
 * The Character pane's Attacks box (docs/UI_DESIGN.md, "Character pane"):
 * a card per weapon in each weapon set, with its properties and mastery, a
 * HIT tile and a DAMAGE tile. The equipped set comes first; other sets follow dimmed,
 * and tapping one offers to equip it. With no saved sets yet, each equipped
 * weapon gets its own card.
 *
 * HIT: tap rolls the attack, long press shows the breakdown and roll choices.
 * DAMAGE: tap rolls damage, long press shows the breakdown with Roll damage / Roll crit.
 */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { SubBox, usePopup } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import {
	equipWeaponSet,
	isShield,
	isWeapon,
	isWeaponProficient,
	weaponAttack,
	weaponSets,
	type WeaponAttack,
	type WeaponSet,
} from "../../engine/sheetStats";
import { describeBonusDice, formatDamage, signed } from "../../engine/rolls";
import type { InventoryEntry } from "../../types/character";
import type { ContentClass, ContentItem } from "../../types/content";
import { numberKeys } from "../../engine/byHand";
import { HandMark, handWords } from "./numberByHand";
import { useRoller, type D20Request } from "../rolls/useRoller";
import { currentInventory } from "../inventory/inventoryShared";
import { saveIfCarryable } from "../inventory/itemPopups";

/** One card in the Attacks box. */
interface AttackCard {
	key: string;
	set: WeaponSet;
	attack: WeaponAttack;
	/** Other items in the set ("Shield"). */
	extras: string[];
}

/**
 * The Attacks box.
 *
 * @param props.items - Item content rows by id.
 * @param props.classes - Class content rows by id (weapon training).
 * @param props.size - The character's size (for the drag limit when equipping a set).
 * @returns The box, or nothing before the character loads.
 */
export function AttacksBox({
	items,
	classes,
	size = "Medium",
}: {
	items: Record<string, ContentItem>;
	classes: Record<string, ContentClass>;
	size?: string | null;
}) {
	const t = useTheme();
	const popup = usePopup();
	const roller = useRoller();
	const state = useCharacterStore((s) => s.activeState);
	const scores = useCharacterStore((s) => s.effectiveScores);
	const resolved = useCharacterStore((s) => s.resolvedEffects);
	const level = useCharacterStore((s) => s.characterLevel);
	const charClasses = useCharacterStore((s) => s.activeClasses);
	if (!state || !scores || !resolved) return null;

	const training = charClasses.map((c) => ({ name: classes[c.classId]?.name ?? c.classId.split("_").pop() ?? "", order: c.order }));
	const entries = new Map(state.inventory.map((e) => [e.id, e]));
	const itemOf = (e: InventoryEntry | undefined) => (e ? items[e.itemContentId] : undefined);
	const sets = weaponSets(state.loadouts, state.inventory);

	const cards: AttackCard[] = [];
	for (const set of sets) {
		const setEntries = set.entryIds.map((id) => entries.get(id)).filter((e): e is InventoryEntry => !!e);
		const weapons = setEntries.filter((e) => {
			const item = itemOf(e);
			return item && isWeapon(item);
		});
		const extras = setEntries
			.filter((e) => !weapons.includes(e))
			.map((e) => itemOf(e))
			.filter((i): i is ContentItem => !!i && isShield(i))
			.map((i) => i.name);
		// Every weapon in a set gets its own card (two weapons fighting); a shield joins the first card's title.
		weapons.forEach((w, i) => {
			const item = itemOf(w);
			if (!item) return;
			const attack = weaponAttack(w, item, scores, level, isWeaponProficient(item, training, resolved), resolved);
			if (attack) cards.push({ key: `${set.id}-${w.id}`, set, attack, extras: set.id === "equipped" || i > 0 ? [] : extras });
		});
	}

	const offerEquip = (set: WeaponSet) => {
		const names = (ids: string[]) =>
			ids
				.map((id) => entries.get(id))
				.map((e) => (e ? e.customName ?? itemOf(e)?.name : undefined))
				.filter((n): n is string => !!n);
		const current = sets.find((s) => s.equipped);
		popup.open({
			title: `Equip ${set.name}?`,
			subtitle: "Weapon set",
			testID: "equip-set",
			children: (
				<View style={[styles.table, { borderColor: t.border, backgroundColor: t.surface }]}>
					{names(set.entryIds).map((n, i) => (
						<Text key={`${n}-${i}`} style={[styles.tableRow, { color: t.ink, borderBottomColor: t.border }]}>
							{n}
						</Text>
					))}
					{current ? (
						<Text style={[styles.tableRow, styles.bold, { color: t.ink }]}>
							Unequips {current.name}: {names(current.entryIds).join(", ") || "nothing"}
						</Text>
					) : null}
				</View>
			),
			actions: [
				{ label: "Cancel", variant: "secondary" },
				{
					label: "Equip",
					// Equipping takes items out of their container, which can pass the drag limit.
					onPress: () => saveIfCarryable(popup, equipWeaponSet(currentInventory(), sets, set.id), items, size),
				},
			],
		});
	};

	return (
		<SubBox label="Attacks" testID="attacks-box">
			{sets.length > 1 ? <Text style={[styles.hint, { color: t.muted }]}>Tap a dimmed set to equip it</Text> : null}
			{cards.length === 0 ? (
				<Text testID="attacks-none" style={[styles.none, { color: t.muted }]}>
					No weapons equipped. Equip a weapon in Inventory to attack with it.
				</Text>
			) : (
				cards.map((card) => {
					const { attack, set } = card;
					const testID = `attack-${attack.entryId}`;
					const damage = {
						title: attack.name,
						spec: attack.damage,
						parts: attack.damageParts,
						note: describeBonusDice(resolved.diceBonuses.filter((b) => b.target === "weaponDamage")),
						number: { key: numberKeys.damage(attack.entryId), name: `${attack.name} damage modifier`, value: attack.damage.modifier, worked: attack.damageWorked, signed: true },
						testID,
					};
					const hitRequest: D20Request = {
						title: attack.name,
						kindLabel: "Attack roll",
						bonusLabel: "Attack bonus",
						kind: "attack",
						parts: attack.hit.parts,
						number: { key: numberKeys.hit(attack.entryId), name: `${attack.name} attack bonus`, value: attack.hit.total, worked: attack.hit.worked, signed: true },
						rollType: "attack",
						damage,
						testID,
					};
					const dimmed = !set.equipped;
					const props = [...attack.properties, ...(attack.mastery ? [`Mastery: ${attack.mastery}`] : [])].join(" · ");
					const title = [attack.name, ...card.extras].join(" + ");
					const body = (
						<View
							testID={testID}
							style={[
								styles.card,
								{ borderColor: t.accent, backgroundColor: t.card, opacity: dimmed ? 0.5 : 1 },
								!dimmed && styles.cardActive,
							]}
						>
							<View style={styles.cardHeader}>
								<Text style={[styles.weapon, { color: t.accent, fontFamily: t.fontDisplay }]} numberOfLines={2}>
									{title}
								</Text>
								<Text style={[styles.setName, { color: t.muted }]}>{setCaption(set)}</Text>
							</View>
							{props ? <Text style={[styles.props, { color: t.muted }]}>{props}</Text> : null}
							<View style={styles.tiles}>
								<Touchable
									testID={`${testID}-hit`}
									accessibilityLabel={`${attack.name} attack, ${signed(attack.hit.total)}${handWords(attack.hit.worked)}`}
									accessibilityHint={dimmed ? undefined : "Rolls the attack"}
									longPressLabel="Show attack bonus and roll options"
									disabled={dimmed}
									onPress={() => roller.fastRoll(hitRequest)}
									onLongPress={() => roller.rollOptions(hitRequest)}
									style={[styles.tile, styles.hitTile, { borderColor: t.accent, backgroundColor: t.surface }]}
								>
									<Text style={[styles.tileLabel, { color: t.accent, fontFamily: t.fontDisplay }]}>Hit</Text>
									<Text style={[styles.tileValue, { color: t.ink }]}>
										{signed(attack.hit.total)}
										<HandMark worked={attack.hit.worked} />
									</Text>
								</Touchable>
								<Touchable
									testID={`${testID}-damage`}
									accessibilityLabel={`${attack.name} damage, ${formatDamage(attack.damage)}${handWords(attack.damageWorked)}`}
									accessibilityHint={dimmed ? undefined : "Rolls damage"}
									longPressLabel="Show damage and roll options"
									disabled={dimmed}
									onPress={() => roller.fastDamage(damage)}
									onLongPress={() => roller.damageOptions(damage)}
									style={[styles.tile, styles.damageTile, { borderColor: t.accent, backgroundColor: t.surface }]}
								>
									<Text style={[styles.tileLabel, { color: t.accent, fontFamily: t.fontDisplay }]}>Damage</Text>
									<Text style={[styles.tileValue, { color: t.ink }]} numberOfLines={1} adjustsFontSizeToFit>
										{formatDamage(attack.damage)}
										<HandMark worked={attack.damageWorked} />
									</Text>
								</Touchable>
							</View>
						</View>
					);
					return dimmed ? (
						<Touchable
							key={card.key}
							testID={`set-${set.id}`}
							accessibilityLabel={`${set.name}, not equipped`}
							accessibilityHint="Offers to equip this set"
							onPress={() => offerEquip(set)}
						>
							{body}
						</Touchable>
					) : (
						<View key={card.key}>{body}</View>
					);
				})
			)}
		</SubBox>
	);
}

/**
 * The caption at a card's top right: "BIG AXE · EQUIPPED" for a saved set,
 * just "EQUIPPED" for the fallback set of equipped weapons.
 *
 * @param set - The card's weapon set.
 * @returns The caption.
 */
export function setCaption(set: WeaponSet): string {
	if (set.id === "equipped") return "EQUIPPED";
	return set.equipped ? `${set.name.toUpperCase()} · EQUIPPED` : set.name.toUpperCase();
}

const styles = StyleSheet.create({
	hint: { fontFamily: FONTS.bodyItalic, fontSize: 14, textAlign: "right", marginBottom: 4 },
	none: { fontFamily: FONTS.bodyItalic, fontSize: 16 },
	card: { borderWidth: 1.5, padding: 12, marginTop: 10 },
	cardActive: { borderWidth: 3 },
	cardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 8 },
	weapon: { fontSize: 22, flexShrink: 1 },
	setName: { fontFamily: FONTS.body, fontSize: 12, letterSpacing: 1 },
	props: { fontFamily: FONTS.bodyItalic, fontSize: 15, marginTop: 2 },
	tiles: { flexDirection: "row", gap: 8, marginTop: 10 },
	tile: { borderWidth: 1.5, borderRadius: 6, alignItems: "center", paddingVertical: 6, paddingHorizontal: 8 },
	hitTile: { flex: 2 },
	damageTile: { flex: 5 },
	tileLabel: { fontSize: 12, letterSpacing: 0.5 },
	tileValue: { fontFamily: FONTS.bodyBold, fontSize: 24 },
	table: { borderWidth: 1, borderRadius: 8, marginBottom: 8 },
	tableRow: { fontFamily: FONTS.body, fontSize: 16, paddingVertical: 8, paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth },
	bold: { fontFamily: FONTS.bodyBold },
});
