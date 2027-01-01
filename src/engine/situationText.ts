/**
 * The wording of situations that give Advantage ("against spells"), shared by
 * the roll rules and the effect descriptions. Pure functions.
 */

/**
 * A situation as the sheet writes it: the text was read in lower case, and the rules write a condition's name with a capital.
 *
 * @param when - The situation ("to avoid or end the poisoned condition").
 * @returns It with the condition's capital back.
 */
export function situationText(when: string): string {
	return when.replace(/\b(\w)(\w*)(?= condition\b)/g, (_, first: string, rest: string) => first.toUpperCase() + rest);
}
