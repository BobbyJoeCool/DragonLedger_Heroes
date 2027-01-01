/**
 * Tests for the Notes pane's Features & Traits list (engine/features).
 */

import {
	buildFeatureGroups,
	choiceNotes,
	featureResourceKey,
	featuresUpTo,
	firstSentence,
	setFeatureOverride,
	speciesTraitIds,
	subclassBadge,
	trackedUseEffects,
	type FeatureSources,
} from "../../engine/features";
import type { CharacterFeature } from "../../types/character";

const FEATURES = {
	loh: { name: "Lay On Hands", description: "Your blessed touch can heal wounds. You have a pool of healing power." },
	smite: { name: "Paladin's Smite", description: "You always have Divine Smite prepared." },
	aura: { name: "Aura of Protection", description: "You and allies within 10 feet add your Charisma modifier to saves." },
	asi: { name: "Ability Score Improvement", description: "Increase one score by 2." },
	sacred: { name: "Sacred Weapon", description: "Imbue a weapon with positive energy." },
	nimbus: { name: "Holy Nimbus", description: "Emanate an aura of sunlight." },
	dark: { name: "Darkvision", description: "You can see in dim light within 120 feet." },
	size: { name: "Size", description: "Medium." },
	speed: { name: "Speed", description: "30 feet." },
	feat: { name: "Alert", description: "Add your proficiency bonus to initiative." },
	scores: { name: "Ability Scores", description: "Increase one by 2 and another by 1." },
};

/**
 * A custom feature row.
 *
 * @param id - Row id.
 * @param name - Name.
 * @param source - The source the player typed, or undefined.
 * @returns The row.
 */
function custom(id: string, name: string, source?: string): CharacterFeature {
	return {
		id,
		characterId: "c1",
		grantSource: "manual",
		sourceContentId: null,
		grantedById: null,
		grantedAtLevel: null,
		isAutomatic: false,
		chosenOptions: source ? { customSource: source } : {},
		mechanicalEffectsOverride: null,
		snapshot: null,
		name,
		description: "A boon from the forge god.",
	};
}

/**
 * Sources for a level 6 Oath of Devotion paladin, dwarf, with a background feat.
 *
 * @param extra - Fields to change.
 * @returns The sources.
 */
function sources(extra: Partial<FeatureSources> = {}): FeatureSources {
	return {
		classes: [
			{
				classId: "paladin",
				name: "Paladin",
				level: 6,
				order: 0,
				progression: JSON.stringify([
					{ level: 1, featureId: "loh" },
					{ level: 2, featureId: "smite" },
					{ level: 4, featureId: "asi" },
					{ level: 6, featureId: "aura" },
					{ level: 8, featureId: "asi" },
					{ level: 10, featureId: "missing" },
				]),
				subclassName: "Oath of Devotion",
				subclassProgression: JSON.stringify([
					{ level: 3, featureId: "sacred" },
					{ level: 20, featureId: "nimbus" },
				]),
			},
		],
		species: { name: "Mountain Dwarf", featureIds: ["dark"] },
		background: { name: "Soldier", featureIds: ["scores", "feat"] },
		features: FEATURES,
		custom: [],
		...extra,
	};
}

describe("featuresUpTo", () => {
	it("keeps features up to the level, each at its first level", () => {
		const map = featuresUpTo(sources().classes[0].progression, 8);
		expect(map.get("asi")).toBe(4);
		expect(map.has("missing")).toBe(false);
		expect([...map.keys()]).toEqual(["loh", "smite", "asi", "aura"]);
	});

	it("gives nothing for missing or broken progression", () => {
		expect(featuresUpTo(null, 5).size).toBe(0);
		expect(featuresUpTo("not json", 5).size).toBe(0);
		expect(featuresUpTo('{"a":1}', 5).size).toBe(0);
		expect(featuresUpTo('[{"level":"1","featureId":"x"}]', 5).size).toBe(0);
	});
});

describe("buildFeatureGroups", () => {
	it("groups class (with subclass merged and badged), species and background, newest level first", () => {
		const { groups, hiddenCount } = buildFeatureGroups(sources(), undefined);
		expect(hiddenCount).toBe(0);
		expect(groups.map((g) => [g.title, g.kind])).toEqual([
			["Paladin · Oath of Devotion", "CLASS 6"],
			["Mountain Dwarf", "SPECIES"],
			["Soldier · Alert", "BACKGROUND & FEATS"],
		]);
		const paladin = groups[0].rows;
		expect(paladin.map((r) => [r.name, r.level, r.badge])).toEqual([
			["Aura of Protection", 6, null],
			["Ability Score Improvement", 4, null],
			["Sacred Weapon", 3, "Oath"],
			["Paladin's Smite", 2, null],
			["Lay On Hands", 1, null],
		]);
		expect(paladin[4].summary).toBe("Your blessed touch can heal wounds.");
	});

	it("applies own text, pins, hides and tracked uses", () => {
		const { groups, hiddenCount } = buildFeatureGroups(sources(), {
			loh: { pinned: true, uses: { name: "Lay On Hands", max: 3, resetOn: "longRest" } },
			aura: { text: "My own words. More." },
			dark: { hidden: true },
		});
		expect(hiddenCount).toBe(1);
		expect(groups[0]).toMatchObject({ id: "pinned", kind: "PINNED" });
		expect(groups[0].rows[0]).toMatchObject({ key: "loh", pinned: true, uses: { max: 3 } });
		expect(groups.find((g) => g.id === "species")).toBeUndefined();
		const aura = groups[1].rows.find((r) => r.key === "aura")!;
		expect(aura).toMatchObject({ text: "My own words. More.", summary: "My own words.", edited: true });
		expect(groups[1].rows.some((r) => r.key === "loh")).toBe(false);
	});

	it("shows hidden rows, marked, when asked", () => {
		const { groups, hiddenCount } = buildFeatureGroups(sources(), { dark: { hidden: true } }, true);
		expect(hiddenCount).toBe(1);
		expect(groups.find((g) => g.id === "species")!.rows[0]).toMatchObject({ key: "dark", hidden: true });
	});

	it("lists custom features in their own group with their source", () => {
		const { groups } = buildFeatureGroups(sources({ custom: [custom("f1", "Blessing of the Forge", "Boon (DM)"), custom("f2", "Lucky")] }), undefined);
		const group = groups[groups.length - 1];
		expect(group).toMatchObject({ id: "custom", title: "Custom", kind: "CUSTOM" });
		expect(group.rows.map((r) => [r.key, r.customId, r.summary])).toEqual([
			["custom:f1", "f1", "Boon (DM) · A boon from the forge god."],
			["custom:f2", "f2", "A boon from the forge god."],
		]);
	});

	it("adds saved feature rows (feats) to background & feats, skipping ones content already lists", () => {
		const feat = { ...custom("r1", "Great Weapon Master"), grantSource: "feat" as const, grantedAtLevel: 4, sourceContentId: "gwm", chosenOptions: null };
		const dupe = { ...custom("r2", "Lay On Hands"), grantSource: "class" as const, grantedById: "loh" };
		const alertRow = { ...custom("r3", "Alert"), grantSource: "background" as const, sourceContentId: "feat" };
		const mine = custom("r4", "Lucky");
		const { groups } = buildFeatureGroups(sources({ saved: [feat, dupe, alertRow, mine] }), undefined);
		const bg = groups.find((g) => g.id === "background")!;
		expect(bg.rows.map((r) => [r.key, r.name, r.level])).toEqual([
			["scores", "Ability Scores", null],
			["feat", "Alert", null],
			["saved:r1", "Great Weapon Master", 4],
		]);
		expect(groups.flatMap((g) => g.rows).filter((r) => r.name === "Lay On Hands")).toHaveLength(1);
		// Only a feat the player added can be removed.
		expect(bg.rows.map((r) => r.removableId ?? null)).toEqual([null, null, "r1"]);
		const noBackground = buildFeatureGroups(sources({ background: null, saved: [feat] }), undefined).groups.find((g) => g.id === "background")!;
		expect(noBackground.title).toBe("Feats");
	});

	it("handles a class without a subclass, and no species or background", () => {
		const s = sources({ species: null, background: null });
		s.classes[0] = { ...s.classes[0], level: 1, subclassName: null, subclassProgression: null };
		const { groups } = buildFeatureGroups(s, undefined);
		expect(groups).toHaveLength(1);
		expect(groups[0].title).toBe("Paladin");
		expect(groups[0].rows.map((r) => r.key)).toEqual(["loh"]);
	});

	it("names the background alone when it has no feat", () => {
		const { groups } = buildFeatureGroups(sources({ background: { name: "Sage", featureIds: ["scores"] } }), undefined);
		expect(groups.find((g) => g.id === "background")!.title).toBe("Sage");
	});
});

describe("choices made in the builder or Level up", () => {
	/**
	 * A saved choice row.
	 *
	 * @param id - Row id.
	 * @param via - The content feature it belongs to.
	 * @param summary - What was picked.
	 * @param level - The level it was picked at.
	 * @param extra - Other fields.
	 * @returns The row.
	 */
	const pick = (id: string, via: string, summary: string, level: number, extra: Partial<CharacterFeature> = {}): CharacterFeature => ({
		...custom(id, "Ability Score Improvement"),
		grantSource: "class",
		grantedById: via,
		sourceContentId: via,
		grantedAtLevel: level,
		isAutomatic: true,
		chosenOptions: { via, slotKey: `x:${level}`, summary },
		...extra,
	});

	it("lists each pick under its feature, in level order", () => {
		const notes = choiceNotes([pick("b", "asi", "Grappler", 8), pick("a", "asi", "+2 Strength", 4), pick("c", "scores", "+2 Strength, +1 Constitution", 1, { grantSource: "background" })]);
		expect(notes.get("asi")).toEqual(["Level 4: +2 Strength", "Level 8: Grappler"]);
		expect(notes.get("scores")).toEqual(["+2 Strength, +1 Constitution"]);
		expect(choiceNotes([custom("x", "Forge blessing")]).size).toBe(0);
	});

	it("shows the picks on the feature's row and hides the rows that only hold them", () => {
		const { groups } = buildFeatureGroups(sources({ saved: [pick("a", "asi", "+2 Strength", 4)] }), {});
		const asi = groups.flatMap((g) => g.rows).find((r) => r.key === "asi")!;
		expect(asi.summary).toBe("Chosen: Level 4: +2 Strength · Increase one score by 2.");
		expect(asi.text).toBe("Increase one score by 2.\n\nChosen: Level 4: +2 Strength");
		expect(groups.flatMap((g) => g.rows).some((r) => r.key === "saved:a")).toBe(false);
	});

	it("puts skills picked for a class with that class, and leaves the rest where it was", () => {
		const skills = pick("s", "", "Athletics, Religion", 1, { name: "Paladin skills", grantedById: null, sourceContentId: null, chosenOptions: { slotKey: "paladin:skills:1", summary: "Athletics, Religion" } });
		const other = { ...skills, id: "o", name: "Wizard skills", chosenOptions: { slotKey: "wizard:skills:1" } };
		const { groups } = buildFeatureGroups(sources({ saved: [skills, other] }), {});
		const paladin = groups.find((g) => g.rows.some((r) => r.key === "loh"))!;
		expect(paladin.rows.map((r) => r.key)).toContain("saved:s");
		expect(paladin.rows.map((r) => r.key)).not.toContain("saved:o");
		expect(groups.flatMap((g) => g.rows).filter((r) => r.key === "saved:s")).toHaveLength(1);
		// A feat picked for a class's level is a feat first, so it stays with the feats.
		const archery = pick("f", "", "Archery", 1, { name: "Archery", grantSource: "feat", grantedById: null, sourceContentId: "archery", chosenOptions: { slotKey: "paladin:fightingStyle:2", summary: "Archery" } });
		const withFeat = buildFeatureGroups(sources({ saved: [archery] }), {}).groups;
		expect(withFeat.find((g) => g.rows.some((r) => r.key === "saved:f"))!.id).toBe("background");
	});

	it("keeps the player's own wording when they edited the feature", () => {
		const { groups } = buildFeatureGroups(sources({ saved: [pick("a", "asi", "+2 Strength", 4)] }), { asi: { text: "My words." } });
		expect(groups.flatMap((g) => g.rows).find((r) => r.key === "asi")!.text).toBe("My words.");
	});
});

describe("helpers", () => {
	it("speciesTraitIds leaves out size, speed and creature type", () => {
		expect(speciesTraitIds(JSON.stringify(["size", "dark", "speed"]), FEATURES)).toEqual(["dark"]);
		expect(speciesTraitIds("oops", FEATURES)).toEqual([]);
		expect(speciesTraitIds(null, FEATURES)).toEqual([]);
	});

	it("firstSentence keeps one sentence and cuts long ones", () => {
		expect(firstSentence("One. Two.")).toBe("One.");
		expect(firstSentence("**Bold** text without a stop")).toBe("Bold text without a stop");
		expect(firstSentence("x".repeat(100), 10)).toBe(`${"x".repeat(9)}…`);
		expect(firstSentence(null)).toBe("");
	});

	it("subclassBadge takes the first word", () => {
		expect(subclassBadge("Oath of Devotion")).toBe("Oath");
		expect(subclassBadge("Champion")).toBe("Champion");
	});

	it("trackedUseEffects turns tracked uses into resources", () => {
		expect(trackedUseEffects(undefined)).toEqual([]);
		expect(
			trackedUseEffects({
				loh: { uses: { name: "Lay On Hands", max: 3, resetOn: "shortRest" } },
				aura: { pinned: true },
			}),
		).toEqual([
			{ type: "ResourceGrant", id: "feature:loh", resourceKey: "feature:loh", displayName: "Lay On Hands", maxFormula: "3", resetOn: "shortRest" },
		]);
		expect(featureResourceKey("x")).toBe("feature:x");
	});

	it("setFeatureOverride merges, clears fields and drops empty overrides", () => {
		const one = setFeatureOverride(undefined, "a", { pinned: true });
		expect(one).toEqual({ a: { pinned: true } });
		const two = setFeatureOverride(one, "a", { text: "Mine" });
		expect(two).toEqual({ a: { pinned: true, text: "Mine" } });
		expect(setFeatureOverride(two, "a", { pinned: false, text: undefined })).toEqual({});
	});
});
