/**
 * Keeps the app's purchase state up to date in the background. Nothing on
 * screen waits for it, so the app works the same with a bad connection or none.
 */

import { useEffect } from "react";
import { AppState } from "react-native";
import { initialize } from "./purchaseManager";
import { useEntitlementStore } from "../store/entitlementStore";

/**
 * Asks RevenueCat what the player has bought once the app is ready, and again
 * each time the app comes back to the front. A check that fails is logged and
 * leaves the last known purchases in place; the next return to the app tries again.
 *
 * Side effects: sets up RevenueCat, makes network calls, reads the settings
 * table (for the Pro trial), updates the entitlement store, and listens for
 * the app coming to the front until the component is removed.
 *
 * @param ready - Whether the database is open. Nothing runs before that, because the check reads it.
 */
export function usePurchaseCheck(ready: boolean): void {
	useEffect(() => {
		if (!ready) return;
		let initialized = false;

		/** Sets up RevenueCat if that hasn't worked yet, then refreshes the store. Logs failures and never throws. */
		const check = async (): Promise<void> => {
			try {
				if (!initialized) {
					initialize();
					initialized = true;
				}
				await useEntitlementStore.getState().refreshEntitlements();
			} catch (e) {
				console.warn("Checking purchases failed:", e instanceof Error ? e.message : e);
			}
		};

		void check();
		const subscription = AppState.addEventListener("change", (state) => {
			if (state === "active") void check();
		});
		return () => subscription.remove();
	}, [ready]);
}
