import { create } from "zustand";
import { newId } from "../utils/uuid";
import type { AppSettings, CritRule, SkillOrder } from "../types/character";
import type { ThemeTokens } from "../theme/tokens";
import {
	getAppSettings,
	updateAppSettings,
	getCustomThemes,
	saveCustomTheme,
	deleteCustomTheme,
	type CustomThemeRow,
} from "../db/contentDb";

interface SettingsStore {
	settings: AppSettings | null;
	customThemes: CustomThemeRow[];
	isLoaded: boolean;
	hydrate: () => Promise<void>;
	setTheme: (theme: string) => Promise<void>;
	setDiceAnimations: (enabled: boolean) => Promise<void>;
	/** Turns long-press haptics on or off and saves it. */
	setHapticsOnLongPress: (enabled: boolean) => Promise<void>;
	/** Turns per-character pane layout memory on or off and saves it. */
	setRememberPaneLayout: (enabled: boolean) => Promise<void>;
	/** Sets how critical-hit damage is rolled and saves it. */
	setCritRule: (rule: CritRule) => Promise<void>;
	/** Turns automatic advantage on fast rolls on or off and saves it. */
	setFastRollAutoAdvantage: (enabled: boolean) => Promise<void>;
	/**
	 * Sets the Skills list order at once, then saves it. If the save fails the
	 * old order comes back and the error is rethrown.
	 */
	setSkillOrder: (order: SkillOrder) => Promise<void>;
	/**
	 * Turns the over-capacity rule on or off at once, then saves it. If the save
	 * fails the old value comes back and the error is rethrown.
	 */
	setOverCapacityRule: (enabled: boolean) => Promise<void>;
	update: (fields: Partial<Omit<AppSettings, "id">>) => Promise<void>;
	/**
	 * Changes settings in the store at once, then saves them (Settings page).
	 * If the save fails the old values come back and the error is rethrown.
	 *
	 * Side effect: writes the appSettings row.
	 *
	 * @throws When the write fails.
	 */
	setSettings: (fields: Partial<Omit<AppSettings, "id">>) => Promise<void>;
	addCustomTheme: (
		name: string,
		basedOn: string,
		tokens: ThemeTokens,
	) => Promise<string>;
	updateCustomTheme: (id: string, tokens: ThemeTokens) => Promise<void>;
	removeCustomTheme: (id: string) => Promise<void>;
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
	settings: null,
	customThemes: [],
	isLoaded: false,

	hydrate: async () => {
		const [settings, customThemes] = await Promise.all([
			getAppSettings(),
			getCustomThemes(),
		]);
		set({ settings, customThemes, isLoaded: true });
	},

	setTheme: async (theme) => {
		await updateAppSettings({ theme: theme as AppSettings["theme"] });
		const prev = get().settings;
		if (prev) set({ settings: { ...prev, theme: theme as AppSettings["theme"] } });
	},

	setDiceAnimations: async (enabled) => {
		await updateAppSettings({ diceRollAnimationsEnabled: enabled });
		const prev = get().settings;
		if (prev)
			set({ settings: { ...prev, diceRollAnimationsEnabled: enabled } });
	},

	setHapticsOnLongPress: async (enabled) => {
		await updateAppSettings({ hapticsOnLongPress: enabled });
		const prev = get().settings;
		if (prev) set({ settings: { ...prev, hapticsOnLongPress: enabled } });
	},

	setRememberPaneLayout: async (enabled) => {
		await updateAppSettings({ rememberPaneLayout: enabled });
		const prev = get().settings;
		if (prev) set({ settings: { ...prev, rememberPaneLayout: enabled } });
	},

	setCritRule: async (critRule) => {
		await updateAppSettings({ critRule });
		const prev = get().settings;
		if (prev) set({ settings: { ...prev, critRule } });
	},

	setFastRollAutoAdvantage: async (enabled) => {
		await updateAppSettings({ fastRollAutoAdvantage: enabled });
		const prev = get().settings;
		if (prev) set({ settings: { ...prev, fastRollAutoAdvantage: enabled } });
	},

	setSkillOrder: async (skillOrder) => {
		const before = get().settings?.skillOrder;
		/**
		 * Sets the order in the store (not the database).
		 *
		 * @param order - The order, or undefined to leave it.
		 */
		const apply = (order: SkillOrder | undefined) => {
			const prev = get().settings;
			if (prev && order) set({ settings: { ...prev, skillOrder: order } });
		};
		// Show the new order straight away; the write can wait behind a content import.
		apply(skillOrder);
		try {
			await updateAppSettings({ skillOrder });
		} catch (e) {
			apply(before);
			throw e;
		}
	},

	setOverCapacityRule: async (enabled) => {
		const before = get().settings?.overCapacityRule;
		/**
		 * Sets the rule in the store (not the database).
		 *
		 * @param value - The value, or undefined to leave it.
		 */
		const apply = (value: boolean | undefined) => {
			const prev = get().settings;
			if (prev && value !== undefined) set({ settings: { ...prev, overCapacityRule: value } });
		};
		apply(enabled);
		try {
			await updateAppSettings({ overCapacityRule: enabled });
		} catch (e) {
			apply(before);
			throw e;
		}
	},

	update: async (fields) => {
		await updateAppSettings(fields);
		const settings = await getAppSettings();
		set({ settings });
	},

	setSettings: async (fields) => {
		const prev = get().settings;
		if (!prev) {
			await updateAppSettings(fields);
			return;
		}
		const before = Object.fromEntries(
			(Object.keys(fields) as (keyof typeof fields)[]).map((k) => [k, prev[k]]),
		) as Partial<AppSettings>;
		set({ settings: { ...prev, ...fields } });
		try {
			await updateAppSettings(fields);
		} catch (e) {
			const now = get().settings;
			if (now) set({ settings: { ...now, ...before } });
			throw e;
		}
	},

	addCustomTheme: async (name, basedOn, tokens) => {
		const id = newId();
		const row: CustomThemeRow = {
			id,
			name,
			basedOn,
			tokens: JSON.stringify(tokens),
			createdAt: Date.now(),
		};
		await saveCustomTheme(row);
		set({ customThemes: [...get().customThemes, row] });
		return id;
	},

	updateCustomTheme: async (id, tokens) => {
		const existing = get().customThemes.find((t) => t.id === id);
		if (!existing) return;
		const updated = { ...existing, tokens: JSON.stringify(tokens) };
		await saveCustomTheme(updated);
		set({
			customThemes: get().customThemes.map((t) =>
				t.id === id ? updated : t,
			),
		});
	},

	removeCustomTheme: async (id) => {
		await deleteCustomTheme(id);
		set({ customThemes: get().customThemes.filter((t) => t.id !== id) });
		const s = get().settings;
		if (s && s.theme === id) {
			await get().setTheme("parchment");
		}
	},
}));
