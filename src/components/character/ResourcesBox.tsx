/**
 * The Character pane's Resources box (docs/UI_DESIGN.md, "Character pane"):
 * one row per limited-use pool from the character's features, with when it
 * resets. Up to 5 uses show as pips; bigger pools (Lay on Hands) show
 * − value + and Set for typing a number.
 */

import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { SubBox, ResourceTracker, Stepper, usePopup } from "../ui";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import { useCharacterStore } from "../../store/characterStore";
import type { ResolvedResource } from "../../engine/mechanicalEffects";
import { initializeResourcePools } from "../../engine/resources";
import type { ClassResourcePool } from "../../types/character";

/** Reset labels shown beside each pool. */
const RESET_LABELS: Record<ResolvedResource["resetOn"], string> = {
	shortRest: "Short rest",
	longRest: "Long rest",
	dawn: "Dawn",
	never: "No reset",
};

/** A pool to show: its resolved definition and current state. */
export interface ResourceRow {
	key: string;
	name: string;
	reset: string;
	current: number;
	max: number;
}

/**
 * Lists the pools to show: every resolved resource with a maximum above 0.
 * A resource with no saved pool yet starts full at its level's maximum.
 * Pips-sized pools come first, then by name.
 *
 * @param resources - Resolved resources from features.
 * @param pools - The character's saved pools.
 * @param level - Character level (for a new pool's maximum).
 * @returns Rows to show.
 */
export function resourceRows(
	resources: ResolvedResource[],
	pools: Record<string, ClassResourcePool>,
	level: number,
): ResourceRow[] {
	const fresh = initializeResourcePools(resources, level);
	return resources
		.map((r) => {
			const pool = pools[r.resourceKey] ?? fresh[r.resourceKey];
			return { key: r.resourceKey, name: r.displayName, reset: RESET_LABELS[r.resetOn], current: pool.current, max: pool.max };
		})
		.filter((r) => r.max > 0)
		.sort((a, b) => Number(a.max > 5) - Number(b.max > 5) || a.name.localeCompare(b.name));
}

/**
 * The Resources box.
 *
 * Side effect: changing a pool saves the character's resources.
 *
 * @returns The box, or nothing before the character loads.
 */
export function ResourcesBox() {
	const t = useTheme();
	const popup = usePopup();
	const state = useCharacterStore((s) => s.activeState);
	const resolved = useCharacterStore((s) => s.resolvedEffects);
	const level = useCharacterStore((s) => s.characterLevel);
	const updateResources = useCharacterStore((s) => s.updateResources);
	if (!state || !resolved) return null;
	const rows = resourceRows(resolved.resources, state.classResources, level);

	const setPool = (key: string, current: number) => {
		const pools = useCharacterStore.getState().activeState?.classResources ?? {};
		const row = rows.find((r) => r.key === key);
		const max = pools[key]?.max ?? row?.max;
		if (max === undefined) return;
		void updateResources({ ...pools, [key]: { current: Math.max(0, Math.min(max, current)), max } });
	};

	const openSet = (row: ResourceRow) => {
		let value = row.current;
		popup.open({
			title: row.name,
			subtitle: `Set · ${row.max} max`,
			testID: "resource-set",
			children: <SetValue initial={row.current} max={row.max} onChange={(v) => (value = v)} />,
			actions: [
				{ label: "Cancel", variant: "secondary" },
				{ label: "Set", onPress: () => setPool(row.key, value) },
			],
		});
	};

	return (
		<SubBox label="Resources" testID="resources-box">
			{rows.length === 0 ? (
				<Text testID="resources-none" style={[styles.none, { color: t.muted }]}>
					No limited-use features yet.
				</Text>
			) : (
				rows.map((row, i) => (
					<View
						key={row.key}
						style={[styles.row, row.max > 5 && i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }]}
					>
						<Text style={[styles.name, { color: t.ink }]} numberOfLines={2}>
							{row.name}
						</Text>
						<Text style={[styles.reset, { color: t.muted }]}>{row.reset}</Text>
						<ResourceTracker
							current={row.current}
							max={row.max}
							label={row.name}
							onChange={(n) => setPool(row.key, n)}
							onSet={() => openSet(row)}
							testID={`resource-${row.key}`}
						/>
					</View>
				))
			)}
		</SubBox>
	);
}

/**
 * The Set popup's value stepper.
 *
 * @param props.initial - Starting value.
 * @param props.max - Pool maximum.
 * @param props.onChange - Called with each new value.
 * @returns The stepper.
 */
function SetValue({ initial, max, onChange }: { initial: number; max: number; onChange: (v: number) => void }) {
	const [value, setValue] = useState(initial);
	return (
		<Stepper
			value={value}
			min={0}
			max={max}
			step={1}
			onChange={(v) => {
				setValue(v);
				onChange(v);
			}}
			format={(v) => `${v} / ${max}`}
			accessibilityLabel="Uses left"
			testID="resource-set-value"
		/>
	);
}

const styles = StyleSheet.create({
	none: { fontFamily: FONTS.bodyItalic, fontSize: 16 },
	row: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8 },
	name: { flex: 1, fontFamily: FONTS.bodySemiBold, fontSize: 18 },
	reset: { fontFamily: FONTS.bodyItalic, fontSize: 14 },
});
