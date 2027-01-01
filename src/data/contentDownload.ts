/**
 * Downloads the rules content a device doesn't have yet, one content type at a
 * time, and keeps each type's status in the content store so screens can tell
 * a slow download from a failed one. Also adds the sample characters to a new
 * install, once the content they use is there.
 */

import { useCharacterStore } from "../store/characterStore";
import { useContentStore, type ContentStatus } from "../store/contentStore";
import { CHARACTER_CONTENT_TYPES, REMAINING_CONTENT_TYPES, SHEET_CONTENT_TYPES, fetchAndCache, isTypeCached, type ContentType } from "./importManager";
import { seedCharactersIfEmpty } from "./seedCharacters";

/** What must have been tried before the samples are added, so their sheets are complete. */
const BEFORE_SAMPLES: readonly ContentType[] = [...CHARACTER_CONTENT_TYPES, ...SHEET_CONTENT_TYPES];

/** Every content type, in the order it's downloaded. */
const ORDER: readonly ContentType[] = [...BEFORE_SAMPLES, ...REMAINING_CONTENT_TYPES];

/** The download under way, or null. There is never more than one, or two could write the same rows. */
let running: Promise<void> | null = null;

/** Whether the samples were dealt with since the app opened. A later retry mustn't bring them back after the player deleted them. */
let samplesDone = false;

/**
 * Text of anything thrown, for the log.
 *
 * @param e - What was thrown.
 * @returns Its message.
 */
function reason(e: unknown): unknown {
	return e instanceof Error ? e.message : e;
}

/**
 * Finds out which content types are on this device already. All of them are
 * checked before the first download, so nothing says "downloading" on a device
 * that has everything.
 *
 * Side effects: reads the content tables; updates the content store.
 *
 * @returns Resolves when every type that wasn't "ready" is "ready" or "waiting".
 */
async function checkDevice(): Promise<void> {
	const { status, setStatus } = useContentStore.getState();
	const found: Partial<ContentStatus> = {};
	for (const type of ORDER.filter((t) => status[t] !== "ready")) {
		// A check that fails counts as missing: the download checks again and reports the problem.
		found[type] = (await isTypeCached(type).catch(() => false)) ? "ready" : "waiting";
	}
	setStatus(found);
}

/**
 * Adds the sample characters to a new install and refreshes Home's list.
 * Failures are logged, never thrown.
 *
 * Side effects: writes the sample characters; reloads the character list.
 *
 * @returns Resolves when tried.
 */
async function addSamples(): Promise<void> {
	samplesDone = true;
	try {
		// The samples aren't the player's new characters, so Home shouldn't light one up. It's told before they're
		// saved: Home can reload its list at any time.
		await seedCharactersIfEmpty((sampleIds) => useCharacterStore.setState({ sampleIds }));
		await useCharacterStore.getState().loadCharacterList();
	} catch (e) {
		console.warn("Seeding sample characters failed:", reason(e));
	}
}

/**
 * Downloads one content type and records how it went. A failure is logged,
 * never thrown, so one bad type doesn't stop the rest.
 *
 * Side effects: network calls to Open5e; writes the content tables; updates the content store.
 *
 * @param type - The content type.
 * @returns Resolves when it succeeded or failed.
 */
async function downloadType(type: ContentType): Promise<void> {
	const { setStatus, bump } = useContentStore.getState();
	setStatus({ [type]: "downloading" });
	try {
		await fetchAndCache(type);
		setStatus({ [type]: "ready" });
	} catch (e) {
		setStatus({ [type]: "failed" });
		console.warn(`Content import failed for ${type}:`, reason(e));
	} finally {
		// Even a failed import may have saved some rows (mundane items before magic items).
		bump();
	}
}

/**
 * Works through everything that's waiting. The next type is looked up after
 * each one, so types a retry puts back in line are picked up too.
 *
 * Side effects: those of {@link checkDevice}, {@link downloadType} and {@link addSamples}.
 *
 * @returns Resolves when nothing is waiting any more.
 */
async function work(): Promise<void> {
	try {
		await checkDevice();
		for (;;) {
			const { status } = useContentStore.getState();
			const next = ORDER.find((t) => status[t] === "waiting");
			const samplesReady = CHARACTER_CONTENT_TYPES.every((t) => status[t] === "ready") && !BEFORE_SAMPLES.some((t) => status[t] === "waiting");
			if (samplesReady && !samplesDone) await addSamples();
			else if (next) await downloadType(next);
			else return;
		}
	} finally {
		// In the same step as the last look at the statuses, so a retry can't fall between the two.
		running = null;
	}
}

/**
 * Downloads all content this device doesn't have, in the background: first what
 * the sample characters refer to (races, backgrounds, classes), then what their
 * sheets read (items, conditions, skills, spells), then the samples themselves,
 * then the rest. Called when the app opens. Joins the download already under
 * way, if there is one.
 *
 * Side effects: network calls to Open5e; writes the content and character tables; updates the content and character stores.
 *
 * @returns Resolves when everything was tried. Never rejects: failures are logged and kept in the content store.
 */
export function downloadContent(): Promise<void> {
	running ??= work();
	return running;
}

/**
 * Tries the failed downloads again. While other types are still downloading,
 * the failed ones go back in line.
 *
 * Side effects: those of {@link downloadContent}.
 *
 * @returns Resolves when everything was tried. Never rejects.
 */
export function retryDownloads(): Promise<void> {
	const { status, setStatus } = useContentStore.getState();
	const failed = ORDER.filter((t) => status[t] === "failed");
	setStatus(Object.fromEntries(failed.map((t) => [t, "waiting"])));
	return downloadContent();
}
