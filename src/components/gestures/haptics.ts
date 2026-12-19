/**
 * Haptic feedback for gestures. Fires only when the "Haptics on long press"
 * setting is on, and never throws: platforms without haptics (Windows, macOS,
 * some Android devices) simply get nothing.
 */

import * as Haptics from "expo-haptics";
import { useSettingsStore } from "../../store/settingsStore";

/**
 * Tells whether long-press haptics are on. Defaults to on before settings load,
 * matching the setting's default.
 *
 * @returns The current setting.
 */
export function longPressHapticsEnabled(): boolean {
	return useSettingsStore.getState().settings?.hapticsOnLongPress ?? true;
}

/**
 * Gives a short tap of feedback when a long press is recognized (or a drag is
 * picked up by long press), if the setting is on.
 *
 * Side effect: triggers the device's haptic engine.
 *
 * @returns Nothing; failures are ignored.
 */
export function longPressHaptic(): void {
	if (!longPressHapticsEnabled()) return;
	Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}
