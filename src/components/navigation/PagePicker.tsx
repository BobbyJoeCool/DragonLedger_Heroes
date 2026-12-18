import React, { useRef, useState, useCallback } from "react";
import {
	View,
	Text,
	Pressable,
	ScrollView,
	Modal,
	StyleSheet,
	Dimensions,
} from "react-native";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { useTheme } from "../../theme/ThemeContext";
import { typography, spacing, radii } from "../../theme/tokens";
import { Icon } from "../icons/Icon";

const TAB_ICONS: Record<string, string> = {
	Summary: "character-list",
	Combat: "action",
	Inventory: "inventory",
	Spellbook: "spells",
	Attributes: "dice-roller",
	More: "settings",
};

const VISIBLE_COUNT = 3;
const TAB_WIDTH = 72;

export function PagePicker({ state, descriptors, navigation }: BottomTabBarProps) {
	const t = useTheme();
	const scrollRef = useRef<ScrollView>(null);
	const [dropdownVisible, setDropdownVisible] = useState(false);
	const routes = state.routes;
	const activeIndex = state.index;

	const scrollToIndex = useCallback(
		(idx: number) => {
			const offset = Math.max(
				0,
				idx * TAB_WIDTH - ((VISIBLE_COUNT - 1) / 2) * TAB_WIDTH,
			);
			scrollRef.current?.scrollTo({ x: offset, animated: true });
		},
		[],
	);

	const handlePress = useCallback(
		(routeName: string, routeKey: string) => {
			const event = navigation.emit({
				type: "tabPress",
				target: routeKey,
				canPreventDefault: true,
			});
			if (!event.defaultPrevented) {
				navigation.navigate(routeName);
			}
		},
		[navigation],
	);

	const handleDropdownSelect = useCallback(
		(routeName: string, idx: number) => {
			setDropdownVisible(false);
			navigation.navigate(routeName);
			scrollToIndex(idx);
		},
		[navigation, scrollToIndex],
	);

	return (
		<View style={[styles.container, { backgroundColor: t.tabBarBg, borderTopColor: t.border }]}>
			<ScrollView
				ref={scrollRef}
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={styles.scrollContent}
				snapToInterval={TAB_WIDTH}
				decelerationRate="fast"
			>
				{routes.map((route, idx) => {
					const isFocused = activeIndex === idx;
					const label =
						descriptors[route.key].options.tabBarLabel ??
						descriptors[route.key].options.title ??
						route.name;
					const color = isFocused ? t.tabBarActive : t.tabBarInactive;
					const iconName = TAB_ICONS[route.name] ?? "_none";

					return (
						<Pressable
							key={route.key}
							style={styles.tab}
							onPress={() => {
								handlePress(route.name, route.key);
								scrollToIndex(idx);
							}}
							onLongPress={() => setDropdownVisible(true)}
							accessibilityRole="tab"
							accessibilityState={{ selected: isFocused }}
						>
							<Icon category="menu" name={iconName} size={22} color={color} />
							<Text
								style={[
									styles.label,
									{ color },
									isFocused && styles.labelActive,
								]}
								numberOfLines={1}
							>
								{typeof label === "string" ? label : route.name}
							</Text>
						</Pressable>
					);
				})}
			</ScrollView>

			<Modal
				visible={dropdownVisible}
				transparent
				animationType="fade"
				onRequestClose={() => setDropdownVisible(false)}
			>
				<Pressable
					style={styles.backdrop}
					onPress={() => setDropdownVisible(false)}
				>
					<View
						style={[
							styles.dropdown,
							{ backgroundColor: t.bgElevated, borderColor: t.border },
						]}
					>
						{routes.map((route, idx) => {
							const isFocused = activeIndex === idx;
							const label =
								descriptors[route.key].options.tabBarLabel ??
								descriptors[route.key].options.title ??
								route.name;
							const iconName = TAB_ICONS[route.name] ?? "_none";

							return (
								<Pressable
									key={route.key}
									style={[
										styles.dropdownItem,
										isFocused && {
											backgroundColor: t.accent + "20",
										},
									]}
									onPress={() => handleDropdownSelect(route.name, idx)}
								>
									<Icon
										category="menu"
										name={iconName}
										size={20}
										color={isFocused ? t.tabBarActive : t.text}
									/>
									<Text
										style={[
											typography.body,
											{
												color: isFocused ? t.tabBarActive : t.text,
												marginLeft: spacing.md,
											},
										]}
									>
										{typeof label === "string" ? label : route.name}
									</Text>
								</Pressable>
							);
						})}
					</View>
				</Pressable>
			</Modal>
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		borderTopWidth: StyleSheet.hairlineWidth,
	},
	scrollContent: {
		paddingHorizontal: spacing.sm,
	},
	tab: {
		width: TAB_WIDTH,
		alignItems: "center",
		justifyContent: "center",
		paddingVertical: spacing.sm,
	},
	label: {
		fontSize: 10,
		marginTop: 2,
	},
	labelActive: {
		fontWeight: "600",
	},
	backdrop: {
		flex: 1,
		backgroundColor: "rgba(0,0,0,0.4)",
		justifyContent: "flex-end",
		paddingBottom: 90,
		paddingHorizontal: spacing.lg,
	},
	dropdown: {
		borderRadius: radii.lg,
		borderWidth: StyleSheet.hairlineWidth,
		overflow: "hidden",
	},
	dropdownItem: {
		flexDirection: "row",
		alignItems: "center",
		paddingVertical: spacing.md,
		paddingHorizontal: spacing.lg,
	},
});
