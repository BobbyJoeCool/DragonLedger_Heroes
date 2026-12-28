/**
 * The slim bar at the top of Home while rules content is missing: it says the
 * download is under way, or that it failed, with Try again. Gone once
 * everything is on the device.
 */

import React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { retryDownloads } from "../../data/contentDownload";
import { overallStatus, useContentStore } from "../../store/contentStore";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS } from "../../theme/tokens";
import { Button } from "../ui";

/**
 * Renders the bar.
 *
 * Side effect: Try again downloads the missing content (see retryDownloads).
 *
 * @returns The bar, or null when there's nothing to say.
 */
export function DownloadBar() {
	const t = useTheme();
	const overall = useContentStore((s) => overallStatus(Object.values(s.status)));
	if (overall !== "failed" && overall !== "downloading") return null;
	const failed = overall === "failed";
	return (
		<View style={[styles.bar, { backgroundColor: t.surface, borderBottomColor: failed ? t.danger : t.border }]} testID="home-download-bar">
			{failed ? null : <ActivityIndicator size="small" color={t.accent} />}
			<Text style={[styles.text, { color: t.ink }]} accessibilityLiveRegion="polite" testID={failed ? "home-download-failed" : "home-download-running"}>
				{failed ? "Some rules content didn’t download. Check the internet connection." : "Downloading rules content…"}
			</Text>
			{failed ? <Button label="Try again" size="sm" onPress={() => void retryDownloads()} testID="home-download-retry" /> : null}
		</View>
	);
}

const styles = StyleSheet.create({
	bar: { flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: 1, paddingHorizontal: 14, paddingVertical: 8 },
	text: { flex: 1, fontFamily: FONTS.bodySemiBold, fontSize: 16 },
});
