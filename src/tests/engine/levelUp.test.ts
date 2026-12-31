/**
 * Unit tests for Level up's undo rules (engine/levelUp): which level-up can
 * still be undone, and current HP after undoing.
 */

import { LEVEL_UP_ROLL_TYPE, hpAfterLevelUp, hpAfterUndo, levelUpHpGain, levelUpRecordOf, undoableLevelUp, type LevelUpRecord, levelUpGainsSince, savedHpAfterUndo, slotsAfterUndo, clampHitDiceUsed } from "../../engine/levelUp";

/**
 * A level-up Roll history entry.
 *
 * @param characterLevel - The level it reached.
 * @returns The entry.
 */
function levelUp(characterLevel: number) {
	const record: LevelUpRecord = { classId: "pal", fromLevel: characterLevel - 1, order: 0, subclassBefore: null, characterLevel, hpRollId: "h", hpGain: 8, featureIds: [], addedSpells: [] };
	return { rollType: LEVEL_UP_ROLL_TYPE, context: { levelUp: record } as unknown };
}

const LONG_REST = { rollType: "rest", context: { restType: "long" } as unknown };
const SHORT_REST = { rollType: "rest", context: { restType: "short" } as unknown };
const ATTACK = { rollType: "attack", context: null as unknown };

describe("undoableLevelUp", () => {
	it("finds the latest level-up past other rolls and short rests", () => {
		const entry = levelUp(7);
		expect(undoableLevelUp([ATTACK, SHORT_REST, entry, levelUp(6)], 7)).toBe(entry);
	});

	it("stops at a long rest", () => {
		expect(undoableLevelUp([LONG_REST, levelUp(7)], 7)).toBeNull();
	});

	it("refuses when the character's level no longer matches", () => {
		expect(undoableLevelUp([levelUp(7)], 6)).toBeNull();
	});

	it("keeps a level-up locked once a later one was undone", () => {
		const entry = levelUp(6);
		const locked = { ...entry, context: { levelUp: { ...(entry.context as { levelUp: LevelUpRecord }).levelUp, superseded: true } } as unknown };
		expect(undoableLevelUp([locked], 6)).toBeNull();
	});

	it("returns null with no level-up", () => {
		expect(undoableLevelUp([ATTACK], 3)).toBeNull();
		expect(undoableLevelUp([], 3)).toBeNull();
	});
});

describe("levelUpRecordOf", () => {
	it("reads the record only from a level-up entry with one", () => {
		expect(levelUpRecordOf(levelUp(4))?.characterLevel).toBe(4);
		expect(levelUpRecordOf({ rollType: LEVEL_UP_ROLL_TYPE, context: {} })).toBeNull();
		expect(levelUpRecordOf({ rollType: "rest", context: { levelUp: {} } })).toBeNull();
	});
});

describe("levelUpHpGain and hpAfterLevelUp", () => {
	it("is the new level's HP, plus one per earlier level when Constitution goes up", () => {
		expect(levelUpHpGain([10, 6], 6, 2, 2)).toBe(8);
		expect(levelUpHpGain([10, 6], 6, 2, 3)).toBe(11);
		expect(levelUpHpGain([], 1, -2, -2)).toBe(1);
	});

	it("leaves a character at 0 HP at 0", () => {
		expect(hpAfterLevelUp(20, 8)).toBe(28);
		expect(hpAfterLevelUp(0, 8)).toBe(0);
	});
});

describe("hpAfterUndo", () => {
	it("takes the gain back but leaves at least 1, and keeps 0 at 0", () => {
		expect(hpAfterUndo(60, 8, 60)).toBe(52);
		expect(hpAfterUndo(5, 8, 60)).toBe(1);
		expect(hpAfterUndo(0, 8, 60)).toBe(0);
	});

	it("stops at the old maximum after a level-up at 0 HP that was healed since", () => {
		expect(hpAfterUndo(60, 0, 52)).toBe(52);
	});
});

describe("savedHpAfterUndo", () => {
	/**
	 * HP values after undoing a level-up that took the maximum from 20 to 28.
	 *
	 * @param hp - The values, HP now last.
	 * @param currentGain - Current HP the level-up gained.
	 * @param maxWithout - The maximum without it.
	 * @returns The corrected values.
	 */
	const undone = (hp: number[], currentGain = 8, maxWithout = 20) => savedHpAfterUndo(hp.map((v) => ({ hp: v, maxWithout })), currentGain, 8);

	it("takes the gain off each HP", () => {
		expect(undone([28, 13])).toEqual([20, 5]);
		expect(undone([20], 0)).toEqual([20]);
	});

	it("leaves HP healed after a drop to 0 alone, up to the maximum without the level-up", () => {
		expect(undone([18, 0, 12])).toEqual([10, 0, 12]);
		expect(undone([18, 0, 20, 12])).toEqual([10, 0, 20, 12]);
	});

	it("takes off healing past that maximum, also after damage, until the next drop to 0", () => {
		expect(undone([28, 0, 28, 18])).toEqual([20, 0, 20, 10]);
		expect(undone([0, 23, 10, 22])).toEqual([0, 20, 7, 19]);
		expect(undone([0, 28, 0, 12])).toEqual([0, 20, 0, 12]);
		// The level-up gave no current HP (a maximum was set by hand), but healing used its maximum later.
		expect(undone([20, 28, 18], 0)).toEqual([20, 20, 10]);
	});

	it("counts healing from 1 HP once the corrected HP can't go lower", () => {
		expect(undone([0, 28, 2, 8])).toEqual([0, 20, 1, 7]);
		expect(undone([28, 5, 15])).toEqual([20, 1, 11]);
	});

	it("leaves healing alone when the maximum is unknown, and never owes more than the level-up gave", () => {
		expect(undone([0, 28, 18], 8, Infinity)).toEqual([0, 28, 18]);
		expect(undone([0, 40, 35])).toEqual([0, 32, 27]);
	});
});

describe("levelUpGainsSince", () => {
	/**
	 * A level-up entry.
	 *
	 * @param id - Its id.
	 * @param hpGain - Maximum HP it gave.
	 * @returns The entry.
	 */
	const up = (id: string, hpGain: number) => ({ id, rollType: LEVEL_UP_ROLL_TYPE, context: { levelUp: { classId: "wiz", hpRollId: "h", hpGain } } }) as never;

	it("lists the level-ups made after an entry, oldest first", () => {
		const entries = [up("u2", 7), up("u1", 5), { id: "cast", rollType: "cast", context: null }, up("u0", 9)] as never;
		expect(levelUpGainsSince(entries, "cast")).toEqual([5, 7]);
		expect(levelUpGainsSince(entries, "gone")).toEqual([]);
		// So does HP that stayed after a pick was taken back.
		const back = { id: "b", rollType: "choice", context: { hpKept: 4 } };
		const none = { id: "n", rollType: "choice", context: { hpKept: 0 } };
		expect(levelUpGainsSince([none, back, ...(entries as unknown as object[])] as never, "cast")).toEqual([5, 7, 4]);
	});
});

describe("slotsAfterUndo", () => {
	it("goes back to the old slots, keeping the ones used since used", () => {
		const now = { "1": { current: 2, max: 4 }, "2": { current: 1, max: 2 } };
		expect(slotsAfterUndo(now, { "1": { current: 3, max: 3 } })).toEqual({ "1": { current: 1, max: 3 } });
		expect(slotsAfterUndo(now, {})).toEqual({});
		// Slots used past the old maximum are remembered.
		expect(slotsAfterUndo({ "1": { current: 0, max: 4 } }, { "1": { current: 3, max: 3 } })).toEqual({ "1": { current: 0, max: 3, over: 1 } });
	});
});

describe("clampHitDiceUsed", () => {
	it("keeps no more of a die than the classes give", () => {
		expect(clampHitDiceUsed({ d10: 2, d6: 1 }, [{ hitDie: 10, level: 5 }])).toEqual({ d10: 2 });
		expect(clampHitDiceUsed({ d10: 6 }, [{ hitDie: 10, level: 3 }, { hitDie: 10, level: 2 }])).toEqual({ d10: 5 });
	});
});

it("adds what features give to a level's hit points", () => {
	expect(levelUpHpGain([10, 6], 6, 2, 2, 1)).toBe(9);
});
