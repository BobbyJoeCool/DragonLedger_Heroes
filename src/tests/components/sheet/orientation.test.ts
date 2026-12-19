/**
 * Tests for the phone portrait lock in `src/platform/orientation.ts`.
 */

import { Dimensions, Platform } from "react-native";
import * as ScreenOrientation from "expo-screen-orientation";
import { isPhoneSize, lockPhoneToPortrait } from "../../../platform/orientation";

/**
 * Makes Dimensions.get("screen") report a size.
 *
 * @param width - Screen width in points.
 * @param height - Screen height in points.
 */
function setScreen(width: number, height: number): void {
	jest.spyOn(Dimensions, "get").mockReturnValue({ width, height, scale: 2, fontScale: 1 });
}

describe("lockPhoneToPortrait", () => {
	const originalOS = Platform.OS;

	beforeEach(() => (ScreenOrientation.lockAsync as jest.Mock).mockClear());
	afterEach(() => {
		jest.restoreAllMocks();
		Object.defineProperty(Platform, "OS", { value: originalOS, configurable: true });
	});

	it("tells phones from tablets by the short side", () => {
		expect(isPhoneSize(390, 844)).toBe(true);
		expect(isPhoneSize(844, 390)).toBe(true);
		expect(isPhoneSize(820, 1180)).toBe(false);
	});

	it("locks a phone to portrait", async () => {
		setScreen(390, 844);
		await lockPhoneToPortrait();
		expect(ScreenOrientation.lockAsync).toHaveBeenCalledWith(ScreenOrientation.OrientationLock.PORTRAIT_UP);
	});

	it("leaves a tablet free to rotate", async () => {
		setScreen(1024, 1366);
		await lockPhoneToPortrait();
		expect(ScreenOrientation.lockAsync).not.toHaveBeenCalled();
	});

	it("does nothing on desktop or web", async () => {
		setScreen(390, 844);
		Object.defineProperty(Platform, "OS", { value: "windows", configurable: true });
		await lockPhoneToPortrait();
		expect(ScreenOrientation.lockAsync).not.toHaveBeenCalled();
	});

	it("does not throw when the lock fails", async () => {
		setScreen(390, 844);
		(ScreenOrientation.lockAsync as jest.Mock).mockRejectedValueOnce(new Error("unsupported"));
		await expect(lockPhoneToPortrait()).resolves.toBeUndefined();
	});
});
