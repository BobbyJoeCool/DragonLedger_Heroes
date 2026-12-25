/**
 * Drag and drop between drop zones: tabs onto panes, items into containers.
 *
 * {@link DragProvider} keeps the registered {@link DropZone}s and the drag in
 * progress. {@link Draggable} reports its drag to the provider (start, move,
 * end), the provider hit-tests the zones with {@link findDropZone}, highlights
 * the zone under the finger, and calls that zone's onDrop on release.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { View, type StyleProp, type ViewStyle, type ViewInstance } from "react-native";
import { findDropZone, type Point, type Rect } from "./drag";

/** A drop zone as registered with the provider. */
export interface ZoneEntry {
	/** Unique id. */
	id: string;
	/** Whether the zone takes a payload; omitted means it takes anything. */
	accepts?: (payload: unknown) => boolean;
	/** Called with the payload when it is dropped here. */
	onDrop: (payload: unknown) => void;
	/** Measures the zone on screen; resolves null if it cannot be measured. */
	measure: () => Promise<Rect | null>;
}

/** What the provider offers to draggables and drop zones. */
export interface DragController {
	/** Adds a zone; returns a function that removes it. */
	registerZone: (entry: ZoneEntry) => () => void;
	/** Starts a drag: measures every zone and remembers the payload. */
	beginDrag: (payload: unknown) => Promise<void>;
	/** Moves the drag to a window point and updates which zone is highlighted. */
	moveDrag: (point: Point) => void;
	/**
	 * Ends the drag at a window point and drops on the zone there, if any.
	 * Waits for the zone measurements begun by beginDrag when a quick release
	 * arrives before they finish, so the drop is never lost.
	 *
	 * @returns The id of the zone dropped on, or null.
	 */
	endDrag: (point: Point) => Promise<string | null>;
	/** Abandons the drag without dropping. */
	cancelDrag: () => void;
	/** Id of the zone under the finger, or null. */
	hoverId: string | null;
	/** Whether a drag is in progress. */
	isDragging: boolean;
}

const DragContext = createContext<DragController | null>(null);

/**
 * Hosts drag and drop for everything under it. Place once at the root.
 *
 * @param props.children - The app tree.
 * @returns The provider.
 */
export function DragProvider({ children }: { children: React.ReactNode }) {
	const zones = useRef(new Map<string, ZoneEntry>());
	const rects = useRef(new Map<string, Rect>());
	const payloadRef = useRef<unknown>(undefined);
	const draggingRef = useRef(false);
	// Bumped by every begin, end and cancel, so a release waiting on measurements can tell the drag it belongs to is gone.
	const tokenRef = useRef(0);
	// The zone measurements of the current drag, while they are in flight.
	const measuringRef = useRef<Promise<void>>(Promise.resolve());
	const [hoverId, setHoverId] = useState<string | null>(null);
	const [isDragging, setIsDragging] = useState(false);

	const registerZone = useCallback((entry: ZoneEntry) => {
		zones.current.set(entry.id, entry);
		return () => {
			if (zones.current.get(entry.id) === entry) zones.current.delete(entry.id);
			rects.current.delete(entry.id);
		};
	}, []);

	/**
	 * Lists measured zones in registration order for hit-testing.
	 *
	 * @returns Zones that have a rectangle.
	 */
	const measuredZones = useCallback(
		() =>
			[...zones.current.values()]
				.filter((z) => rects.current.has(z.id))
				.map((z) => ({ id: z.id, rect: rects.current.get(z.id) as Rect, accepts: z.accepts })),
		[],
	);

	const beginDrag = useCallback((payload: unknown) => {
		const token = ++tokenRef.current;
		payloadRef.current = payload;
		draggingRef.current = true;
		setIsDragging(true);
		rects.current.clear();
		const entries = [...zones.current.values()];
		measuringRef.current = Promise.all(entries.map((z) => z.measure().catch(() => null))).then((measured) => {
			// A newer drag has started: its own measurements own the cache.
			if (tokenRef.current !== token) return;
			entries.forEach((z, i) => {
				const rect = measured[i];
				if (rect) rects.current.set(z.id, rect);
			});
		});
		return measuringRef.current;
	}, []);

	const moveDrag = useCallback(
		(point: Point) => {
			if (!draggingRef.current) return;
			const id = findDropZone(point, measuredZones(), payloadRef.current);
			setHoverId((prev) => (prev === id ? prev : id));
		},
		[measuredZones],
	);

	/** Clears the drag state and invalidates any release still waiting on measurements. */
	const reset = useCallback(() => {
		tokenRef.current++;
		draggingRef.current = false;
		payloadRef.current = undefined;
		setIsDragging(false);
		setHoverId(null);
	}, []);

	const endDrag = useCallback(
		async (point: Point) => {
			if (!draggingRef.current) return null;
			const token = tokenRef.current;
			const payload = payloadRef.current;
			// Stop tracking moves now; a second release for the same drag drops nothing.
			draggingRef.current = false;
			await measuringRef.current;
			// Cancelled, or replaced by a new drag, while waiting.
			if (tokenRef.current !== token) return null;
			const id = findDropZone(point, measuredZones(), payload);
			reset();
			if (id) zones.current.get(id)?.onDrop(payload);
			return id;
		},
		[measuredZones, reset],
	);

	const controller = useMemo<DragController>(
		() => ({ registerZone, beginDrag, moveDrag, endDrag, cancelDrag: reset, hoverId, isDragging }),
		[registerZone, beginDrag, moveDrag, endDrag, reset, hoverId, isDragging],
	);

	return <DragContext.Provider value={controller}>{children}</DragContext.Provider>;
}

/**
 * Reads the drag controller.
 *
 * @returns The controller.
 * @throws Error when used outside a DragProvider.
 */
export function useDrag(): DragController {
	const ctx = useContext(DragContext);
	if (!ctx) throw new Error("useDrag must be used inside a DragProvider");
	return ctx;
}

export interface DropZoneProps<P> {
	/** Unique id among all drop zones on screen. */
	id: string;
	/** Called with the payload when it is dropped here. */
	onDrop: (payload: P) => void;
	/** Whether this zone takes the payload (e.g. containers take items, not tabs). */
	accepts?: (payload: P) => boolean;
	/** Content, or a function of whether a drag is hovering over this zone. */
	children: React.ReactNode | ((isOver: boolean) => React.ReactNode);
	/** Style for the zone's view. */
	style?: StyleProp<ViewStyle>;
	/** Test id for tests and E2E. */
	testID?: string;
}

/**
 * Marks an area that accepts drops. Measures itself when a drag starts.
 *
 * @param props - See {@link DropZoneProps}.
 * @returns The zone's view.
 */
export function DropZone<P>({ id, onDrop, accepts, children, style, testID }: DropZoneProps<P>) {
	const drag = useDrag();
	const ref = useRef<ViewInstance>(null);
	// Latest callbacks, so the registration doesn't change on every render.
	const latest = useRef({ onDrop, accepts });
	latest.current = { onDrop, accepts };

	useEffect(
		() =>
			drag.registerZone({
				id,
				onDrop: (payload) => latest.current.onDrop(payload as P),
				accepts: (payload) => latest.current.accepts?.(payload as P) ?? true,
				measure: () =>
					new Promise<Rect | null>((resolve) => {
						const node = ref.current;
						if (!node) return resolve(null);
						node.measureInWindow((x, y, width, height) => resolve({ x, y, width, height }));
					}),
			}),
		// registerZone is stable; re-register only when the id changes.
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[id, drag.registerZone],
	);

	const isOver = drag.hoverId === id;
	return (
		<View ref={ref} style={style} testID={testID} collapsable={false}>
			{typeof children === "function" ? children(isOver) : children}
		</View>
	);
}
