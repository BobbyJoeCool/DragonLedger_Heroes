/**
 * One queue for every write on the app's single SQLite connection.
 * expo-sqlite's withTransactionAsync isn't isolated: a second BEGIN on the same
 * connection while one is open fails, and a plain write made while a
 * transaction is open becomes part of it, so a rollback would silently undo a
 * write that already reported success. So transactions and single writes all
 * wait for the one before them. Writes that belong to a transaction use the
 * writer handed to it, which skips the queue.
 */

import { getDb } from "./schema";

/** Values SQLite can bind. */
type BindValue = string | number | null;

/** Something that runs a write: a transaction's own writer, or the queue ({@link queuedWriter}). */
export interface Writer {
	/**
	 * Runs one INSERT, UPDATE or DELETE.
	 *
	 * @param sql - The statement.
	 * @param params - Its bound values.
	 * @returns Resolves when written.
	 */
	runAsync(sql: string, params: BindValue[]): Promise<unknown>;
}

/** The last write queued; the next one starts after it settles. */
let tail: Promise<unknown> = Promise.resolve();

/**
 * Runs work after everything already queued, whether or not that succeeded.
 *
 * @param work - The work.
 * @returns What `work` returns.
 * @throws What `work` throws (later work still runs).
 */
function enqueue<T>(work: () => Promise<T>): Promise<T> {
	const run = tail.then(work);
	tail = run.catch(() => undefined);
	return run;
}

/** Runs each write on its own, after any transaction or write already queued. */
export const queuedWriter: Writer = {
	runAsync: (sql, params) => enqueue(() => getDb().runAsync(sql, params)),
};

/** A transaction's own writer: straight to the connection, inside the open transaction. */
const transactionWriter: Writer = {
	runAsync: (sql, params) => getDb().runAsync(sql, params),
};

/**
 * Runs a write transaction after any write already running or queued.
 *
 * Every write inside must go through the writer `work` is given (the
 * characterDb functions take it as their last argument). A write without it
 * joins the queue behind this transaction, so awaiting it here would wait
 * forever; so would calling inTransaction again from inside.
 *
 * Side effect: BEGIN … COMMIT (or ROLLBACK when `work` throws) on the database.
 *
 * @param work - The writes, all inside the transaction.
 * @returns Resolves when committed.
 * @throws What `work` throws, after the rollback.
 */
export function inTransaction(work: (tx: Writer) => Promise<void>): Promise<void> {
	return enqueue(() => getDb().withTransactionAsync(() => work(transactionWriter)));
}
