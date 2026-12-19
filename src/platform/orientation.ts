/**
 * Screen orientation policy: phones stay in portrait, tablets (and desktop
 * windows) rotate freely. app.json allows every orientation, so this lock is
 * what keeps phones upright.
 */

import { Dimensions, Platform } from "react-native";
import * as ScreenOrientation from "expo-screen-orientation";
import { TABLET_MIN_SIDE } from "../components/sheet/paneLayout";

/**
 * Tells whether the device counts as a phone (shortest screen side under the
 * tablet threshold).
 *
 * @param width - Screen width in points.
 * @param height - Screen height in points.
 * @returns True for a phone-sized screen.
 */
export function isPhoneSize(width: number, height: number): boolean {
	return Math.min(width, height) < TABLET_MIN_SIDE;
}

/**
 * Locks phones to portrait. Does nothing on tablets, desktop and web, and
 * never throws (a failed lock just leaves rotation on).
 *
 * Side effect: changes the app's allowed screen orientations.
 *
 * @returns Resolves when the lock is applied or skipped.
 */
export async function lockPhoneToPortrait(): Promise<void> {
	if (Platform.OS !== "ios" && Platform.OS !== "android") return;
	const { width, height } = Dimensions.get("screen");
	if (!isPhoneSize(width, height)) return;
	try {
		await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
	} catch {
		// Leave rotation unlocked rather than block startup.
	}
}
