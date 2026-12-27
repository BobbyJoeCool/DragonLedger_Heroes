/**
 * Tests for the entitlement store: overlapping purchase checks, where the
 * newest answer has to win whatever order they arrive in. RevenueCat is mocked.
 */

import { useEntitlementStore } from "../../store/entitlementStore";
import type { PurchaseState } from "../../types/purchases";

const mockGetCustomerInfo = jest.fn();
jest.mock("../../purchases/purchaseManager", () => ({ getCustomerInfo: () => mockGetCustomerInfo() }));

const FREE: PurchaseState = { oneTime: [], subscription: null, proTrialActive: false };
const PAID: PurchaseState = { oneTime: ["adventurer_unlock"], subscription: null, proTrialActive: false };
/** @returns The store as it is now. */
const store = () => useEntitlementStore.getState();

/**
 * Starts a check that stays open until the test ends it.
 *
 * @returns The check, and functions that answer it or make it fail.
 */
function openCheck() {
	let answer: (state: PurchaseState) => void = () => {};
	let fail: (error: Error) => void = () => {};
	mockGetCustomerInfo.mockReturnValueOnce(
		new Promise<PurchaseState>((resolve, reject) => {
			answer = resolve;
			fail = reject;
		}),
	);
	return { done: store().refreshEntitlements(), answer, fail };
}

beforeEach(() => store().setPurchaseState(FREE));

it("ignores an old check that answers after a purchase", async () => {
	const check = openCheck();
	store().setPurchaseState(PAID);
	check.answer(FREE);
	await check.done;
	expect(store().purchaseState).toEqual(PAID);
});

it("ignores an old check that answers after a newer one", async () => {
	const older = openCheck();
	const newer = openCheck();
	newer.answer(PAID);
	await newer.done;
	older.answer(FREE);
	await older.done;
	expect(store().purchaseState).toEqual(PAID);
});

it("still uses an older check's answer when the newer one fails", async () => {
	const older = openCheck();
	const newer = openCheck();
	newer.fail(new Error("offline"));
	await expect(newer.done).rejects.toThrow("offline");
	older.answer(PAID);
	await older.done;
	expect(store().purchaseState).toEqual(PAID);
});
