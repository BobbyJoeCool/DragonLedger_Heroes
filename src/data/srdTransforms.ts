/**
 * Pure transform functions: Open5e v2 API response → SQLite row objects.
 * No database or native dependencies — safe to import in Node scripts and tests.
 *
 * All returned row objects contain only string | number | null values;
 * JSON columns are pre-stringified. Pass directly to contentDb.upsertMany()
 * or better-sqlite3's prepare().run().
 */

// ─── Constants ────────────────────────────────────────────────────────────────

export const SRD_SOURCE_ID = "srd2024";
export const SRD_DOC_KEY = "srd-2024";

// ─── Shared types ─────────────────────────────────────────────────────────────

/** A DB row: all JSON already stringified, no undefined values. */
export type Row = Record<string, string | number | null>;

export interface ClassTransformResult {
	classRow?: Row;
	subclassRow?: Row;
	features: Row[];
}

export interface RaceTransformResult {
	race: Row;
	features: Row[];
}

export interface BackgroundTransformResult {
	background: Row;
	features: Row[];
}

export interface MonsterTransformResult {
	monster: Row;
	actions: Row[];
	features: Row[];
}

// ─── Utilities ────────────────────────────────────────────────────────────────

/**
 * Turns text into a lowercase id fragment ("Dark Vision" → "dark-vision").
 *
 * @param text - The text.
 * @returns The slug.
 */
export function slugify(text: string): string {
	return text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");
}

/** True if the record belongs to the SRD 2024 document. */
export function isSrd(record: unknown): boolean {
	return (
		(record as { document?: { key?: string } }).document?.key === SRD_DOC_KEY
	);
}

// ─── Spells ───────────────────────────────────────────────────────────────────

interface ApiCastingOption {
	type: string;
	damage_roll: string | null;
	target_count: number | null;
	duration: string | null;
	range: number | null;
	concentration: boolean | null;
	shape_size: number | null;
	desc: string | null;
}

/**
 * Whether a spell's casting options are only the plain default, so there's nothing to store.
 *
 * @param opts - The API's casting options.
 * @returns True when there's one default option with no changes.
 */
function isDefaultCastingOptions(opts: ApiCastingOption[]): boolean {
	if (opts.length !== 1) return false;
	const o = opts[0];
	return (
		o.type === "default" &&
		o.damage_roll === null &&
		o.target_count === null &&
		o.duration === null &&
		o.range === null &&
		o.concentration === null &&
		o.shape_size === null &&
		o.desc === null
	);
}

/**
 * Maps an Open5e spell to a contentSpells row.
 *
 * @param api - The API record.
 * @returns The row.
 */
export function transformSpell(api: Record<string, unknown>): Row {
	const castingOptions = api.casting_options as ApiCastingOption[] | undefined;
	const storedOptions =
		!castingOptions || isDefaultCastingOptions(castingOptions)
			? null
			: castingOptions;

	const classes = (
		api.classes as Array<{ key: string }> | undefined
	)?.map((c) => c.key) ?? [];

	return {
		id: api.key as string,
		sourceId: SRD_SOURCE_ID,
		name: api.name as string,
		level: api.level as number,
		school: (api.school as { key: string }).key,
		castingTime: api.casting_time as string,
		range: (api.range_text as string) ?? String(api.range ?? ""),
		duration: api.duration as string,
		concentration: api.concentration ? 1 : 0,
		ritual: api.ritual ? 1 : 0,
		components: JSON.stringify({
			v: api.verbal ?? false,
			s: api.somatic ?? false,
			m: api.material ?? false,
			mDesc: (api.material_specified as string) || null,
			mCost: (api.material_cost as number | null) ?? null,
			mConsumed: api.material_consumed ?? false,
		}),
		classes: JSON.stringify(classes),
		description: (api.desc as string) || null,
		extraData: JSON.stringify({
			damageRoll: (api.damage_roll as string) || null,
			damageTypes:
				(api.damage_types as string[])?.length ? api.damage_types : null,
			higherLevel: (api.higher_level as string) || null,
			savingThrow: (api.saving_throw_ability as string) || null,
			attackRoll: api.attack_roll ?? false,
			targetType: (api.target_type as string) || null,
			targetCount: (api.target_count as number | null) ?? null,
			aoeShape: (api.shape_type as string | null) ?? null,
			aoeSize: (api.shape_size as number | null) ?? null,
			aoeUnit: (api.shape_size_unit as string) || null,
			castingOptions: storedOptions,
			reactionCondition: (api.reaction_condition as string | null) ?? null,
		}),
	};
}

// ─── Classes & Subclasses ─────────────────────────────────────────────────────

interface ApiGainedAt {
	level: number;
	detail: string | null;
}

interface ApiClassFeature {
	key: string;
	name: string;
	desc: string;
	feature_type: string;
	gained_at: ApiGainedAt[];
	data_for_class_table: Array<{ level: number; column_value: string }>;
}

const CLASS_FEATURE_TYPE_MAP: Record<string, string> = {
	CLASS_LEVEL_FEATURE: "CLASS",
	PROFICIENCY_BONUS: "CLASS",
	SUBCLASS_FEATURE: "SUBCLASS",
	CHOICE: "CLASS",
	CORE_TRAITS_TABLE: "CLASS",
};

/**
 * Maps an Open5e class feature to a contentFeatures row.
 *
 * @param f - The API feature.
 * @returns The row.
 */
function transformClassFeature(f: ApiClassFeature): Row {
	return {
		id: f.key,
		sourceId: SRD_SOURCE_ID,
		name: f.name,
		featureType: CLASS_FEATURE_TYPE_MAP[f.feature_type] ?? "CLASS",
		prerequisite: null,
		mechanicalEffects: JSON.stringify([f.desc]),
		description: f.desc || null,
		extraData:
			f.data_for_class_table?.length
				? JSON.stringify({ classTableData: f.data_for_class_table })
				: null,
	};
}

/**
 * The class's feature progression: every level each feature is gained at, in level order.
 *
 * @param features - The API features.
 * @returns The progression JSON ([{level, featureId}]).
 */
function buildProgression(features: ApiClassFeature[]): string {
	const entries: Array<{ level: number; featureId: string }> = [];
	for (const f of features) {
		for (const ga of f.gained_at ?? []) {
			entries.push({ level: ga.level, featureId: f.key });
		}
	}
	entries.sort((a, b) => a.level - b.level);
	return JSON.stringify(entries);
}

/**
 * Reads the die size from a hit die string ("D10" → 10).
 *
 * @param s - The string.
 * @returns The size; 8 when missing or unreadable.
 */
function hitDieFromString(s: string | null | undefined): number {
	if (!s) return 8;
	const m = s.match(/\d+/);
	return m ? parseInt(m[0], 10) : 8;
}

/**
 * Maps an Open5e class (or subclass) to its row and feature rows.
 *
 * @param api - The API record.
 * @returns The class or subclass row, and its features.
 */
export function transformClass(api: Record<string, unknown>): ClassTransformResult {
	const features = (api.features as ApiClassFeature[] | undefined) ?? [];
	const featureRows = features.map(transformClassFeature);
	const progression = buildProgression(features);
	const subclassOf = api.subclass_of as { key: string } | null;

	if (subclassOf) {
		return {
			subclassRow: {
				id: api.key as string,
				sourceId: SRD_SOURCE_ID,
				classId: subclassOf.key,
				name: api.name as string,
				progression,
				description: (api.desc as string) || null,
				extraData: null,
			},
			features: featureRows,
		};
	}

	const savingThrows = (
		(api.saving_throws as Array<{ name: string }>) ?? []
	).map((s) => s.name.toLowerCase());

	const casterType = (api.caster_type as string) ?? "NONE";
	const spellcastingAbilityMap: Record<string, string> = {
		FULL: "INT",
		HALF: "WIS",
		THIRD: "INT",
	};
	const spellcastingAbility =
		casterType !== "NONE"
			? (api.spellcasting_ability as string | null) ??
				spellcastingAbilityMap[casterType] ??
				null
			: null;

	return {
		classRow: {
			id: api.key as string,
			sourceId: SRD_SOURCE_ID,
			name: api.name as string,
			hitDie: hitDieFromString(api.hit_dice as string | null),
			primaryAbility: JSON.stringify([]),
			savingThrowProficiencies: JSON.stringify(savingThrows),
			casterType,
			spellcastingAbility,
			progression,
			description: (api.desc as string) || null,
			extraData: null,
		},
		features: featureRows,
	};
}

// ─── Races / Species ──────────────────────────────────────────────────────────

interface ApiTrait {
	name: string;
	desc: string;
	type: string | null;
	order: number;
}

/**
 * Maps an Open5e species to a contentRaces row and its trait features, reading size and speed from the traits.
 *
 * @param api - The API record.
 * @returns The row and its features.
 */
export function transformRace(api: Record<string, unknown>): RaceTransformResult {
	const traits = (api.traits as ApiTrait[] | undefined) ?? [];
	const featureRows: Row[] = [];
	const featureIds: string[] = [];
	let size = "medium";
	let speed = 30;

	for (const trait of traits) {
		const featureId = `${api.key as string}_${slugify(trait.name)}`;

		if (trait.type === "SIZE") {
			const m = trait.desc.match(/^(\w+)/);
			if (m) size = m[1].toLowerCase();
		}
		if (trait.type === "SPEED") {
			const m = trait.desc.match(/(\d+)/);
			if (m) speed = parseInt(m[1], 10);
		}

		featureRows.push({
			id: featureId,
			sourceId: SRD_SOURCE_ID,
			name: trait.name,
			featureType: "RACE_TRAIT",
			prerequisite: null,
			mechanicalEffects: JSON.stringify([trait.desc]),
			description: trait.desc || null,
			extraData: JSON.stringify({ order: trait.order }),
		});
		featureIds.push(featureId);
	}

	const progression = featureIds.map((fid) => ({ level: 1, featureId: fid }));
	const extraData: Record<string, unknown> = {};
	if (api.subspecies_of) extraData.subspeciesOf = api.subspecies_of;

	return {
		race: {
			id: api.key as string,
			sourceId: SRD_SOURCE_ID,
			name: api.name as string,
			size,
			speed,
			featureIds: JSON.stringify(featureIds),
			traits: traits.length ? JSON.stringify(traits) : null,
			progression: JSON.stringify(progression),
			description: (api.desc as string) || null,
			extraData: Object.keys(extraData).length
				? JSON.stringify(extraData)
				: null,
		},
		features: featureRows,
	};
}

// ─── Backgrounds ──────────────────────────────────────────────────────────────

interface ApiBenefit {
	name: string;
	desc: string;
	type: string;
}

const LANG_WORDS: Record<string, number> = {
	one: 1,
	two: 2,
	three: 3,
	four: 4,
};

/**
 * Maps an Open5e background to a contentBackgrounds row and its feature rows, reading proficiencies, languages and equipment from its benefits.
 *
 * @param api - The API record.
 * @returns The row and its features.
 */
export function transformBackground(
	api: Record<string, unknown>,
): BackgroundTransformResult {
	const benefits = (api.benefits as ApiBenefit[] | undefined) ?? [];
	const featureRows: Row[] = [];
	const featureIds: string[] = [];
	let skillProficiencies = "[]";
	let toolProficiencies = "[]";
	let languages = 0;
	let equipment = "";
	const extraDataItems: unknown[] = [];

	for (const benefit of benefits) {
		switch (benefit.type) {
			case "skill_proficiency":
				skillProficiencies = JSON.stringify([benefit.desc]);
				break;
			case "tool_proficiency":
				toolProficiencies = JSON.stringify([benefit.desc]);
				break;
			case "language": {
				const m = benefit.desc.match(/(\w+)\s+of\s+your\s+choice/i);
				if (m) languages = LANG_WORDS[m[1].toLowerCase()] ?? 1;
				break;
			}
			case "equipment":
				equipment = benefit.desc;
				break;
			case "feature":
			case "feat": {
				const featureId = `${api.key as string}_${slugify(benefit.name)}`;
				featureRows.push({
					id: featureId,
					sourceId: SRD_SOURCE_ID,
					name: benefit.name,
					featureType: "BACKGROUND",
					prerequisite: null,
					mechanicalEffects: JSON.stringify([benefit.desc]),
					description: benefit.desc || null,
					extraData: null,
				});
				featureIds.push(featureId);
				break;
			}
			case "ability_score": {
				const featureId = `${api.key as string}_ability-scores`;
				featureRows.push({
					id: featureId,
					sourceId: SRD_SOURCE_ID,
					name: benefit.name,
					featureType: "BACKGROUND_ASI",
					prerequisite: null,
					mechanicalEffects: JSON.stringify([benefit.desc]),
					description: benefit.desc || null,
					extraData: null,
				});
				featureIds.push(featureId);
				break;
			}
			default:
				extraDataItems.push(benefit);
		}
	}

	return {
		background: {
			id: api.key as string,
			sourceId: SRD_SOURCE_ID,
			name: api.name as string,
			skillProficiencies,
			toolProficiencies,
			languages,
			equipment,
			featureIds: JSON.stringify(featureIds),
			description: (api.desc as string) || null,
			extraData: extraDataItems.length
				? JSON.stringify(extraDataItems)
				: null,
		},
		features: featureRows,
	};
}

// ─── Items ────────────────────────────────────────────────────────────────────

/**
 * Maps an Open5e item or magic item to a contentItems row.
 *
 * @param api - The API record.
 * @param isMagic - It comes from the magic items endpoint.
 * @returns The row.
 */
export function transformItem(
	api: Record<string, unknown>,
	isMagic = false,
): Row {
	const weapon = api.weapon as Record<string, unknown> | null;
	const armor = api.armor as Record<string, unknown> | null;
	const extraData: Record<string, unknown> = {};

	let damageDice: string | null = null;
	let damageType: string | null = null;
	let weaponProperties: string | null = null;
	let weaponRange: string | null = null;
	let baseAc: number | null = null;
	let armorType: string | null = null;
	let stealthDisadvantage: number | null = null;
	let maxDexBonus: number | null = null;

	if (weapon) {
		damageDice = (weapon.damage_dice as string) ?? null;
		damageType =
			(weapon.damage_type as { key: string } | null)?.key ?? null;
		const props = weapon.properties as unknown[] | undefined;
		weaponProperties = props?.length ? JSON.stringify(props) : null;
		const r = weapon.range as number | null;
		const lr = weapon.long_range as number | null;
		if (r && lr) weaponRange = `${r}/${lr}`;
		else if (r) weaponRange = String(r);
		extraData.isSimple = weapon.is_simple ?? false;
		extraData.isImprovised = weapon.is_improvised ?? false;
	}

	if (armor) {
		baseAc = (armor.ac_base as number) ?? null;
		armorType = (armor.category as string) ?? null;
		stealthDisadvantage = armor.grants_stealth_disadvantage ? 1 : 0;
		maxDexBonus = (armor.ac_cap_dexmod as number | null) ?? null;
		extraData.addDexMod = armor.ac_add_dexmod ?? false;
		if (armor.strength_score_required)
			extraData.strRequired = armor.strength_score_required;
	}

	const size = api.size as { key: string } | null;
	if (size?.key) extraData.size = size.key;

	const category = api.category as { key: string } | null;

	let rarity: string | null = null;
	let requiresAttunement: number | null = null;
	if (isMagic) {
		const rarityObj = api.rarity as { key: string } | null;
		rarity = rarityObj?.key ?? null;
		requiresAttunement = api.requires_attunement ? 1 : 0;
		const attDetail = api.attunement_detail as string | null;
		if (attDetail) extraData.attunementDetail = attDetail;
	}

	return {
		id: api.key as string,
		sourceId: SRD_SOURCE_ID,
		name: api.name as string,
		type: category?.key ?? "adventuring-gear",
		weight: parseFloat((api.weight as string) ?? "0") || 0,
		cost: api.cost ? `${api.cost} gp` : "0 gp",
		featureIds: null,
		actionIds: null,
		damageDice,
		damageType,
		weaponProperties,
		weaponRange,
		baseAc,
		armorType,
		stealthDisadvantage,
		maxDexBonus,
		requiresAttunement,
		charges: null,
		rechargeOn: null,
		rarity,
		description: (api.desc as string) || null,
		extraData: Object.keys(extraData).length
			? JSON.stringify(extraData)
			: null,
	};
}

// ─── Monsters ─────────────────────────────────────────────────────────────────

const CR_PROF_TABLE: Array<[number, number]> = [
	[4, 2],
	[8, 3],
	[12, 4],
	[16, 5],
	[20, 6],
	[Infinity, 7],
];

/**
 * A monster's proficiency bonus from its challenge rating.
 *
 * @param cr - The rating.
 * @returns The bonus.
 */
export function crToProficiency(cr: number): number {
	for (const [threshold, bonus] of CR_PROF_TABLE) {
		if (cr <= threshold) return bonus;
	}
	return 7;
}

const ACTION_ECONOMY_MAP: Record<string, string> = {
	ACTION: "action",
	BONUS_ACTION: "bonus",
	REACTION: "reaction",
	LEGENDARY_ACTION: "legendary",
	LAIR_ACTION: "action",
	MYTHIC_ACTION: "action",
};

/**
 * An attack's damage as a formula ("2d8+5").
 *
 * @param attack - The API attack, or null.
 * @returns The formula, or null when the attack has no damage dice.
 */
function buildDamageDice(
	attack: Record<string, unknown> | null,
): string | null {
	if (!attack) return null;
	const count = attack.damage_die_count as number | null;
	const dieType = attack.damage_die_type as string | null;
	if (count == null || !dieType) return null;
	const die = dieType.toLowerCase();
	const bonus = attack.damage_bonus as number | null;
	if (bonus && bonus > 0) return `${count}${die}+${bonus}`;
	if (bonus && bonus < 0) return `${count}${die}${bonus}`;
	return `${count}${die}`;
}

/**
 * An attack's reach or range as text ("10 ft", "80/320 ft").
 *
 * @param attack - The API attack, or null.
 * @returns The text, or null when it has neither.
 */
function buildActionRange(
	attack: Record<string, unknown> | null,
): string | null {
	if (!attack) return null;
	const reach = attack.reach as number | null;
	const range = attack.range as number | null;
	const lr = attack.long_range as number | null;
	if (reach) return `${reach} ft`;
	if (range && lr) return `${range}/${lr} ft`;
	if (range) return `${range} ft`;
	return null;
}

/**
 * A monster's speeds for storage: the stat block's own speeds, with hover
 * from speed_all, marked `explicit` so the stat block shows them all.
 *
 * @param speed - Open5e's `speed` (only the speeds the stat block lists).
 * @param speedAll - Open5e's `speed_all` (every movement type), used when `speed` is missing.
 * @returns The speeds to store.
 */
export function explicitSpeeds(speed: Record<string, unknown> | undefined, speedAll: Record<string, unknown> | undefined): Record<string, unknown> {
	if (!speed) return { ...(speedAll ?? {}) };
	return { ...speed, hover: speedAll?.hover === true, explicit: true };
}

/**
 * Maps an Open5e creature to a contentMonsters row, plus its action and trait rows.
 *
 * @param api - The API record.
 * @returns The monster, its actions and its features.
 */
export function transformMonster(
	api: Record<string, unknown>,
): MonsterTransformResult {
	const monsterKey = api.key as string;
	const apiActions =
		(api.actions as Record<string, unknown>[] | undefined) ?? [];
	const apiTraits =
		(api.traits as Record<string, unknown>[] | undefined) ?? [];

	const actionRows: Row[] = [];
	const featureRows: Row[] = [];
	const actionIds: string[] = [];
	const bonusActionIds: string[] = [];
	const reactionIds: string[] = [];
	const legendaryActionIds: string[] = [];
	const lairActionIds: string[] = [];

	for (const action of apiActions) {
		const actionId = `${monsterKey}_${slugify(action.name as string)}`;
		const attacks = (action.attacks as Record<string, unknown>[]) ?? [];
		const attack = attacks[0] ?? null;

		const actionExtraData: Record<string, unknown> = {};
		if (action.usage_limits)
			actionExtraData.usageLimits = action.usage_limits;
		if (action.legendary_action_cost != null)
			actionExtraData.legendaryCost = action.legendary_action_cost;
		if (attacks.length > 1) actionExtraData.allAttacks = attacks;

		const dmgType =
			(attack?.damage_type as { key: string } | null)?.key ??
			(attack?.extra_damage_type as { key: string } | null)?.key ??
			null;

		actionRows.push({
			id: actionId,
			sourceId: SRD_SOURCE_ID,
			name: action.name as string,
			actionEconomy:
				ACTION_ECONOMY_MAP[action.action_type as string] ?? "action",
			attackBonus: (attack?.to_hit_mod as number | null) ?? null,
			saveDc: (attack?.save_dc as number | null) ?? null,
			saveAbility: (attack?.save_ability_score as string) || null,
			damageDice: buildDamageDice(attack),
			damageType: dmgType,
			range: buildActionRange(attack),
			areaOfEffect: null,
			description: (action.desc as string) || null,
			extraData: Object.keys(actionExtraData).length
				? JSON.stringify(actionExtraData)
				: null,
		});

		const t = action.action_type as string;
		if (t === "ACTION" || t === "MYTHIC_ACTION") actionIds.push(actionId);
		else if (t === "BONUS_ACTION") bonusActionIds.push(actionId);
		else if (t === "REACTION") reactionIds.push(actionId);
		else if (t === "LEGENDARY_ACTION") legendaryActionIds.push(actionId);
		else if (t === "LAIR_ACTION") lairActionIds.push(actionId);
	}

	const featureIds: string[] = [];
	let legendaryResistances = 0;

	for (const trait of apiTraits) {
		const featureId = `${monsterKey}_trait_${slugify(trait.name as string)}`;
		featureRows.push({
			id: featureId,
			sourceId: SRD_SOURCE_ID,
			name: trait.name as string,
			featureType: "MONSTER_TRAIT",
			prerequisite: null,
			mechanicalEffects: JSON.stringify([trait.desc]),
			description: (trait.desc as string) || null,
			extraData: null,
		});
		featureIds.push(featureId);

		const lrMatch = (trait.name as string).match(
			/Legendary Resistance\s*\((\d+)/i,
		);
		if (lrMatch) legendaryResistances = parseInt(lrMatch[1], 10);
	}

	const rni =
		(api.resistances_and_immunities as Record<string, unknown[]>) ?? {};
	/**
	 * A list of API objects as a JSON list of their keys.
	 *
	 * @param arr - The list.
	 * @returns The JSON, or null when the list is empty or missing.
	 */
	const toKeyArray = (arr: unknown[] | undefined): string | null =>
		arr?.length
			? JSON.stringify((arr as { key: string }[]).map((x) => x.key))
			: null;

	const cr = api.challenge_rating as number;
	const speedAll = api.speed_all as Record<string, unknown> | undefined;
	const abilityScores = api.ability_scores as
		| Record<string, number>
		| undefined;
	const savingThrows = api.saving_throws as
		| Record<string, number>
		| undefined;
	const skillBonuses = api.skill_bonuses as
		| Record<string, number>
		| undefined;

	const senses: Record<string, number | boolean> = {};
	if (api.darkvision_range) senses.darkvision = api.darkvision_range as number;
	if (api.blindsight_range) senses.blindsight = api.blindsight_range as number;
	if (api.tremorsense_range)
		senses.tremorsense = api.tremorsense_range as number;
	if (api.truesight_range) senses.truesight = api.truesight_range as number;
	senses.passivePerception = (api.passive_perception as number) ?? 10;

	const monsterExtraData: Record<string, unknown> = {
		experiencePoints: (api.experience_points as number | null) ?? null,
		alignment: (api.alignment as string | null) ?? null,
		category: (api.category as string | null) ?? null,
		subcategory: (api.subcategory as string | null) ?? null,
	};
	if (lairActionIds.length) monsterExtraData.lairActionIds = lairActionIds;

	const languages = api.languages as { as_string?: string } | undefined;

	return {
		monster: {
			id: monsterKey,
			sourceId: SRD_SOURCE_ID,
			name: api.name as string,
			cr,
			size: (api.size as { key: string } | null)?.key ?? "medium",
			type: (api.type as { key: string } | null)?.key ?? "beast",
			ac: (api.armor_class as number) ?? 10,
			acType: (api.armor_detail as string) || null,
			hitDice: api.hit_dice as string,
			proficiencyBonus:
				(api.proficiency_bonus as number | null) ?? crToProficiency(cr),
			// The stat block's own speeds (speed_all also lists half-speed climbing and swimming for every creature).
			speeds: JSON.stringify(explicitSpeeds(api.speed as Record<string, unknown> | undefined, speedAll)),
			abilityScores: JSON.stringify(abilityScores ?? {}),
			savingThrows:
				savingThrows && Object.keys(savingThrows).length
					? JSON.stringify(savingThrows)
					: null,
			skillProficiencies:
				skillBonuses && Object.keys(skillBonuses).length
					? JSON.stringify(skillBonuses)
					: null,
			resistances: toKeyArray(
				rni.damage_resistances as unknown[] | undefined,
			),
			immunities: toKeyArray(
				rni.damage_immunities as unknown[] | undefined,
			),
			vulnerabilities: toKeyArray(
				rni.damage_vulnerabilities as unknown[] | undefined,
			),
			conditionImmunities: toKeyArray(
				rni.condition_immunities as unknown[] | undefined,
			),
			senses: JSON.stringify(senses),
			languages: languages?.as_string ?? "",
			legendaryResistances,
			featureIds: featureIds.length ? JSON.stringify(featureIds) : null,
			actionIds: actionIds.length ? JSON.stringify(actionIds) : null,
			bonusActionIds: bonusActionIds.length
				? JSON.stringify(bonusActionIds)
				: null,
			reactionIds: reactionIds.length ? JSON.stringify(reactionIds) : null,
			legendaryActionIds: legendaryActionIds.length
				? JSON.stringify(legendaryActionIds)
				: null,
			description: (api.description as string) || null,
			extraData: JSON.stringify(monsterExtraData),
		},
		actions: actionRows,
		features: featureRows,
	};
}

// ─── Conditions ───────────────────────────────────────────────────────────────

/**
 * Maps an Open5e condition to a contentConditions row, using its SRD 2024 description.
 *
 * @param api - The API record.
 * @returns The row, or null when it has no SRD 2024 description.
 */
export function transformCondition(
	api: Record<string, unknown>,
): Row | null {
	const descriptions = api.descriptions as
		| Array<{ desc: string; document: string }>
		| undefined;
	const srdDesc = descriptions?.find((d) => d.document === SRD_DOC_KEY);
	if (!srdDesc) return null;

	return {
		id: api.key as string,
		sourceId: SRD_SOURCE_ID,
		name: api.name as string,
		featureIds: "[]",
		description: srdDesc.desc || null,
		extraData: api.icon ? JSON.stringify({ icon: api.icon }) : null,
	};
}

// ─── Skills ───────────────────────────────────────────────────────────────────

/**
 * Maps an Open5e /v2/skills/ record to a contentSkills row, using its SRD 2024 description.
 *
 * @param api - The Open5e skill record.
 * @returns The row, or null when the skill has no SRD 2024 description (homebrew-only skills).
 */
export function transformSkill(api: Record<string, unknown>): Row | null {
	const descriptions = api.descriptions as Array<{ desc: string; document: string }> | undefined;
	const srdDesc = descriptions?.find((d) => d.document === SRD_DOC_KEY);
	if (!srdDesc) return null;
	return {
		id: api.key as string,
		sourceId: SRD_SOURCE_ID,
		name: api.name as string,
		ability: String(api.ability ?? "").toUpperCase(),
		description: srdDesc.desc || null,
		extraData: null,
	};
}

// ─── Feats ────────────────────────────────────────────────────────────────────

const FEAT_TYPE_MAP: Record<string, string> = {
	General: "FEAT",
	Origin: "FEAT_ORIGIN",
	"Fighting Style": "FEAT_FIGHTING_STYLE",
	"Epic Boon": "FEAT_EPIC_BOON",
	"Class Specific": "FEAT_CLASS",
};

/**
 * Maps an Open5e feat to a contentFeatures row, with its benefits as mechanicalEffects.
 *
 * @param api - The API record.
 * @returns The row.
 */
export function transformFeat(api: Record<string, unknown>): Row {
	const benefits = api.benefits as Array<{ desc: string }> | undefined;
	const mechanicalEffects = JSON.stringify(
		(benefits ?? []).map((b) => b.desc),
	);

	return {
		id: api.key as string,
		sourceId: SRD_SOURCE_ID,
		name: api.name as string,
		featureType: FEAT_TYPE_MAP[api.type as string] ?? "FEAT",
		prerequisite:
			api.has_prerequisite && api.prerequisite
				? (api.prerequisite as string)
				: null,
		mechanicalEffects,
		description: (api.desc as string) || null,
		extraData: null,
	};
}
