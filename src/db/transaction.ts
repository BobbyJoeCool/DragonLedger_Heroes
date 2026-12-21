/**
 * One queue for every write transaction on the app's single SQLite connection.
 * expo-sqlite's withTransactionAsync isn't isolated: a second BEGIN on the same
 * connection while one is open fails, and its error handling can roll back the
 * first. Background content imports and the builder's and Level up's saves both
 * write, so each transaction waits for the one before it to finish.
 */

import { getDb } from "./schema";

/** The last transaction queued; the next one starts after it settles. */
let tail: Promise<unknown> = Promise.resolve();

/**
 * Runs a write transaction after any transaction already running or queued.
 * Don't call it from inside another transaction: the inner one would wait for
 * the outer one forever.
 *
 * Side effect: BEGIN … COMMIT (or ROLLBACK when `work` throws) on the database.
 *
 * @param work - The writes, all inside the transaction.
 * @returns Resolves when committed.
 * @throws What `work` throws, after the rollback.
 */
export function inTransaction(work: () => Promise<void>): Promise<void> {
	const run = tail.then(() => getDb().withTransactionAsync(work));
	tail = run.catch(() => undefined);
	return run;
}
