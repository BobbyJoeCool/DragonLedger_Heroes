/**
 * Unit tests for the pure drag-and-drop geometry in
 * `src/components/gestures/drag.ts`.
 */

import { contains, findDropZone, type ZoneHit } from "../../../components/gestures/drag";

const pane: ZoneHit<string> = { id: "pane", rect: { x: 0, y: 0, width: 400, height: 800 } };
const bag: ZoneHit<string> = { id: "bag", rect: { x: 20, y: 100, width: 200, height: 100 } };

describe("contains", () => {
	it("includes points on the edges", () => {
		expect(contains({ x: 0, y: 0 }, pane.rect)).toBe(true);
		expect(contains({ x: 400, y: 800 }, pane.rect)).toBe(true);
	});

	it("excludes points just outside", () => {
		expect(contains({ x: 400.5, y: 10 }, pane.rect)).toBe(false);
		expect(contains({ x: 10, y: -1 }, pane.rect)).toBe(false);
	});
});

describe("findDropZone", () => {
	it("returns null when no zone is under the point", () => {
		expect(findDropZone({ x: 500, y: 10 }, [pane, bag], "potion")).toBeNull();
		expect(findDropZone({ x: 10, y: 10 }, [], "potion")).toBeNull();
	});

	it("picks the smallest zone when zones overlap, in either registration order", () => {
		expect(findDropZone({ x: 50, y: 150 }, [pane, bag], "potion")).toBe("bag");
		expect(findDropZone({ x: 50, y: 150 }, [bag, pane], "potion")).toBe("bag");
	});

	it("falls back to the outer zone outside the inner one", () => {
		expect(findDropZone({ x: 300, y: 500 }, [pane, bag], "potion")).toBe("pane");
	});

	it("lets the zone registered last win a tie", () => {
		const twin = { ...bag, id: "twin" };
		expect(findDropZone({ x: 50, y: 150 }, [bag, twin], "potion")).toBe("twin");
	});

	it("skips zones that do not accept the payload", () => {
		const itemsOnly = { ...bag, accepts: (p: string) => p.startsWith("item:") };
		expect(findDropZone({ x: 50, y: 150 }, [pane, itemsOnly], "tab:spells")).toBe("pane");
		expect(findDropZone({ x: 50, y: 150 }, [pane, itemsOnly], "item:potion")).toBe("bag");
	});
});
