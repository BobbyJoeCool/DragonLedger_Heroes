/**
 * Popups: centered over the sheet, never inline (docs/UI_DESIGN.md, "Popup").
 *
 * {@link Popup} draws one popup: an accent title bar with title, small caps
 * subtitle and close button, then the body, then its buttons.
 * {@link PopupProvider} sits at the app root and draws open popups above the
 * navigation tree, inside the app's own views, so they get the page texture
 * and behave the same on every platform. Screens open them with {@link usePopup}.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { FONTS, spacing } from "../../theme/tokens";
import { Button, type ButtonVariant } from "./Button";

/** One button at the bottom of a popup. */
export interface PopupAction {
	/** Button text. */
	label: string;
	/** Called on tap. The popup stays open unless `closes` is true. */
	onPress?: () => void;
	/** "primary" (filled) or "secondary" (outlined). Defaults to "primary". */
	variant?: ButtonVariant;
	/** Closes the popup after onPress runs (default true). */
	closes?: boolean;
	/** Disables the button. */
	disabled?: boolean;
	/** Draws a glow ring (Roll crit after a natural 20). */
	highlighted?: boolean;
}

export interface PopupProps {
	/** Title in the display font. */
	title: string;
	/** Small caps line under the title ("Attack roll · Disadvantage"). */
	subtitle?: string;
	/** Popup body. */
	children?: React.ReactNode;
	/** Buttons at the bottom, left to right, filling the width. Three or more move to a second row when they don't fit. */
	actions?: PopupAction[];
	/** Called by the close button, the backdrop, Android back, and actions that close. */
	onClose: () => void;
	/** Test id for tests and E2E. */
	testID?: string;
}

/**
 * Draws a single popup (no backdrop). Use through {@link usePopup} in screens;
 * render directly only in previews and tests.
 *
 * @param props - See {@link PopupProps}.
 * @returns The popup.
 */
export function Popup({ title, subtitle, children, actions = [], onClose, testID }: PopupProps) {
	const t = useTheme();
	return (
		<View
			testID={testID}
			accessibilityViewIsModal
			style={[styles.popup, { borderColor: t.accent, backgroundColor: t.background, shadowColor: "#000" }]}
		>
			<View style={[styles.titleBar, { backgroundColor: t.accent }]}>
				<View style={styles.titleText}>
					<Text accessibilityRole="header" style={[styles.title, { color: t.surface, fontFamily: t.fontDisplay }]}>
						{title}
					</Text>
					{subtitle ? <Text style={[styles.subtitle, { color: t.surface }]}>{subtitle.toUpperCase()}</Text> : null}
				</View>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Close"
					hitSlop={8}
					onPress={onClose}
					testID={testID ? `${testID}-close` : "popup-close"}
					style={[styles.close, { borderColor: t.surface }]}
				>
					<Text style={[styles.closeText, { color: t.surface }]}>×</Text>
				</Pressable>
			</View>
			<ScrollView style={styles.bodyScroll} contentContainerStyle={styles.body} bounces={false}>
				{children}
				{actions.length > 0 ? (
					<View style={styles.actions} testID="popup-actions">
						{actions.map((a, i) => (
							<Button
								key={`${a.label}-${i}`}
								label={a.label}
								variant={a.variant ?? "primary"}
								disabled={a.disabled}
								highlighted={a.highlighted}
								// Not `grow` with ownWidth: its flex: 1 makes every width equal whatever the basis says.
								grow={actions.length <= 2}
								style={actions.length > 2 ? styles.ownWidth : undefined}
								testID={testID ? `${testID}-action-${i}` : undefined}
								onPress={() => {
									a.onPress?.();
									if (a.closes ?? true) onClose();
								}}
							/>
						))}
					</View>
				) : null}
			</ScrollView>
		</View>
	);
}

/** What {@link usePopup} accepts: a popup's props without onClose, plus an optional close callback. */
export type PopupOptions = Omit<PopupProps, "onClose"> & {
	/** Called after the popup closes, however it was closed. */
	onDismiss?: () => void;
};

/** Controls returned by {@link usePopup}. */
export interface PopupController {
	/**
	 * Opens a popup on top of any already open.
	 *
	 * @returns A function that closes this popup.
	 */
	open: (options: PopupOptions) => () => void;
	/** Closes the top popup, if any. */
	closeTop: () => void;
	/** Closes every open popup. */
	closeAll: () => void;
	/** Number of open popups. */
	count: number;
}

const PopupContext = createContext<PopupController | null>(null);

interface OpenPopup {
	id: number;
	options: PopupOptions;
}

/**
 * Hosts popups for the app. Place once at the root, around the navigation
 * tree. Draws open popups as a stack (newest on top), each over a dimmed
 * backdrop that closes it when tapped. Android back closes the top popup.
 * While any popup is open, the screen and every popup but the top one are
 * hidden from screen readers on both iOS and Android.
 *
 * @param props.children - The app tree.
 * @returns The children with the popup layer above them.
 */
export function PopupProvider({ children }: { children: React.ReactNode }) {
	const [stack, setStack] = useState<OpenPopup[]>([]);
	const nextId = useRef(1);
	// Mirrors `stack` so close callbacks can find a popup's onDismiss without
	// running side effects inside a state updater (updaters may run twice).
	const stackRef = useRef<OpenPopup[]>([]);

	/**
	 * Replaces the stack and its mirror together.
	 *
	 * @param next - The new stack.
	 */
	const commit = useCallback((next: OpenPopup[]) => {
		stackRef.current = next;
		setStack(next);
	}, []);

	const close = useCallback(
		(id: number) => {
			const found = stackRef.current.find((p) => p.id === id);
			if (!found) return;
			commit(stackRef.current.filter((p) => p.id !== id));
			found.options.onDismiss?.();
		},
		[commit],
	);

	const open = useCallback(
		(options: PopupOptions) => {
			const id = nextId.current++;
			commit([...stackRef.current, { id, options }]);
			return () => close(id);
		},
		[close, commit],
	);

	const closeTop = useCallback(() => {
		const top = stackRef.current[stackRef.current.length - 1];
		if (top) close(top.id);
	}, [close]);

	const closeAll = useCallback(() => {
		const all = stackRef.current;
		commit([]);
		all.forEach((p) => p.options.onDismiss?.());
	}, [commit]);

	useEffect(() => {
		if (stack.length === 0) return;
		const sub = BackHandler.addEventListener("hardwareBackPress", () => {
			closeTop();
			return true;
		});
		return () => sub.remove();
	}, [stack.length, closeTop]);

	const controller = useMemo<PopupController>(
		() => ({ open, closeTop, closeAll, count: stack.length }),
		[open, closeTop, closeAll, stack.length],
	);

	const anyOpen = stack.length > 0;
	const topId = stack[stack.length - 1]?.id;

	return (
		<PopupContext.Provider value={controller}>
			{/* While a popup is open, the screen behind it is hidden from screen readers
			    (accessibilityViewIsModal on the popup only works on iOS; this covers Android). */}
			<View
				style={styles.fill}
				testID="popup-underlay"
				importantForAccessibility={anyOpen ? "no-hide-descendants" : "auto"}
				accessibilityElementsHidden={anyOpen}
			>
				{children}
			</View>
			{stack.map(({ id, options }) => {
				const { onDismiss: _ignored, ...props } = options;
				// Only the top popup is reachable by screen readers; lower ones are hidden like the screen.
				const covered = id !== topId;
				return (
					<View
						key={id}
						style={StyleSheet.absoluteFill}
						pointerEvents="box-none"
						testID={`popup-layer-${covered ? "covered" : "top"}`}
						importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
						accessibilityElementsHidden={covered}
					>
						<Pressable
							accessibilityLabel="Close popup"
							testID="popup-backdrop"
							style={[StyleSheet.absoluteFill, styles.backdrop]}
							onPress={() => close(id)}
						/>
						<View style={styles.center} pointerEvents="box-none">
							<Popup {...props} onClose={() => close(id)} />
						</View>
					</View>
				);
			})}
		</PopupContext.Provider>
	);
}

/**
 * Opens and closes popups from any screen under {@link PopupProvider}.
 *
 * @returns The popup controller.
 * @throws Error when used outside a PopupProvider.
 */
export function usePopup(): PopupController {
	const ctx = useContext(PopupContext);
	if (!ctx) throw new Error("usePopup must be used inside a PopupProvider");
	return ctx;
}

const styles = StyleSheet.create({
	fill: { flex: 1 },
	backdrop: { backgroundColor: "rgba(0,0,0,0.45)" },
	center: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", padding: spacing.lg },
	popup: {
		width: "100%",
		maxWidth: 520,
		maxHeight: "90%",
		borderWidth: 3,
		shadowOpacity: 0.35,
		shadowRadius: 16,
		shadowOffset: { width: 0, height: 6 },
		elevation: 12,
	},
	titleBar: {
		flexDirection: "row",
		alignItems: "center",
		paddingHorizontal: spacing.lg,
		paddingVertical: spacing.md,
		gap: spacing.md,
	},
	titleText: { flex: 1 },
	title: { fontSize: 24 },
	subtitle: { fontFamily: FONTS.bodyMedium, fontSize: 13, letterSpacing: 1.5, marginTop: 2 },
	close: { width: 40, height: 40, borderRadius: 20, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
	closeText: { fontFamily: FONTS.body, fontSize: 24, lineHeight: 26 },
	bodyScroll: { flexGrow: 0 },
	body: { padding: spacing.lg, gap: spacing.md },
	actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md, marginTop: spacing.xs },
	// Three or more buttons: equal shares can be narrower than a word (a small phone, large text), which
	// would break it over two lines. Starting from each label's own width instead, they still fill the row,
	// and one that doesn't fit moves to the next row.
	ownWidth: { flexGrow: 1, flexShrink: 1, flexBasis: "auto", paddingHorizontal: spacing.sm },
});
