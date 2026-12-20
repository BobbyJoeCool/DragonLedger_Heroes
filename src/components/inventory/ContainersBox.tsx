/**
 * The Inventory pane's Containers box: each container folds open or closed
 * and has a weight bar ("32 / 30 lb", red when over). A container whose
 * contents don't count (Bag of Holding) says so. **+ Add container** opens
 * the picker on Containers.
 */

import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { SubBox, usePopup } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import { containerInfo, contentsOf, contentsWeight, itemFor, itemName, unitWeight } from "../../engine/inventory";
import type { InventoryEntry } from "../../types/character";
import type { ContentItem } from "../../types/content";
import { formStyles, ItemRow } from "./inventoryShared";
import { openItemActions, openItemDetail } from "./itemPopups";
import { openAddItemPicker } from "./addItemPicker";
import { itemSubLine } from "./itemText";

/**
 * Renders the Containers box.
 *
 * @param props.containers - Container entries not inside another container.
 * @param props.items - Content rows by id.
 * @param props.size - The character's size (for the picker's drag limit).
 * @returns The box.
 */
export function ContainersBox({ containers, items, size }: { containers: InventoryEntry[]; items: Record<string, ContentItem>; size: string | null }) {
	const t = useTheme();
	const popup = usePopup();
	const [open, setOpen] = useState<Set<string>>(new Set());
	/**
	 * Folds or unfolds a container.
	 *
	 * @param id - The container's entry id.
	 */
	const toggle = (id: string) => {
		const next = new Set(open);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		setOpen(next);
	};
	return (
		<SubBox label="Containers" testID="containers-box">
			{containers.length === 0 ? <Text style={[formStyles.note, { color: t.muted }]}>No containers.</Text> : null}
			{containers.map((c) => (
				<ContainerCard key={c.id} container={c} items={items} size={size} openIds={open} onToggle={toggle} />
			))}
			<Touchable
				onPress={() => openAddItemPicker(popup, "containers", size)}
				accessibilityLabel="Add container"
				style={[styles.add, { borderColor: t.accent }]}
				testID="container-add"
			>
				<Text style={[styles.addText, { color: t.accent }]}>+ Add container</Text>
			</Touchable>
		</SubBox>
	);
}

/**
 * One container: a header that folds it, its weight bar, and its contents
 * when open. A container inside it shows as its own nested card.
 *
 * @param props.container - The container entry.
 * @param props.items - Content rows by id.
 * @param props.size - The character's size (for item details).
 * @param props.openIds - Ids of the unfolded containers.
 * @param props.onToggle - Folds or unfolds a container by id.
 * @param props.seen - Ids of the cards it's nested in (guards against loops).
 * @returns The card.
 */
function ContainerCard({
	container,
	items,
	size,
	openIds,
	onToggle,
	seen = new Set(),
}: {
	container: InventoryEntry;
	items: Record<string, ContentItem>;
	size: string | null;
	openIds: Set<string>;
	onToggle: (id: string) => void;
	seen?: Set<string>;
}) {
	const open = openIds.has(container.id);
	const t = useTheme();
	const popup = usePopup();
	const inventory = useCharacterStore((s) => s.activeState?.inventory ?? []);
	const item = itemFor(container, items);
	const info = containerInfo(container, item)!;
	const contents = contentsOf(inventory, container.id);
	const load = Math.round(contentsWeight(inventory, container.id, items) * 100) / 100;
	const over = load - info.capacity;
	const name = itemName(container, item);
	const count = contents.reduce((n, e) => n + e.quantity, 0);
	const note = info.contentsWeightless
		? `Bag itself weighs ${info.selfWeight} lb; contents don't count`
		: `${container.equipped ? "Worn · " : ""}counts toward your load${over > 0 ? ` · ${Math.round(over * 100) / 100} lb over` : ""}`;
	return (
		<View style={[styles.card, { borderColor: t.border, backgroundColor: t.surface }]} testID={`container-${container.id}`}>
			<Touchable
				onPress={() => onToggle(container.id)}
				onLongPress={() => openItemActions(popup, container.id, items, size)}
				longPressLabel="Container actions"
				accessibilityLabel={`${name}, ${load} of ${info.capacity} pounds, ${open ? "open" : "closed"}`}
				testID={`container-${container.id}-header`}
			>
				<View style={styles.head}>
					<Text style={[styles.arrow, { color: t.accent }]}>{open ? "▼" : "▶"}</Text>
					<Text style={[styles.name, { color: t.accent, fontFamily: t.fontDisplay }]}>{name}</Text>
					<Text style={[styles.load, { color: over > 0 ? t.danger : t.ink }]} testID={`container-${container.id}-load`}>
						{load} / {info.capacity} lb{info.contentsWeightless ? ` · ${count} item${count === 1 ? "" : "s"}` : ""}
					</Text>
				</View>
				<Text style={[styles.note, { color: t.muted }]}>{note}</Text>
				<View style={[styles.bar, { borderColor: over > 0 ? t.danger : t.accent }]}>
					<View
						style={[
							styles.fill,
							{ width: `${Math.min(100, (load / info.capacity) * 100)}%`, backgroundColor: over > 0 ? t.danger : t.accent },
						]}
					/>
				</View>
			</Touchable>
			{open ? (
				<View style={styles.contents} testID={`container-${container.id}-contents`}>
					{contents.length === 0 ? <Text style={[formStyles.note, { color: t.muted }]}>Empty.</Text> : null}
					{contents.map((e) => {
						const it = itemFor(e, items);
						if (containerInfo(e, it) && !seen.has(e.id)) {
							return (
								<ContainerCard
									key={e.id}
									container={e}
									items={items}
									size={size}
									openIds={openIds}
									onToggle={onToggle}
									seen={new Set(seen).add(container.id)}
								/>
							);
						}
						return (
							<ItemRow
								key={e.id}
								name={itemName(e, it)}
								quantity={e.quantity}
								sub={itemSubLine(e, it)}
								weight={unitWeight(e, it) * e.quantity}
								onPress={() => openItemDetail(popup, e.id, items, size)}
								onLongPress={() => openItemActions(popup, e.id, items, size)}
								testID={`item-${e.id}`}
							/>
						);
					})}
				</View>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	card: { borderWidth: 1, borderRadius: radii.sm, padding: 10, marginTop: 8 },
	head: { flexDirection: "row", alignItems: "center", gap: 8 },
	arrow: { fontSize: 14, width: 16 },
	name: { flex: 1, fontSize: 19 },
	load: { fontFamily: FONTS.body, fontSize: 15 },
	note: { fontFamily: FONTS.bodyItalic, fontSize: 14, marginLeft: 24, marginTop: 2 },
	bar: { height: 8, borderWidth: 1, borderRadius: radii.full, overflow: "hidden", marginLeft: 24, marginTop: 6 },
	fill: { height: "100%" },
	contents: { marginTop: 6, marginLeft: 12 },
	add: { borderWidth: 1.5, borderStyle: "dashed", borderRadius: radii.full, paddingVertical: 12, alignItems: "center", marginTop: 10 },
	addText: { fontFamily: FONTS.bodySemiBold, fontSize: 17 },
});
