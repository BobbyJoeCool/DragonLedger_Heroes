/**
 * Tests for how the app starts (App.tsx): it opens once its own data is ready,
 * checks purchases in the background, and shows the error page only when the
 * database fails. The database, seeding, fonts, screens and RevenueCat are
 * mocked; the entitlement store is real.
 */

import React from "react";
import { AppState, Text } from "react-native";
import { act, render, screen, waitFor } from "@testing-library/react-native";
import App from "../../../App";
import { seedTypesIfEmpty } from "../../data/importManager";
import { seedCharactersIfEmpty } from "../../data/seedCharacters";
import { useEntitlementStore } from "../../store/entitlementStore";
import type { PurchaseState } from "../../types/purchases";

const mockInitializeDatabase = jest.fn();
jest.mock("../../db/schema", () => ({ initializeDatabase: () => mockInitializeDatabase(), getDb: jest.fn() }));
jest.mock("../../store/settingsStore", () => {
	const state = { settings: null, hydrate: jest.fn(async () => {}) };
	return { useSettingsStore: (select: (s: typeof state) => unknown) => select(state) };
});
const mockLoadCharacterList = jest.fn(async (_options?: { startOver?: boolean }) => {});
jest.mock("../../store/characterStore", () => ({ useCharacterStore: { getState: () => ({ loadCharacterList: mockLoadCharacterList }) } }));
jest.mock("../../data/importManager", () => ({ seedTypesIfEmpty: jest.fn(async () => false) }));
jest.mock("../../data/seedCharacters", () => ({ seedCharactersIfEmpty: jest.fn(async () => false) }));
jest.mock("../../theme/fonts", () => ({ ...jest.requireActual("../../theme/fonts"), useAppFonts: () => ({ loaded: true, error: null }) }));
jest.mock("../../components/shared/PageTexture", () => ({ PageTexture: () => null }));
jest.mock("../../navigation/RootStackNavigator", () => ({ RootStackNavigator: () => mockHome() }));

const mockInitializePurchases = jest.fn();
const mockGetCustomerInfo = jest.fn();
jest.mock("../../purchases/purchaseManager", () => ({
	initialize: () => mockInitializePurchases(),
	getCustomerInfo: () => mockGetCustomerInfo(),
}));

/** Stands in for the app's screens. @returns A text to look for. */
function mockHome() {
	return <Text>Home</Text>;
}

const FREE: PurchaseState = { oneTime: [], subscription: null, proTrialActive: false };
const PAID: PurchaseState = { oneTime: ["adventurer_unlock"], subscription: null, proTrialActive: false };

let returnToApp: () => Promise<void>;
const removeListener = jest.fn();
let warn: jest.SpyInstance;

beforeEach(() => {
	jest.clearAllMocks();
	mockInitializeDatabase.mockReset().mockResolvedValue(undefined);
	mockInitializePurchases.mockReset();
	mockGetCustomerInfo.mockReset().mockResolvedValue(FREE);
	useEntitlementStore.getState().setPurchaseState(FREE);
	warn = jest.spyOn(console, "warn").mockImplementation(() => {});
	// Keeps the app's own listeners, so a test can act as the player leaving and coming back.
	const listeners: ((state: string) => void)[] = [];
	jest.spyOn(AppState, "addEventListener").mockImplementation(((_type: string, listener: (state: string) => void) => {
		listeners.push(listener);
		return { remove: removeListener };
	}) as never);
	returnToApp = () =>
		act(async () => {
			for (const state of ["background", "active"]) listeners.forEach((listener) => listener(state));
		});
});

afterEach(() => jest.restoreAllMocks());

/** @returns What the app thinks the player has bought. */
const purchases = () => useEntitlementStore.getState().purchaseState;

it("opens when the purchase check fails, and checks again when the player comes back", async () => {
	mockGetCustomerInfo.mockRejectedValueOnce(new Error("fetch failed: The request timed out."));
	render(<App />);
	await screen.findByText("Home");
	await waitFor(() => expect(warn).toHaveBeenCalledWith("Checking purchases failed:", "fetch failed: The request timed out."));
	expect(screen.queryByText(/Startup error/)).toBeNull();

	mockGetCustomerInfo.mockResolvedValueOnce(PAID);
	await returnToApp();
	expect(purchases()).toEqual(PAID);
	// Once at startup and once on return: going to the background doesn't check.
	expect(mockGetCustomerInfo).toHaveBeenCalledTimes(2);
	expect(mockInitializePurchases).toHaveBeenCalledTimes(1);
});

it("doesn't wait for a slow purchase check", async () => {
	let answer: (state: PurchaseState) => void = () => {};
	mockGetCustomerInfo.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
	render(<App />);
	await screen.findByText("Home");
	expect(purchases()).toEqual(FREE);
	await act(async () => answer(PAID));
	expect(purchases()).toEqual(PAID);
});

it("keeps a purchase when a later check fails", async () => {
	mockGetCustomerInfo.mockResolvedValueOnce(PAID);
	render(<App />);
	await waitFor(() => expect(purchases()).toEqual(PAID));
	mockGetCustomerInfo.mockRejectedValueOnce(new Error("offline"));
	await returnToApp();
	expect(purchases()).toEqual(PAID);
	expect(screen.getByText("Home")).toBeTruthy();
});

it("opens when RevenueCat can't be set up, and tries that again too", async () => {
	mockInitializePurchases.mockImplementationOnce(() => {
		throw new Error("no store");
	});
	render(<App />);
	await screen.findByText("Home");
	expect(mockGetCustomerInfo).not.toHaveBeenCalled();
	await returnToApp();
	expect(mockInitializePurchases).toHaveBeenCalledTimes(2);
	expect(mockGetCustomerInfo).toHaveBeenCalledTimes(1);
});

it("shows the error page when the database fails, without checking purchases", async () => {
	mockInitializeDatabase.mockRejectedValue(new Error("disk full"));
	render(<App />);
	await screen.findByText("Startup error: disk full");
	expect(screen.queryByText("Home")).toBeNull();
	expect(mockInitializePurchases).not.toHaveBeenCalled();
});

it("stops listening when the app is removed", async () => {
	const { unmount } = render(<App />);
	await screen.findByText("Home");
	removeListener.mockClear();
	unmount();
	expect(removeListener).toHaveBeenCalled();
});

it.each([true, false])("starts Home's list over only when the samples were added (%s)", async (added) => {
	jest.mocked(seedTypesIfEmpty).mockResolvedValueOnce(true);
	jest.mocked(seedCharactersIfEmpty).mockResolvedValueOnce(added);
	render(<App />);
	await waitFor(() => expect(mockLoadCharacterList).toHaveBeenCalledWith({ startOver: added }));
});
