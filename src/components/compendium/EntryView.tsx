/**
 * The Compendium's entry card (docs/UI_DESIGN.md, "Compendium tab", column 3),
 * shared with the pickers' detail cards: the title in the display font, its
 * kind line and source chip, a tapered divider, then a body for each kind of
 * entry. Spells show their stat lines and class chips; items their price,
 * weight and combat numbers; feats, classes, species and backgrounds their
 * text and features; monsters read like a stat block whose attack lines can
 * be tapped to roll.
 */

import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Chip, TaperedDivider } from "../ui";
import { Touchable } from "../gestures";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, radii } from "../../theme/tokens";
import { getByIds } from "../../db/contentDb";
import {
	MONSTER_ABILITIES,
	abilityModifier,
	averageHp,
	bonusesText,
	costText,
	crText,
	featTypeLabel,
	jsonList,
	jsonObject,
	keysText,
	monsterAttack,
	monsterKindLine,
	monsterXp,
	sensesText,
	signedText,
	sourceLabel,
	speedText,
	titleWords,
	weightLabel,
	type CompendiumEntry,
	type MonsterAttack,
	type RuleEntry,
} from "../../engine/compendium";
import { formatDamage } from "../../engine/rolls";
import { isShield, weaponProperties } from "../../engine/sheetStats";
import { SPELLCASTING_ABILITY } from "../../engine/spellbook";
import { featText } from "../../data/addToCharacter";
import { SpellDetailBody, spellKindLine } from "../spells/spellPopups";
import { PopupText } from "../rolls/RollViews";
import type { RawRow } from "./useCompendium";
import type {
	ContentAction,
	ContentBackground,
	ContentClass,
	ContentFeature,
	ContentItem,
	ContentMonster,
	ContentRace,
	ContentSpell,
} from "../../types/content";

/** Props for {@link EntryView}. */
export interface EntryViewProps {
	entry: CompendiumEntry;
	/** The entry's row, raw from the database. */
	row: RawRow;
	/** Class names by id, for a spell's class chips. */
	classNames: Record<string, string>;
	/** Called when a monster's attack line is tapped; omit to make attack lines plain text. */
	onAttack?: (attack: MonsterAttack) => void;
	/** Leaves out the title block (a popup already shows the title). */
	hideTitle?: boolean;
}

/**
 * The kind line under an entry's title ("1st-level Enchantment", "Large Monstrosity, Unaligned").
 *
 * @param entry - The entry.
 * @param row - Its row.
 * @returns The line.
 */
export function entryKindLine(entry: CompendiumEntry, row: RawRow): string {
	switch (entry.category) {
		case "spells":
			return spellKindLine(row as unknown as ContentSpell);
		case "monsters":
			return monsterKindLine(row as unknown as ContentMonster);
		case "feats":
			return featTypeLabel((row as unknown as ContentFeature).featureType);
		case "rules":
			return `Rule · ${(row as unknown as RuleEntry).topic}`;
		default:
			return entry.sub;
	}
}

/**
 * The entry card.
 *
 * Side effects: monster, class, species and background entries read their
 * features and actions from the content tables.
 *
 * @param props - See {@link EntryViewProps}.
 * @returns The card.
 */
export function EntryView({ entry, row, classNames, onAttack, hideTitle }: EntryViewProps) {
	const t = useTheme();
	return (
		<View testID="compendium-entry">
			{hideTitle ? null : (
				<>
					<View style={styles.titleRow}>
						<View style={styles.flex}>
							<Text
								accessibilityRole="header"
								style={[styles.title, { color: t.accent, fontFamily: t.fontDisplay }]}
								testID="compendium-entry-title"
							>
								{entry.name}
							</Text>
							<Text style={[styles.kind, { color: t.muted }]}>{entryKindLine(entry, row)}</Text>
						</View>
						<Chip label={sourceLabel(entry.sourceId)} testID="compendium-entry-source" />
					</View>
					<TaperedDivider />
				</>
			)}
			<View style={styles.body}>
				<EntryBody entry={entry} row={row} classNames={classNames} onAttack={onAttack} />
			</View>
		</View>
	);
}

/**
 * The card's body for the entry's kind.
 *
 * @param props - See {@link EntryViewProps}.
 * @returns The body.
 */
function EntryBody({ entry, row, classNames, onAttack }: EntryViewProps) {
	switch (entry.category) {
		case "spells":
			return <SpellBody spell={row as unknown as ContentSpell} classNames={classNames} />;
		case "equipment":
		case "magicItems":
			return <ItemBody item={row as unknown as ContentItem} />;
		case "feats":
			return <FeatBody feat={row as unknown as ContentFeature} />;
		case "classes":
			return <ClassBody cls={row as unknown as ContentClass} />;
		case "species":
			return <SpeciesBody race={row as unknown as ContentRace} />;
		case "backgrounds":
			return <BackgroundBody background={row as unknown as ContentBackground} />;
		case "monsters":
			return <MonsterBlock monster={row as unknown as ContentMonster} onAttack={onAttack} />;
		case "rules":
			return <PopupText>{(row as unknown as RuleEntry).text}</PopupText>;
		case "conditions":
			return <PopupText>{(row.description as string | null)?.trim() || "No description."}</PopupText>;
	}
}

/**
 * One stat line: a small-caps label and its value.
 *
 * @param props.label - The label.
 * @param props.value - The value; the line is left out when null or empty.
 * @returns The line, or null.
 */
export function StatLine({ label, value }: { label: string; value: string | null | undefined }) {
	const t = useTheme();
	if (!value) return null;
	return (
		<View style={styles.stat}>
			<Text style={[styles.statLabel, { color: t.accent, fontFamily: t.fontDisplay }]}>{label}</Text>
			<Text style={[styles.statValue, { color: t.ink }]}>{value}</Text>
		</View>
	);
}

/**
 * A thin rule between sections.
 *
 * @returns The rule.
 */
function Rule() {
	const t = useTheme();
	return <View style={[styles.rule, { backgroundColor: t.accent }]} />;
}

/**
 * A section heading inside a card ("Actions", "Features").
 *
 * @param props.title - The heading.
 * @returns The heading.
 */
function Heading({ title }: { title: string }) {
	const t = useTheme();
	return (
		<Text accessibilityRole="header" style={[styles.heading, { color: t.accent, fontFamily: t.fontDisplay }]}>
			{title}
		</Text>
	);
}

/**
 * A spell: the shared detail body, then its classes as chips.
 *
 * @param props.spell - The spell row.
 * @param props.classNames - Class names by id.
 * @returns The body.
 */
function SpellBody({ spell, classNames }: { spell: ContentSpell; classNames: Record<string, string> }) {
	const t = useTheme();
	const classes = jsonList(spell.classes)
		.map((id) => classNames[id] ?? titleWords(id.replace(/^.*?_/, "")))
		.sort();
	return (
		<View>
			<SpellDetailBody spell={spell} />
			{classes.length ? (
				<View style={styles.chipRow} testID="compendium-spell-classes">
					<Text style={[styles.statLabel, styles.chipLabel, { color: t.accent, fontFamily: t.fontDisplay }]}>Classes</Text>
					{classes.map((c) => (
						<Chip key={c} label={c} />
					))}
				</View>
			) : null}
		</View>
	);
}

/**
 * An item: type, price, weight, then weapon or armor numbers, magic details and text.
 *
 * @param props.item - The item row.
 * @returns The body.
 */
export function ItemBody({ item }: { item: ContentItem }) {
	const { properties, mastery } = weaponProperties(item);
	const extra = jsonObject(item.extraData);
	const damage = item.damageDice ? `${item.damageDice}${item.damageType ? ` ${item.damageType}` : ""}` : null;
	let ac: string | null = null;
	if (item.baseAc !== null && item.baseAc !== undefined) {
		if (isShield(item)) ac = `+${item.baseAc}`;
		else if (extra.addDexMod) ac = `${item.baseAc} + Dex modifier${item.maxDexBonus ? ` (max ${item.maxDexBonus})` : ""}`;
		else ac = String(item.baseAc);
	}
	const attune = item.requiresAttunement ? (typeof extra.attunementDetail === "string" ? `Required (${extra.attunementDetail})` : "Required") : null;
	return (
		<View testID="compendium-item-body">
			<StatLine label="Type" value={titleWords(item.type)} />
			<StatLine label="Cost" value={costText(item.cost) === "—" ? null : costText(item.cost)} />
			<StatLine label="Weight" value={weightLabel(item.weight) === "—" ? null : weightLabel(item.weight)} />
			<StatLine label="Damage" value={damage} />
			<StatLine label="Properties" value={properties.join(", ")} />
			<StatLine label="Mastery" value={mastery} />
			<StatLine label="Range" value={item.weaponRange ? `${item.weaponRange} ft` : null} />
			<StatLine label="Armor class" value={ac} />
			<StatLine label="Armor" value={isShield(item) ? "Shield" : item.armorType ? titleWords(item.armorType) : null} />
			<StatLine label="Stealth" value={item.stealthDisadvantage ? "Disadvantage" : null} />
			<StatLine label="Strength" value={typeof extra.strRequired === "number" ? `${extra.strRequired} required` : null} />
			<StatLine label="Rarity" value={item.rarity ? titleWords(item.rarity) : null} />
			<StatLine label="Attunement" value={attune} />
			<StatLine label="Charges" value={item.charges ? String(item.charges) : null} />
			{item.description ? (
				<>
					<Rule />
					<PopupText>{item.description}</PopupText>
				</>
			) : null}
		</View>
	);
}

/**
 * A feat: its type and prerequisite, then its text and benefits.
 *
 * @param props.feat - The feat row (benefits as JSON text).
 * @returns The body.
 */
function FeatBody({ feat }: { feat: ContentFeature }) {
	return (
		<View>
			<StatLine label="Type" value={featTypeLabel(feat.featureType)} />
			<StatLine label="Prerequisite" value={feat.prerequisite} />
			<Rule />
			<PopupText>{featText(feat as ContentFeature & { mechanicalEffects: unknown }) ?? "No description."}</PopupText>
		</View>
	);
}

/**
 * A class: hit die, saving throws and spellcasting, its text, and its features by level.
 *
 * @param props.cls - The class row.
 * @returns The body.
 */
function ClassBody({ cls }: { cls: ContentClass }) {
	const progression = parseProgression(cls.progression);
	const saves = jsonList(cls.savingThrowProficiencies).map(titleWords).join(", ");
	// The stored ability is only a guess from the caster type (Open5e has none), so the 2024 table comes first, as on the spell sheet.
	const ability = SPELLCASTING_ABILITY[cls.id.replace(/^.*?_/, "").toLowerCase()] ?? cls.spellcastingAbility?.toUpperCase() ?? null;
	const caster = !cls.casterType || cls.casterType === "NONE" ? "None" : `${titleWords(cls.casterType)} caster${ability ? ` (${ability})` : ""}`;
	return (
		<View>
			<StatLine label="Hit die" value={`d${cls.hitDie}`} />
			<StatLine label="Saving throws" value={saves} />
			<StatLine label="Spellcasting" value={caster} />
			{cls.description ? (
				<>
					<Rule />
					<PopupText>{cls.description}</PopupText>
				</>
			) : null}
			<FeatureList ids={progression.map((p) => p.featureId)} levels={progression.map((p) => p.level)} brief />
		</View>
	);
}

/**
 * Reads a progression ([{level, featureId}]).
 *
 * @param raw - The JSON text.
 * @returns The rows, sorted by level; empty on bad text.
 */
function parseProgression(raw: string | null | undefined): { level: number; featureId: string }[] {
	try {
		const v = JSON.parse(raw ?? "[]") as { level: number; featureId: string }[];
		return Array.isArray(v) ? v.filter((r) => r && typeof r.featureId === "string").sort((a, b) => a.level - b.level) : [];
	} catch {
		return [];
	}
}

/**
 * A species: size and speed, its text, then its traits.
 *
 * @param props.race - The species row.
 * @returns The body.
 */
function SpeciesBody({ race }: { race: ContentRace }) {
	return (
		<View>
			<StatLine label="Size" value={titleWords(race.size)} />
			<StatLine label="Speed" value={`${race.speed} ft`} />
			{race.description ? (
				<>
					<Rule />
					<PopupText>{race.description}</PopupText>
				</>
			) : null}
			<FeatureList ids={jsonList(race.featureIds)} title="Traits" />
		</View>
	);
}

/**
 * A background: skills, tools, languages and equipment, its text, then its feat and features.
 *
 * @param props.background - The background row.
 * @returns The body.
 */
function BackgroundBody({ background }: { background: ContentBackground }) {
	return (
		<View>
			<StatLine label="Skills" value={jsonList(background.skillProficiencies).join(", ")} />
			<StatLine label="Tools" value={jsonList(background.toolProficiencies).join(", ")} />
			<StatLine label="Languages" value={background.languages ? `${background.languages} of your choice` : null} />
			<StatLine label="Equipment" value={background.equipment} />
			{background.description ? (
				<>
					<Rule />
					<PopupText>{background.description}</PopupText>
				</>
			) : null}
			<FeatureList ids={jsonList(background.featureIds)} />
		</View>
	);
}

/**
 * Features read by id: a heading, then each name with its text (or, brief, "Level N · Name").
 * A feature listed more than once (granted at several levels) shows once per listing.
 *
 * Side effect: reads contentFeatures.
 *
 * @param props.ids - Feature ids, in order (may repeat).
 * @param props.title - The heading.
 * @param props.levels - The level of each listing, matching `ids` by position (a class's list).
 * @param props.brief - Show names only, with their level.
 * @returns The list, or null when none are found.
 */
function FeatureList({ ids, title = "Features", levels, brief }: { ids: string[]; title?: string; levels?: number[]; brief?: boolean }) {
	const t = useTheme();
	const rows = useRowsByIds<ContentFeature>("contentFeatures", [...new Set(ids)]);
	const byId = new Map(rows.map((r) => [r.id, r]));
	const listed = ids.map((id, i) => ({ feature: byId.get(id), level: levels?.[i] ?? null, key: `${id}-${i}` })).filter((x) => !!x.feature);
	if (!listed.length) return null;
	return (
		<View testID="compendium-features">
			<Heading title={title} />
			{listed.map(({ feature: f, level, key }) =>
				brief ? (
					<Text key={key} style={[styles.line, { color: t.ink }]} testID={`compendium-feature-${key}`}>
						<Text style={{ color: t.muted }}>{level ? `Level ${level} · ` : ""}</Text>
						{f!.name}
					</Text>
				) : (
					<Text key={key} style={[styles.para, { color: t.ink }]}>
						<Text style={styles.bold}>{f!.name}. </Text>
						{f!.description ?? ""}
					</Text>
				),
			)}
		</View>
	);
}

/**
 * Reads rows by id and keeps them in the ids' order.
 *
 * Side effect: reads the table (again when the ids change).
 *
 * @param table - The content table.
 * @param ids - Row ids.
 * @returns The rows found, in order; empty until read.
 */
function useRowsByIds<T extends { id: string }>(table: "contentFeatures" | "contentActions", ids: string[]): T[] {
	const key = ids.join("|");
	const [rows, setRows] = useState<T[]>([]);
	useEffect(() => {
		let cancelled = false;
		const wanted = key ? key.split("|") : [];
		getByIds<T>(table, wanted)
			.then((found) => {
				if (cancelled) return;
				const byId = new Map(found.map((r) => [r.id, r]));
				setRows(wanted.map((id) => byId.get(id)).filter((r): r is T => !!r));
			})
			.catch(() => !cancelled && setRows([]));
		return () => {
			cancelled = true;
		};
	}, [table, key]);
	return rows;
}

/**
 * A monster's stat block: AC, HP and Speed; the ability table; saves, skills,
 * defenses, senses, languages and CR; then traits and each kind of action.
 * Attack lines can be tapped to roll.
 *
 * Side effect: reads the monster's traits and actions.
 *
 * @param props.monster - The monster row.
 * @param props.onAttack - Called with a tapped attack; omit for plain lines.
 * @returns The stat block.
 */
function MonsterBlock({ monster, onAttack }: { monster: ContentMonster; onAttack?: (attack: MonsterAttack) => void }) {
	const t = useTheme();
	const scores = jsonObject(monster.abilityScores);
	const hp = averageHp(monster.hitDice);
	const xp = monsterXp(monster);
	const groups: [string, string | null][] = [
		["Actions", monster.actionIds],
		["Bonus Actions", monster.bonusActionIds],
		["Reactions", monster.reactionIds],
		["Legendary Actions", monster.legendaryActionIds],
	];
	const traits = useRowsByIds<ContentFeature>("contentFeatures", jsonList(monster.featureIds));
	const actionIds = groups.flatMap(([, raw]) => jsonList(raw));
	const actions = useRowsByIds<ContentAction>("contentActions", actionIds);
	const byId = new Map(actions.map((a) => [a.id, a]));
	return (
		<View testID="compendium-monster">
			<Text style={[styles.line, { color: t.ink }]}>
				<Text style={[styles.bold, { color: t.accent }]}>AC </Text>
				{monster.ac}
				{monster.acType ? ` (${monster.acType})` : ""}
				<Text style={[styles.bold, { color: t.accent }]}>{"   HP "}</Text>
				{hp !== null ? `${hp} (${monster.hitDice})` : monster.hitDice}
			</Text>
			<Text style={[styles.line, { color: t.ink }]}>
				<Text style={[styles.bold, { color: t.accent }]}>Speed </Text>
				{speedText(monster.speeds)}
			</Text>
			<View style={[styles.abilities, { borderColor: t.border, backgroundColor: t.surface }]} testID="compendium-monster-abilities">
				{MONSTER_ABILITIES.map(([label, key]) => {
					const score = typeof scores[key] === "number" ? (scores[key] as number) : 10;
					return (
						<View key={label} style={styles.ability} accessible accessibilityLabel={`${label} ${score}, modifier ${signedText(abilityModifier(score))}`}>
							<Text style={[styles.abilityLabel, { color: t.accent, fontFamily: t.fontDisplay }]}>{label}</Text>
							<Text style={[styles.abilityValue, { color: t.ink }]}>
								{score} <Text style={{ color: t.muted }}>({signedText(abilityModifier(score))})</Text>
							</Text>
						</View>
					);
				})}
			</View>
			<StatLine label="Saving throws" value={bonusesText(monster.savingThrows, true)} />
			<StatLine label="Skills" value={bonusesText(monster.skillProficiencies)} />
			<StatLine label="Vulnerable" value={keysText(monster.vulnerabilities)} />
			<StatLine label="Resistant" value={keysText(monster.resistances)} />
			<StatLine label="Immune" value={[keysText(monster.immunities), keysText(monster.conditionImmunities)].filter(Boolean).join("; ")} />
			<StatLine label="Senses" value={sensesText(monster.senses)} />
			<StatLine label="Languages" value={monster.languages || "—"} />
			<StatLine label="Challenge" value={`${crText(monster.cr)}${xp !== null ? ` (${xp.toLocaleString("en-US")} XP)` : ""} · PB ${signedText(monster.proficiencyBonus)}`} />
			{traits.length ? (
				<>
					<Rule />
					<Heading title="Traits" />
					{traits.map((f) => (
						<Text key={f.id} style={[styles.para, { color: t.ink }]}>
							<Text style={styles.boldItalic}>{f.name}. </Text>
							{f.description ?? ""}
						</Text>
					))}
				</>
			) : null}
			{groups.map(([title, raw]) => {
				const list = jsonList(raw)
					.map((id) => byId.get(id))
					.filter((a): a is ContentAction => !!a);
				if (!list.length) return null;
				return (
					<View key={title}>
						<Rule />
						<Heading title={title} />
						{list.map((a) => (
							<ActionLine key={a.id} action={a} onAttack={onAttack} />
						))}
					</View>
				);
			})}
		</View>
	);
}

/**
 * One monster action. An attack shows its roll and damage and, with
 * `onAttack`, can be tapped to roll it.
 *
 * @param props.action - The action row.
 * @param props.onAttack - Called with the attack when tapped.
 * @returns The line.
 */
function ActionLine({ action, onAttack }: { action: ContentAction; onAttack?: (attack: MonsterAttack) => void }) {
	const t = useTheme();
	const attack = monsterAttack(action);
	const text = (
		<Text style={[styles.para, { color: t.ink }]}>
			<Text style={styles.boldItalic}>{action.name}. </Text>
			{action.description ?? ""}
		</Text>
	);
	if (!attack || !onAttack) return text;
	const damage = attack.damage ? `, ${formatDamage(attack.damage)}` : "";
	return (
		<Touchable
			onPress={() => onAttack(attack)}
			accessibilityRole="button"
			accessibilityLabel={`Roll ${action.name}: ${signedText(attack.attackBonus)} to hit${damage}`}
			style={[styles.attack, { borderColor: t.accent }]}
			testID={`compendium-attack-${action.id}`}
		>
			{text}
			<Text style={[styles.rollHint, { color: t.accent }]}>
				🎲 {signedText(attack.attackBonus)} to hit{damage}
			</Text>
		</Touchable>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	titleRow: { flexDirection: "row", alignItems: "flex-start", gap: 8, marginBottom: 6 },
	title: { fontSize: 30 },
	kind: { fontFamily: FONTS.bodyItalic, fontSize: 17 },
	body: { paddingTop: 10, gap: 2 },
	stat: { flexDirection: "row", gap: 8, paddingVertical: 2 },
	statLabel: { fontSize: 14, width: 110 },
	statValue: { flex: 1, fontFamily: FONTS.body, fontSize: 16 },
	rule: { height: 2, marginVertical: 10, opacity: 0.6, borderRadius: 1 },
	heading: { fontSize: 20, marginBottom: 4 },
	chipRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 10 },
	chipLabel: { width: undefined, marginRight: 4 },
	line: { fontFamily: FONTS.body, fontSize: 17, lineHeight: 24 },
	para: { fontFamily: FONTS.body, fontSize: 16, lineHeight: 23, marginBottom: 6 },
	bold: { fontFamily: FONTS.bodyBold },
	boldItalic: { fontFamily: FONTS.bodyBold, fontStyle: "italic" },
	abilities: { flexDirection: "row", flexWrap: "wrap", borderWidth: 1, borderRadius: radii.sm, marginVertical: 8, paddingVertical: 6 },
	ability: { width: "16.66%", minWidth: 64, alignItems: "center", paddingVertical: 2 },
	abilityLabel: { fontSize: 14 },
	abilityValue: { fontFamily: FONTS.bodySemiBold, fontSize: 16 },
	attack: { borderLeftWidth: 3, paddingLeft: 8, marginBottom: 6 },
	rollHint: { fontFamily: FONTS.bodySemiBold, fontSize: 14, marginTop: -2, marginBottom: 2 },
});
