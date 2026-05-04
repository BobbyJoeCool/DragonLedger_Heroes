/**
 * Zustand store for the user's current purchase state.
 * All entitlement checks in the app should derive from this store via getEntitlements().
 *
 * Refresh triggers:
 *   - On app foreground (wire up in App.tsx with AppState listener)
 *   - After any successful purchase or restore
 */

import { create } from "zustand";
import { PurchaseState } from "../types/purchases";
import { getCustomerInfo } from "../purchases/purchaseManager";

interface EntitlementStore {
	purchaseState: PurchaseState;
	/** Fetches the latest state from RevenueCat and updates the store. */
	refreshEntitlements: () => Promise<void>;
	/** Directly sets purchase state — used after a purchase completes to skip a round-trip. */
	setPurchaseState: (state: PurchaseState) => void;
}

const FREE_STATE: PurchaseState = {
	oneTime: [],
	subscription: null,
	proTrialActive: false,
};

export const useEntitlementStore = create<EntitlementStore>((set) => ({
	purchaseState: FREE_STATE,

	refreshEntitlements: async () => {
		const purchaseState = await getCustomerInfo();
		set({ purchaseState });
	},

	setPurchaseState: (purchaseState) => set({ purchaseState }),
}));
