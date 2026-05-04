/**
 * RevenueCat SDK wrapper. All purchase and restore flows go through here.
 * Never import Purchases directly anywhere else in the app — always use these functions.
 *
 * Entitlement IDs (configure these in the RevenueCat dashboard to match product IDs):
 *   'adventurer' → granted by com.yourapp.adventurer_unlock
 *   'pro'        → granted by com.yourapp.pro_monthly
 */

import { Platform } from "react-native";
import Purchases, {
	LOG_LEVEL,
	CustomerInfo,
	PurchasesError,
} from "react-native-purchases";
import { getDb } from "../db/schema";
import { PurchaseState, PurchaseResult } from "../types/purchases";

// ─── Constants ────────────────────────────────────────────────────────────────

const IOS_API_KEY = "test_yhbbbVxGMtbpkoZJzZYjFHfxOMn";
const ANDROID_API_KEY = "test_yhbbbVxGMtbpkoZJzZYjFHfxOMn";

const ADVENTURER_PRODUCT_ID = "com.yourapp.adventurer_unlock";
const PRO_PRODUCT_ID = "com.yourapp.pro_monthly";

const ADVENTURER_ENTITLEMENT = "adventurer";
const PRO_ENTITLEMENT = "pro";

const PRO_TRIAL_KEY = "proTrialStart";
const PRO_TRIAL_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

// ─── Private helpers ──────────────────────────────────────────────────────────

async function isProTrialActive(): Promise<boolean> {
	const db = getDb();
	const row = await db.getFirstAsync<{ value: string }>(
		`SELECT value FROM appSettings WHERE key = ?`,
		[PRO_TRIAL_KEY],
	);
	if (!row) return false;
	return Date.now() - parseInt(row.value, 10) < PRO_TRIAL_DURATION_MS;
}

function mapCustomerInfo(
	info: CustomerInfo,
	proTrialActive: boolean,
): PurchaseState {
	const oneTime = info.nonSubscriptionTransactions
		.map((t) => t.productIdentifier)
		.filter((id) => id === ADVENTURER_PRODUCT_ID);

	const subscription = info.activeSubscriptions.includes(PRO_PRODUCT_ID)
		? "pro_monthly"
		: null;

	// Entitlement-based fallback: if RC dashboard entitlements are configured,
	// use those. Otherwise the product-ID checks above apply.
	const hasAdventurerEntitlement =
		ADVENTURER_ENTITLEMENT in info.entitlements.active;
	const hasProEntitlement = PRO_ENTITLEMENT in info.entitlements.active;

	return {
		oneTime: hasAdventurerEntitlement ? [ADVENTURER_PRODUCT_ID] : oneTime,
		subscription: hasProEntitlement ? "pro_monthly" : subscription,
		proTrialActive,
	};
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Call once on app start (e.g. in App.tsx useEffect).
 * Sets verbose logging in development; configure log level per environment as needed.
 */
export function initialize(): void {
	Purchases.setLogLevel(LOG_LEVEL.VERBOSE);
	Purchases.configure({
		apiKey: Platform.OS === "ios" ? IOS_API_KEY : ANDROID_API_KEY,
	});
}

/** Fetches the latest purchase state from RevenueCat. */
export async function getCustomerInfo(): Promise<PurchaseState> {
	const [info, trialActive] = await Promise.all([
		Purchases.getCustomerInfo(),
		isProTrialActive(),
	]);
	return mapCustomerInfo(info, trialActive);
}

/** Purchases the $3.99 Adventurer one-time unlock. Automatically starts the Pro trial. */
export async function purchaseAdventurer(): Promise<PurchaseResult> {
	try {
		const products = await Purchases.getProducts([ADVENTURER_PRODUCT_ID]);
		if (products.length === 0) {
			return {
				success: false,
				error:
					"Adventurer product not found — check product ID in App Store Connect",
				userCancelled: false,
			};
		}
		const { customerInfo } = await Purchases.purchaseStoreProduct(products[0]);
		await activateProTrial();
		const purchaseState = mapCustomerInfo(customerInfo, true);
		return { success: true, purchaseState };
	} catch (e) {
		const err = e as PurchasesError;
		return {
			success: false,
			error: err.message ?? String(e),
			userCancelled:
				err.code === Purchases.PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR,
		};
	}
}

/** Subscribes to Pro at $3.99/month via the current RevenueCat offering. */
export async function subscribeProMonthly(): Promise<PurchaseResult> {
	try {
		const offerings = await Purchases.getOfferings();
		const proPackage = offerings.current?.availablePackages.find(
			(p) => p.product.identifier === PRO_PRODUCT_ID,
		);
		if (!proPackage) {
			return {
				success: false,
				error:
					"Pro offering not found — check offerings in RevenueCat dashboard",
				userCancelled: false,
			};
		}
		const { customerInfo } = await Purchases.purchasePackage(proPackage);
		const trialActive = await isProTrialActive();
		const purchaseState = mapCustomerInfo(customerInfo, trialActive);
		return { success: true, purchaseState };
	} catch (e) {
		const err = e as PurchasesError;
		return {
			success: false,
			error: err.message ?? String(e),
			userCancelled:
				err.code === Purchases.PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR,
		};
	}
}

/** Restores prior purchases (required by App Store / Play Store guidelines). */
export async function restorePurchases(): Promise<PurchaseState> {
	const [info, trialActive] = await Promise.all([
		Purchases.restorePurchases(),
		isProTrialActive(),
	]);
	return mapCustomerInfo(info, trialActive);
}

/**
 * Stamps the Pro trial start time in appSettings.
 * Called automatically by purchaseAdventurer() — do not call directly.
 * The trial is valid for 30 days from this timestamp.
 */
export async function activateProTrial(): Promise<void> {
	const db = getDb();
	await db.runAsync(
		`INSERT OR REPLACE INTO appSettings (key, value) VALUES (?, ?)`,
		[PRO_TRIAL_KEY, Date.now().toString()],
	);
}
