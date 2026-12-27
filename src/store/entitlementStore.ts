/**
 * Zustand store for the user's current purchase state.
 * All entitlement checks in the app should derive from this store via getEntitlements().
 *
 * Refresh triggers:
 *   - On app start and each return to the app (usePurchaseCheck)
 *   - After any successful purchase or restore
 */

import { create } from "zustand";
import { PurchaseState } from "../types/purchases";
import { getCustomerInfo } from "../purchases/purchaseManager";

interface EntitlementStore {
	purchaseState: PurchaseState;
	/**
	 * Fetches the latest state from RevenueCat and updates the store. An answer that arrives after a
	 * newer one is ignored. Throws when the check fails, and leaves the last known state in place.
	 */
	refreshEntitlements: () => Promise<void>;
	/** Directly sets purchase state — used after a purchase completes to skip a round-trip. */
	setPurchaseState: (state: PurchaseState) => void;
}

const FREE_STATE: PurchaseState = {
	oneTime: [],
	subscription: null,
	proTrialActive: false,
};

// Checks can overlap: a slow one may still be waiting when the player returns to the app or buys
// something. Each check and purchase gets the next number, and `applied` is the number of the one the
// store shows, so an old answer can't replace a newer one (and turn a new purchase back into Free).
let started = 0;
let applied = 0;

/** The store of what the user has bought. Starts as Free until the first check answers. */
export const useEntitlementStore = create<EntitlementStore>((set) => ({
	purchaseState: FREE_STATE,

	refreshEntitlements: async () => {
		const number = ++started;
		const purchaseState = await getCustomerInfo();
		if (number < applied) return;
		applied = number;
		set({ purchaseState });
	},

	setPurchaseState: (purchaseState) => {
		applied = ++started;
		set({ purchaseState });
	},
}));
