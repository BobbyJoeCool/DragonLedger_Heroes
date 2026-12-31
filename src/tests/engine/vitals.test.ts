/**
 * Tests for `src/engine/vitals.ts`: damage with Temp HP and death-save
 * failures, death saves, the 0 HP rules (Unconscious, mark reset), the
 * concentration DC, casting a spell, and cast options.
 */

import {
	EMPTY_COMBAT,
	UNCONSCIOUS_ID,
	ZERO_HP_SOURCE,
	applyDeathSaveRoll,
	castOptions,
	castSpell,
	concentrationDc,
	dropConcentration,
	isDead,
	isDying,
	isStable,
	normalizeVitals,
	revive,
	startConcentration,
	takeDamage,
	toCombatState,
} from "../../engine/vitals";
import type { CharacterState, KnownSpellEntry } from "../../types/character";

const bless = { spellId: "bless", name: "Bless" };

/**
 * Makes a character state with only the fields a test sets.
 *
 * @param change - Fields to set.
 * @returns The state.
 */
function state(change: Partial<CharacterState> = {}): CharacterState {
	return {
		currentHp: 20,
		tempHp: 0,
		exhaustionLevel: 0,
		inventory: [],
		spellSlots: {},
		knownSpells: [],
		classResources: {},
		conditions: [],
		loadouts: [],
		deathSaveSuccesses: 0,
		deathSaveFailures: 0,
		inCombat: false,
		activeTransformId: null,
		transformTempHp: null,
		skillEntries: [],
		quickAccessPins: [],
		hitDiceUsed: {},
		inspiration: false,
		maxHpOverride: null,
		numberOverrides: {},
		activeSpells: [],
		money: { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 },
		combat: EMPTY_COMBAT,
		...change,
	};
}

/**
 * A state at 0 HP with Unconscious already added, as `normalizeVitals` leaves it.
 *
 * @param change - Fields to set.
 * @returns The state.
 */
function down(change: Partial<CharacterState> = {}): CharacterState {
	return normalizeVitals(state({ currentHp: 0, ...change }));
}

describe("toCombatState", () => {
	it("fills missing or bad fields with defaults", () => {
		expect(toCombatState(null)).toEqual(EMPTY_COMBAT);
		expect(toCombatState({ round: 3, concentration: bless, actionUsed: "yes" })).toEqual({ ...EMPTY_COMBAT, round: 3, concentration: bless });
	});
});

describe("status checks", () => {
	it("tells dying, stable and dead apart", () => {
		expect(isDying(state({ currentHp: 0 }))).toBe(true);
		expect(isStable(state({ currentHp: 0, deathSaveSuccesses: 3 }))).toBe(true);
		expect(isDead(state({ currentHp: 0, deathSaveFailures: 3 }))).toBe(true);
		expect(isDying(state())).toBe(false);
	});
});

describe("normalizeVitals", () => {
	it("adds Unconscious at 0 HP and removes it (with the marks) once healed", () => {
		const atZero = down();
		expect(atZero.conditions).toEqual([{ conditionContentId: UNCONSCIOUS_ID, source: ZERO_HP_SOURCE }]);
		const healed = normalizeVitals({ ...atZero, currentHp: 5, deathSaveSuccesses: 1, deathSaveFailures: 2 });
		expect(healed.conditions).toEqual([]);
		expect(healed).toMatchObject({ deathSaveSuccesses: 0, deathSaveFailures: 0 });
	});

	it("keeps an Unconscious added by hand when healed", () => {
		const byHand = [{ conditionContentId: UNCONSCIOUS_ID }];
		expect(normalizeVitals(state({ conditions: byHand })).conditions).toEqual(byHand);
	});

	it("ends concentration when incapacitated", () => {
		const s = state({ combat: { ...EMPTY_COMBAT, concentration: bless }, conditions: [{ conditionContentId: "srd-2024_stunned" }] });
		expect(normalizeVitals(s).combat.concentration).toBeNull();
	});

	it("returns the same object when nothing changes", () => {
		const s = state();
		expect(normalizeVitals(s)).toBe(s);
	});
});

describe("concentrationDc", () => {
	it("is half the damage, at least 10 and at most 30", () => {
		expect(concentrationDc(4)).toBe(10);
		expect(concentrationDc(22)).toBe(11);
		expect(concentrationDc(23)).toBe(11);
		expect(concentrationDc(100)).toBe(30);
	});
});

describe("takeDamage", () => {
	it("uses Temp HP first", () => {
		const r = takeDamage(state({ tempHp: 5 }), 8, 20);
		expect(r.state).toMatchObject({ tempHp: 0, currentHp: 17 });
		expect(r.droppedToZero).toBe(false);
	});

	it("drops to 0: Unconscious, no failures, concentration ends without a check", () => {
		const r = takeDamage(state({ currentHp: 5, combat: { ...EMPTY_COMBAT, concentration: bless } }), 8, 20);
		expect(r.droppedToZero).toBe(true);
		expect(r.state.deathSaveFailures).toBe(0);
		expect(r.state.conditions.map((c) => c.conditionContentId)).toEqual([UNCONSCIOUS_ID]);
		expect(r.state.combat.concentration).toBeNull();
		expect(r.concentrationDc).toBeNull();
	});

	it("massive damage (the rest is at least max HP) kills outright", () => {
		const r = takeDamage(state({ currentHp: 5 }), 25, 20);
		expect(r.died).toBe(true);
		expect(r.state.deathSaveFailures).toBe(3);
		expect(takeDamage(state({ currentHp: 5 }), 24, 20).died).toBe(false);
	});

	it("at 0 HP: one failure, two on a critical hit, three for massive damage", () => {
		expect(takeDamage(down(), 3, 20).failuresAdded).toBe(1);
		expect(takeDamage(down(), 3, 20, true).state.deathSaveFailures).toBe(2);
		const massive = takeDamage(down({ deathSaveFailures: 1 }), 20, 20);
		expect(massive.failuresAdded).toBe(3);
		expect(massive.died).toBe(true);
	});

	it("damage while Stable starts the saves again, old failures gone", () => {
		const r = takeDamage(down({ deathSaveSuccesses: 3, deathSaveFailures: 2 }), 2, 20);
		expect(r.state).toMatchObject({ deathSaveSuccesses: 0, deathSaveFailures: 1 });
		expect(r.died).toBe(false);
	});

	it("damage Temp HP soaks at 0 HP still adds a failure and ends Stable", () => {
		const r = takeDamage(down({ tempHp: 5, deathSaveSuccesses: 3 }), 3, 20);
		expect(r.failuresAdded).toBe(1);
		expect(r.state).toMatchObject({ tempHp: 2, deathSaveSuccesses: 0, deathSaveFailures: 1 });
	});

	it("asks for a concentration check while conscious", () => {
		const r = takeDamage(state({ currentHp: 40, combat: { ...EMPTY_COMBAT, concentration: bless } }), 24, 40);
		expect(r.concentrationDc).toBe(12);
		expect(r.state.combat.concentration).toEqual(bless);
	});

	it("does nothing for 0 damage or a dead character", () => {
		const s = state();
		expect(takeDamage(s, 0, 20).state).toBe(s);
		const dead = down({ deathSaveFailures: 3 });
		expect(takeDamage(dead, 5, 20).state).toBe(dead);
	});
});

describe("applyDeathSaveRoll", () => {
	it("10 or more succeeds; the third success is Stable", () => {
		expect(applyDeathSaveRoll(down(), 10).result).toBe("success");
		const r = applyDeathSaveRoll(down({ deathSaveSuccesses: 2, deathSaveFailures: 2 }), 14);
		expect(r.result).toBe("stable");
		expect(isStable(r.state)).toBe(true);
		expect(r.state.deathSaveFailures).toBe(0);
	});

	it("under 10 fails; a natural 1 is two failures; the third failure is death", () => {
		expect(applyDeathSaveRoll(down(), 9).state.deathSaveFailures).toBe(1);
		expect(applyDeathSaveRoll(down(), 1).state.deathSaveFailures).toBe(2);
		expect(applyDeathSaveRoll(down({ deathSaveFailures: 2 }), 5).result).toBe("dead");
	});

	it("a natural 20 brings the character back with 1 HP and clears the marks", () => {
		const r = applyDeathSaveRoll(down({ deathSaveFailures: 2, deathSaveSuccesses: 1 }), 20);
		expect(r.result).toBe("revived");
		expect(r.state).toMatchObject({ currentHp: 1, deathSaveFailures: 0, deathSaveSuccesses: 0, conditions: [] });
	});

	it("counts bonuses and penalties through the total, but a natural 1 still fails", () => {
		expect(applyDeathSaveRoll(down(), 8, 10).result).toBe("success");
		expect(applyDeathSaveRoll(down(), 11, 7).result).toBe("failure");
		expect(applyDeathSaveRoll(down(), 1, 12).state.deathSaveFailures).toBe(2);
	});

	it("does nothing when not dying", () => {
		expect(applyDeathSaveRoll(state(), 15).result).toBe("stable");
		expect(applyDeathSaveRoll(down({ deathSaveFailures: 3 }), 20).result).toBe("dead");
	});
});

describe("revive", () => {
	it("brings a dead character back with 1 HP", () => {
		const r = revive(down({ deathSaveFailures: 3 }));
		expect(r).toMatchObject({ currentHp: 1, deathSaveFailures: 0, conditions: [] });
	});
});

describe("concentration", () => {
	it("starts, replaces and drops", () => {
		const a = startConcentration(state(), bless);
		const b = startConcentration(a, { spellId: "haste", name: "Haste" });
		expect(b.combat.concentration?.name).toBe("Haste");
		expect(dropConcentration(b).combat.concentration).toBeNull();
	});
});

describe("castSpell", () => {
	it("spends a slot and starts concentration", () => {
		const r = castSpell(state({ spellSlots: { "1": { current: 2, max: 2 } } }), { slotKey: "1", concentration: bless });
		expect(r?.spellSlots["1"].current).toBe(1);
		expect(r?.combat.concentration).toEqual(bless);
	});

	it("spends a free cast", () => {
		const knownSpells = [{ contentId: "rebuke", isPrepared: false, source: "racial" as const, usesSlot: false, freeCasts: [{ used: 0, max: 1 }] }];
		const r = castSpell(state({ knownSpells }), { slotKey: null, freeCast: { entry: knownSpells[0], index: 0 } });
		expect(r?.knownSpells[0].freeCasts).toEqual([{ used: 1, max: 1 }]);
	});

	it("refuses an empty slot or a used free cast", () => {
		expect(castSpell(state({ spellSlots: { "1": { current: 0, max: 2 } } }), { slotKey: "1" })).toBeNull();
		const knownSpells = [{ contentId: "rebuke", isPrepared: false, source: "racial" as const, usesSlot: false, freeCasts: [{ used: 1, max: 1 }] }];
		expect(castSpell(state({ knownSpells }), { slotKey: null, freeCast: { entry: knownSpells[0], index: 0 } })).toBeNull();
		// The spell was removed after the option was made.
		expect(castSpell(state(), { slotKey: null, freeCast: { entry: knownSpells[0], index: 0 } })).toBeNull();
	});
});

describe("castOptions", () => {
	const slots = { "1": { current: 0, max: 4 }, "2": { current: 2, max: 3 }, pact: { current: 1, max: 2 } };

	it("cantrips need no slot", () => {
		expect(castOptions(state(), { id: "x", level: 0, ritual: false }, { pactLevel: null, species: false })).toEqual([
			{ label: "Cast (cantrip)", choice: { slotKey: null }, available: true },
		]);
	});

	it("lists slots from the spell's level up, empty ones unavailable, plus ritual", () => {
		const o = castOptions(state({ spellSlots: slots }), { id: "x", level: 1, ritual: true }, { pactLevel: null, species: false });
		expect(o.map((x) => [x.label, x.available])).toEqual([
			["1st-level slot (0 left)", false],
			["2nd-level slot (2 left)", true],
			["As a ritual (no slot)", true],
		]);
	});

	it("a pure Warlock uses the pact slot at its level", () => {
		const o = castOptions(state({ spellSlots: { pact: { current: 1, max: 2 } } }), { id: "x", level: 2, ritual: false }, { pactLevel: 3, species: false, pactFirst: true });
		expect(o).toEqual([{ label: "3rd-level pact slot (1 left)", choice: { slotKey: "pact" }, available: true }]);
	});

	it("multiclass Pact Magic: both pools, the source's own first", () => {
		const spell = { id: "x", level: 2, ritual: false };
		const warlock = castOptions(state({ spellSlots: slots }), spell, { pactLevel: 3, species: false, pactFirst: true });
		expect(warlock.map((o) => o.choice.slotKey)).toEqual(["pact", "2"]);
		const other = castOptions(state({ spellSlots: slots }), spell, { pactLevel: 3, species: false });
		expect(other.map((o) => o.choice.slotKey)).toEqual(["2", "pact"]);
		expect(castOptions(state({ spellSlots: slots }), { ...spell, level: 4 }, { pactLevel: 3, species: false })).toEqual([]);
	});

	it("an unprepared spell can't be cast, except a spellbook ritual", () => {
		const opts = { pactLevel: null, species: false, prepared: false };
		expect(castOptions(state({ spellSlots: slots }), { id: "x", level: 1, ritual: true }, opts)).toEqual([]);
		expect(castOptions(state({ spellSlots: slots }), { id: "x", level: 1, ritual: true }, { ...opts, unpreparedRitual: true })).toEqual([
			{ label: "As a ritual (no slot)", choice: { slotKey: null }, available: true },
		]);
		expect(castOptions(state({ spellSlots: slots }), { id: "x", level: 1, ritual: false }, { ...opts, unpreparedRitual: true })).toEqual([]);
	});

	it("offers a species free cast first", () => {
		const knownSpells = [{ contentId: "x", isPrepared: false, source: "racial" as const, usesSlot: false, freeCasts: [{ used: 0, max: 1 }] }];
		const o = castOptions(state({ knownSpells, spellSlots: slots }), { id: "x", level: 1, ritual: false }, { pactLevel: null, species: true });
		expect(o[0]).toEqual({ label: "Free cast (1 left)", choice: { slotKey: null, freeCast: { entry: knownSpells[0], index: 0 } }, available: true });
	});

	it("lists every free cast with what gives it, and spends only the chosen one", () => {
		const knownSpells: KnownSpellEntry[] = [
			{ contentId: "mark", isPrepared: true, source: "class", sourceClassId: "ranger", usesSlot: true, freeCasts: [{ name: "Favored Enemy", used: 0, max: 2 }, { name: "Hunter's Gift", used: 1, max: 1 }] },
			{ contentId: "mark", isPrepared: true, source: "racial", sourceName: "Fey Touched", usesSlot: true, freeCasts: [{ used: 0, max: 1 }] },
			{ contentId: "other", isPrepared: true, source: "racial", usesSlot: true, freeCasts: [{ used: 0, max: 1 }] },
		];
		const s = state({ knownSpells });
		const o = castOptions(s, { id: "mark", level: 1, ritual: false }, { pactLevel: null, species: false });
		expect(o.map((x) => [x.label, x.available])).toEqual([
			["Free cast · Favored Enemy (2 left)", true],
			["Free cast · Hunter's Gift (0 left)", false],
			["Free cast · Fey Touched (1 left)", true],
		]);
		expect(castSpell(s, o[2].choice)!.knownSpells.map((k) => k.freeCasts!.map((c) => c.used))).toEqual([[0, 1], [1], [0]]);
		expect(castSpell(s, o[1].choice)).toBeNull();
	});

	it("offers a feat's free cast from a class's unprepared copy, but no slots", () => {
		const knownSpells: KnownSpellEntry[] = [{ contentId: "x", isPrepared: true, source: "racial", sourceName: "Fey Touched", usesSlot: true, freeCasts: [{ used: 0, max: 1 }] }];
		const o = castOptions(state({ knownSpells, spellSlots: slots }), { id: "x", level: 1, ritual: true }, { pactLevel: null, species: false, prepared: false });
		expect(o.map((x) => x.label)).toEqual(["Free cast · Fey Touched (1 left)"]);
	});

	it("names free casts saved without a name after their class or species", () => {
		const knownSpells: KnownSpellEntry[] = [{ contentId: "x", isPrepared: true, source: "racial", usesSlot: true, freeCasts: [{ used: 0, max: 1 }] }];
		const o = castOptions(state({ knownSpells }), { id: "x", level: 1, ritual: false }, { pactLevel: null, species: true, sourceNameOf: () => "Elf" });
		expect(o[0].label).toBe("Free cast · Elf (1 left)");
	});
});
