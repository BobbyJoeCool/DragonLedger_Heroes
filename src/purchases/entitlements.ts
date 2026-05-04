/**
 * Pure functions that derive feature flags from PurchaseState.
 * No side effects, no imports from DB or store — safe to call anywhere.
 *
 * Always derive Entitlements at the point of use; never cache or store them.
 * The source of truth is PurchaseState in entitlementStore.
 */

import { PurchaseState, Entitlements } from "../types/purchases";

const ADVENTURER_PRODUCT_ID = "adventurer_unlock";
const PRO_PRODUCT_ID = "pro_monthly";

// ─── Core derivation ──────────────────────────────────────────────────────────

/**
 * Derives the full Entitlements object from the current PurchaseState.
 * This is the single source of truth for what a user can access.
 *
 * Tier logic:
 *   hasAdventurer — purchased Adventurer one-time OR has active Pro subscription
 *   hasPro        — active Pro subscription OR pro trial is active
 */
export function getEntitlements(purchases: PurchaseState): Entitlements {
	const hasAdventurer =
		purchases.oneTime.includes(ADVENTURER_PRODUCT_ID) ||
		purchases.subscription === PRO_PRODUCT_ID;

	const hasPro =
		purchases.subscription === PRO_PRODUCT_ID || purchases.proTrialActive;

	return {
		characterLimit: hasAdventurer ? Infinity : 3,
		dmMode: hasAdventurer,
		localHost: hasAdventurer,
		personalSync: hasAdventurer,
		cloudSync: hasPro,
		cloudHost: hasPro,
		crossPlatformSync: hasPro,
	};
}

// ─── Convenience guards ───────────────────────────────────────────────────────

/** False once the user already has 3 characters and is on the Free tier. */
export function canCreateCharacter(
	purchases: PurchaseState,
	currentCount: number,
): boolean {
	const { characterLimit } = getEntitlements(purchases);
	return currentCount < characterLimit;
}

/** True for Adventurer and above. Required to start a local WiFi session. */
export function canHostSession(purchases: PurchaseState): boolean {
	return getEntitlements(purchases).localHost;
}

/** True for Adventurer and above. Required to enter DM Mode screens. */
export function canAccessDMMode(purchases: PurchaseState): boolean {
	return getEntitlements(purchases).dmMode;
}

/** True for Adventurer and above. Required for iCloud / Google Drive sync. */
export function canUsePersonalSync(purchases: PurchaseState): boolean {
	return getEntitlements(purchases).personalSync;
}

/** True for Pro (including trial). Required for Supabase cloud sync. */
export function canUseCloudSync(purchases: PurchaseState): boolean {
	return getEntitlements(purchases).cloudSync;
}

/** True while the 30-day Pro trial granted on Adventurer purchase is active. */
export function isProTrialActive(purchases: PurchaseState): boolean {
	return purchases.proTrialActive;
}
