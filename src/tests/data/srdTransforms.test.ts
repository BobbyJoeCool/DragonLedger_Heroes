/**
 * Unit tests for the Open5e transforms (src/data/srdTransforms.ts): a
 * monster's stored speeds are the stat block's own, not every movement type.
 */

import { explicitSpeeds } from "../../data/srdTransforms";

describe("explicitSpeeds", () => {
	it("keeps the stat block's speeds, with hover from speed_all, marked explicit", () => {
		const owlbear = explicitSpeeds({ walk: 40, climb: 20 }, { walk: 40, climb: 20, swim: 20, crawl: 20, hover: false });
		expect(owlbear).toEqual({ walk: 40, climb: 20, hover: false, explicit: true });
		expect(explicitSpeeds({ walk: 10, fly: 60 }, { walk: 10, fly: 60, hover: true })).toEqual({ walk: 10, fly: 60, hover: true, explicit: true });
	});

	it("falls back to speed_all, unmarked, when the record has no speed", () => {
		expect(explicitSpeeds(undefined, { walk: 30, swim: 15 })).toEqual({ walk: 30, swim: 15 });
		expect(explicitSpeeds(undefined, undefined)).toEqual({});
	});
});
