/**
 * Pure drag-and-drop geometry: which drop zone a point is over. Kept free of
 * React and gesture code so it can be tested directly.
 */

/** A rectangle in window coordinates. */
export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** A point in window coordinates. */
export interface Point {
	x: number;
	y: number;
}

/** What hit-testing needs to know about a drop zone. */
export interface ZoneHit<P> {
	/** Zone id. */
	id: string;
	/** Where the zone is on screen, measured when the drag started. */
	rect: Rect;
	/** Whether the zone takes this payload; omitted means it takes anything. */
	accepts?: (payload: P) => boolean;
}

/**
 * Tells whether a point is inside a rectangle (edges included).
 *
 * @param point - The point.
 * @param rect - The rectangle.
 * @returns True when the point is inside or on the edge.
 */
export function contains(point: Point, rect: Rect): boolean {
	return (
		point.x >= rect.x &&
		point.x <= rect.x + rect.width &&
		point.y >= rect.y &&
		point.y <= rect.y + rect.height
	);
}

/**
 * Finds the drop zone under a point that accepts the payload. When zones
 * overlap (a container inside a pane), the smallest one wins, as it is the
 * most specific; on a tie, the zone registered last wins.
 *
 * @param point - Where the finger is.
 * @param zones - Candidate zones, in registration order.
 * @param payload - What is being dragged.
 * @returns The id of the zone to drop on, or null when there is none.
 */
export function findDropZone<P>(point: Point, zones: ZoneHit<P>[], payload: P): string | null {
	let best: ZoneHit<P> | null = null;
	for (const zone of zones) {
		if (!contains(point, zone.rect)) continue;
		if (zone.accepts && !zone.accepts(payload)) continue;
		const area = zone.rect.width * zone.rect.height;
		if (!best || area <= best.rect.width * best.rect.height) best = zone;
	}
	return best?.id ?? null;
}
