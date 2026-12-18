import type { RollComponent, RollModifier } from "../types/character";

export function rollDie(sides: number): number {
	return Math.floor(Math.random() * sides) + 1;
}

export function rollDice(count: number, sides: number): number[] {
	return Array.from({ length: count }, () => rollDie(sides));
}

export interface DiceRollResult {
	rolls: number[];
	total: number;
}

export function rollPool(count: number, sides: number): DiceRollResult {
	const rolls = rollDice(count, sides);
	return { rolls, total: rolls.reduce((a, b) => a + b, 0) };
}

export type AdvantageState = "advantage" | "disadvantage" | null;

export interface D20RollResult {
	rawRolls: [number, number];
	chosen: number;
	advantageState: AdvantageState;
}

export function rollD20(advantageState: AdvantageState = null): D20RollResult {
	const rawRolls: [number, number] = [rollDie(20), rollDie(20)];
	let chosen: number;
	if (advantageState === "advantage") {
		chosen = Math.max(rawRolls[0], rawRolls[1]);
	} else if (advantageState === "disadvantage") {
		chosen = Math.min(rawRolls[0], rawRolls[1]);
	} else {
		chosen = rawRolls[0];
	}
	return { rawRolls, chosen, advantageState };
}

export function parseDiceFormula(
	formula: string,
): { count: number; sides: number } | null {
	const match = formula.match(/^(\d+)d(\d+)$/i);
	if (!match) return null;
	return { count: parseInt(match[1], 10), sides: parseInt(match[2], 10) };
}

export interface ComponentRollResult {
	components: RollComponent[];
	modifiers: RollModifier[];
	grandTotal: number;
}

export function rollComponents(
	formulas: { label: string; formula: string }[],
	modifiers: RollModifier[] = [],
): ComponentRollResult {
	const components: RollComponent[] = formulas.map(({ label, formula }) => {
		const parsed = parseDiceFormula(formula);
		if (parsed) {
			const rolls = rollDice(parsed.count, parsed.sides);
			return {
				label,
				formula,
				rolls,
				subtotal: rolls.reduce((a, b) => a + b, 0),
			};
		}
		const flat = parseInt(formula, 10);
		return { label, formula, rolls: [], subtotal: isNaN(flat) ? 0 : flat };
	});

	const diceTotal = components.reduce((sum, c) => sum + c.subtotal, 0);
	const modTotal = modifiers.reduce((sum, m) => sum + m.amount, 0);

	return {
		components,
		modifiers,
		grandTotal: diceTotal + modTotal,
	};
}
