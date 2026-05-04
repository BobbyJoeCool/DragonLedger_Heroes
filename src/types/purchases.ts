/**
 * Types for the RevenueCat purchase and entitlement system.
 * PurchaseState is the raw data from RevenueCat; Entitlements is what the rest
 * of the app actually checks — derive it via getEntitlements() in entitlements.ts.
 */

/**
 * Raw purchase data fetched from RevenueCat. Stored in entitlementStore.
 * Do not read this directly in feature code — use Entitlements instead.
 */
export interface PurchaseState {
	/** Product IDs of completed non-consumable purchases, e.g. 'adventurer_unlock'. */
	oneTime: string[];
	/** Active subscription product ID, e.g. 'pro_monthly', or null if none. */
	subscription: string | null;
	/**
	 * True during the 1-month free Pro trial granted on Adventurer purchase.
	 * Grants full Pro features; when it expires the user retains Adventurer.
	 */
	proTrialActive: boolean;
}

/**
 * Derived feature flags for the current user. Computed from PurchaseState
 * by getEntitlements() and never stored directly — always re-derive on demand.
 *
 * Tier summary:
 *   Free        — characterLimit 3, all booleans false
 *   Adventurer  — characterLimit Infinity, dmMode/localHost/personalSync true
 *   Pro (or trial) — all of Adventurer + cloudSync/cloudHost/crossPlatformSync true
 */
export interface Entitlements {
	/** 3 for Free tier, Infinity for Adventurer and above. */
	characterLimit: number;
	/** Unlocks DM Mode screens and tools. */
	dmMode: boolean;
	/** Allows hosting a local WiFi session as DM. */
	localHost: boolean;
	/** Allows same-ecosystem cross-device sync (iCloud or Google Drive). */
	personalSync: boolean;
	/** Allows Supabase cloud sync and remote session hosting. Pro only. */
	cloudSync: boolean;
	/** Allows hosting a cloud (remote) session as DM. Pro only. */
	cloudHost: boolean;
	/** Allows sync between iOS and Android devices via Supabase. Pro only. */
	crossPlatformSync: boolean;
}

/** Returned by purchaseAdventurer() and subscribeProMonthly(). */
export type PurchaseResult =
	| { success: true; purchaseState: PurchaseState }
	| { success: false; error: string; userCancelled: boolean };
