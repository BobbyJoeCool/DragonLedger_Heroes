/**
 * A per-character queue for read-change-save work that runs outside the open
 * sheet (Compendium additions), so additions to one character don't overwrite
 * each other and a sheet that opens meanwhile loads after they're saved.
 */

/** The last work queued for each character, by id. */
const queues = new Map<string, Promise<unknown>>();

/**
 * Runs a read-change-save for a character after any work already queued for them.
 *
 * @param characterId - The character.
 * @param work - The work.
 * @returns What `work` returns.
 * @throws What `work` throws (later work still runs).
 */
export function oneAtATime<T>(characterId: string, work: () => Promise<T>): Promise<T> {
	const before = queues.get(characterId) ?? Promise.resolve();
	const run = before.catch(() => undefined).then(work);
	const settled = run.catch(() => undefined);
	queues.set(characterId, settled);
	void settled.then(() => {
		if (queues.get(characterId) === settled) queues.delete(characterId);
	});
	return run;
}

/**
 * Waits for the work queued for a character to finish (successfully or not).
 *
 * @param characterId - The character.
 * @returns Resolves at once when nothing is queued.
 */
export function queueSettled(characterId: string): Promise<void> {
	return (queues.get(characterId) ?? Promise.resolve()).then(() => undefined);
}
