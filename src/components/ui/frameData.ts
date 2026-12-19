/**
 * Path data for the colorable stat and ability frames, taken from the
 * Dragon Ledger UI sketches canvas (12 SVGs, each 160 × 144, stroked in
 * `currentColor`). Drawn by {@link ColorFrame} in the theme accent.
 *
 * Every frame has the same four layers: the outer frame, the emblem at the
 * top, the faint inner rails, and the small diamond at the bottom point.
 */

/** One stroked path of a frame. */
export interface FramePath {
	/** SVG path data. */
	d: string;
	/** Stroke width in viewBox units. */
	strokeWidth: number;
	/** Path opacity, 0..1. */
	opacity?: number;
}

/** Frames for the six core stats on the Character pane. */
export type StatFrameKind =
	| "armorClass"
	| "initiative"
	| "speed"
	| "passivePerception"
	| "passiveInsight"
	| "inspiration";

/** Frames for the six abilities on the Stats pane. */
export type AbilityFrameKind = "str" | "dex" | "con" | "int" | "wis" | "cha";

/** Any frame {@link ColorFrame} can draw. */
export type FrameKind = StatFrameKind | AbilityFrameKind;

/** Width and height of every frame's viewBox. */
export const FRAME_VIEWBOX = { width: 160, height: 144 } as const;

const RAILS: FramePath = {
	d: "M23 48v-9l15-15h15 M137 48v-9l-15-15h-15 M23 98v6l18 18h17 M137 98v6l-18 18h-17",
	strokeWidth: 1.5,
	opacity: 0.65,
};
const DIAMOND: FramePath = { d: "M73 130l7-5 7 5-7 5z", strokeWidth: 1.6 };
const ABILITY_OUTER: FramePath = {
	d: "M58 16H35L14 38v68l24 24h29l13 8 13-8h29l24-24V38l-21-22h-23",
	strokeWidth: 3,
};

/**
 * Builds a frame from its outer shape and emblem, adding the shared rails and
 * diamond.
 *
 * @param outer - The outer frame path.
 * @param emblem - The emblem path drawn in the gap at the top.
 * @param rails - The inner rails; Armor Class uses its own curved rails.
 * @returns The frame's paths in drawing order.
 */
function frame(outer: FramePath, emblem: string, rails: FramePath = RAILS): FramePath[] {
	return [outer, { d: emblem, strokeWidth: 2.6 }, rails, DIAMOND];
}

/** Paths for every frame, keyed by kind. */
export const FRAME_PATHS: Record<FrameKind, FramePath[]> = {
	armorClass: frame(
		{ d: "M59 16H34L14 35v44Q14 117 80 138Q146 117 146 79V35L126 16H101", strokeWidth: 3 },
		"M80 6 96 12v12q0 10-16 18Q64 34 64 24V12z M80 14v17 M73 22h14",
		{ d: "M23 47v31q0 12 8 23M137 47v31q0 12-8 23", strokeWidth: 1.5, opacity: 0.65 },
	),
	initiative: frame(
		{ d: "M59 16H34L14 36v70l24 24h29l13 8 13-8h29l24-24V36l-20-20h-25", strokeWidth: 3 },
		"M83 3 64 25h15l-3 18 20-25H81z",
	),
	speed: frame(
		{ d: "M57 16H42L10 42v64l24 24h34l12 8 12-8h34l24-24V42l-32-26h-15", strokeWidth: 3 },
		"M76 7h13v16l12 8v7H75l-8-7V17 M66 12h-8m8 7H54m13 7H59m17 2h13",
	),
	passivePerception: frame(
		{ d: "M57 16H39Q14 16 14 42v62q0 26 25 26h28l13 8 13-8h28q25 0 25-26V42q0-26-25-26h-18", strokeWidth: 3 },
		"M59 23q21-24 42 0-21 24-42 0Z M80 15a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z M80 2v5m-20 1 4 5m36-5-4 5",
	),
	passiveInsight: frame(
		{ d: "M59 16H34L14 37v66l25 27h28l13 8 13-8h28l25-27V37l-20-21h-25", strokeWidth: 3 },
		"M71 40v-9q-9-5-9-14C62 0 92 0 94 18l5 8-6 2v9H82 M80 11l2 6 6 2-6 2-2 6-2-6-6-2 6-2z",
	),
	inspiration: frame(
		{ d: "M59 16H33L14 35v72l23 23h30l13 8 13-8h30l23-23V35l-19-19h-26", strokeWidth: 3 },
		"M80 3 85 17 99 22 85 27 80 41 75 27 61 22 75 17Z M64 6l4 4m28-4-4 4M64 38l4-4m28 4-4-4",
	),
	str: frame(
		ABILITY_OUTER,
		"M63 32V17q0-4 7-3v-5q0-5 8-2 3-7 8 0 4-5 8 0v14l5 4v8l-9 8H72z M70 14v11m8-16v16m8-16v16m8-4-12 7",
	),
	dex: frame(ABILITY_OUTER, "M60 38Q65 8 100 4 96 38 67 37 M57 41 90 13M73 27l12 1m-5-8 12 2m-22 9v-9"),
	con: frame(ABILITY_OUTER, "M80 40 64 24C51 10 69-1 80 12 91-1 109 10 96 24Z M64 23h9l4-7 6 13 4-6h9"),
	int: frame(
		ABILITY_OUTER,
		"M80 13Q69 4 59 8v26q10-3 21 7 11-10 21-7V8q-10-4-21 5Zm0 0v28 M65 16l9 4m-9 4 9 4m12-8 9-4m-9 12 9-4",
	),
	wis: frame(ABILITY_OUTER, "M80 3v6m-11 7 11-7 11 7v21H69z M65 16h30M66 38h28 M80 20q-8 9 0 13 8-4 0-13z"),
	cha: frame(ABILITY_OUTER, "M59 10 71 20 80 6 89 20 101 10 94 34H66z M67 40h26 M76 28l4 3 4-3"),
};
