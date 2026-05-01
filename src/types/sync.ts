/**
 * Types for the sync layer: personal cross-device sync, local WiFi multiplayer,
 * and cloud sync. Shared by syncManager, the three sync drivers, and syncStore.
 */

// CharacterState is defined by the DB/store layer; imported here once it exists.
// Using `unknown` as a placeholder to keep this file compilable during Phase 0.
type CharacterState = unknown;

/** Whether the user is playing their own character or running the session as DM. */
export enum AppRole {
	Player = "player",
	DM = "dm",
}

/**
 * Persisted sync configuration stored in app_settings.
 * personalSync covers same-ecosystem cross-device sync (Adventurer tier).
 * multiplayerSync covers live session connectivity (Adventurer = local, Pro = cloud).
 */
export interface SyncConfig {
	personalSync: {
		enabled: boolean;
		/** null when personal sync has never been configured. */
		platform: "icloud" | "googledrive" | null;
		/** Unix ms timestamp of the last successful sync, or null if never synced. */
		lastSynced: number | null;
	};
	multiplayerSync: {
		mode: "offline" | "local" | "cloud";
		/** IP:port of the DM's local WebSocket server, used in local mode. */
		hostAddress?: string;
		/** Human-readable join code (e.g. "WOLF-42"), used in local mode. */
		sessionCode?: string;
		/** Supabase realtime channel identifier, used in cloud mode. */
		cloudProjectId?: string;
	};
}

/**
 * Represents a detected conflict between two versions of the same character
 * on different devices. Surfaced to the user for manual resolution when
 * state_version is equal on both sides; auto-resolved (higher version wins)
 * when one side is clearly newer.
 */
export interface SyncConflict {
	characterId: string;
	localVersion: CharacterState;
	remoteVersion: CharacterState;
	/** Unix ms timestamp of the locally-stored version. */
	localTimestamp: number;
	/** Unix ms timestamp of the remotely-stored version. */
	remoteTimestamp: number;
}
