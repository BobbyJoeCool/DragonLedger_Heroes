/**
 * One-shot script to extract chosen SVG icon strings from the icon review
 * artifacts and generate src/components/icons/iconData.ts.
 *
 * Usage: npx tsx scripts/extractIcons.ts
 */

import * as fs from "fs";
import * as path from "path";

const ROOT = path.resolve(__dirname, "..");
const REVIEW_DIR = path.join(ROOT, "DevNotes", "Icon Review", "dragonledger-icons");
const DECISIONS_PATH = path.join(ROOT, "DevNotes", "Icon Review", "icon-decisions.json");
const ICONS_JSON_PATH = path.join(REVIEW_DIR, "icons.json");
const OUTPUT_PATH = path.join(ROOT, "src", "components", "icons", "iconData.ts");

interface DecisionEntry {
	name: string;
	chosen: number | null;
	chosenFile: string | null;
	concept: string | null;
	rejectedAll: boolean;
	status: string;
	notes: string;
}

interface IconVariant {
	n: number;
	concept: string;
	file: string;
	svg: string;
}

interface IconEntry {
	key: string;
	name: string;
	variants: IconVariant[];
}

interface IconSet {
	id: string;
	label: string;
	note: string;
	icons: IconEntry[];
}

interface IconsJson {
	sets: IconSet[];
}

interface DecisionsJson {
	sets: Record<string, Record<string, DecisionEntry>>;
}

const CUSTOM_SVGS: Record<string, Record<string, string>> = {
	"monster-types": {
		dragon: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="currentColor" role="img" aria-label="Dragon icon"><path d="M18.4 2.4C17.2 2.4 15.6 3.2 14.4 4.6L12.8 6.6C11.4 5.8 9.6 5.6 8 6.4L5.4 7.8L7.4 9.2C6.2 10 5.2 11.2 4.8 12.6L3.6 16.4L7.2 15.6C7.6 16.4 8.2 17 9 17.4L6.4 21.6H9.6L11.6 18.2C12.2 18.2 12.8 18 13.4 17.8L16.6 16.2C19.4 14.8 21.4 11.8 21.4 8.6V5.4C21.4 3.8 20 2.4 18.4 2.4ZM17.4 8.2a1.4 1.4 0 1 1 0 2.8a1.4 1.4 0 1 1 0-2.8Z" fill-rule="evenodd"/></svg>`,
	},
	classes: {
		bard: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="currentColor" role="img" aria-label="Bard icon"><path d="M8.4 2.2C8.4 2.2 8.8 4.8 8.8 8.4C8.8 12 8.4 16.2 8.4 16.2C8.4 16.2 6.6 16.6 5.4 17.4C4.2 18.2 3.6 19.4 3.6 20.4C3.6 21.6 4.6 22.2 6.2 22.2C7.8 22.2 9.8 21.4 11 20.2C12.2 19 12.6 17.4 12.6 16.2V8.2L17.2 6.6V12.8C17.2 12.8 15.8 13.2 14.8 13.8C13.8 14.4 13.2 15.4 13.2 16.4C13.2 17.4 14 18 15.2 18C16.4 18 17.8 17.2 18.6 16.2C19.4 15.2 19.6 14 19.6 12.8V4.6L12.6 6.8V2.2Z"/></svg>`,
	},
};

const SET_TO_VARNAME: Record<string, string> = {
	"spell-schools": "spellSchoolSvgs",
	"monster-types": "monsterTypeSvgs",
	classes: "classSvgs",
	"menu-icons": "menuSvgs",
	"inventory-types": "inventoryTypeSvgs",
};

const SKIP_SETS = new Set(["races"]);

function main() {
	const decisions: DecisionsJson = JSON.parse(fs.readFileSync(DECISIONS_PATH, "utf-8"));
	const iconsJson: IconsJson = JSON.parse(fs.readFileSync(ICONS_JSON_PATH, "utf-8"));

	const iconsBySet = new Map<string, Map<string, IconVariant[]>>();
	for (const set of iconsJson.sets) {
		const m = new Map<string, IconVariant[]>();
		for (const icon of set.icons) {
			m.set(icon.key, icon.variants);
		}
		iconsBySet.set(set.id, m);
	}

	const lines: string[] = [];

	for (const [setId, entries] of Object.entries(decisions.sets)) {
		if (SKIP_SETS.has(setId)) continue;

		const varName = SET_TO_VARNAME[setId];
		if (!varName) {
			console.warn(`Unknown set: ${setId}, skipping`);
			continue;
		}

		const variants = iconsBySet.get(setId);
		if (!variants) {
			console.warn(`No icon data for set: ${setId}`);
			continue;
		}

		lines.push(`export const ${varName}: Record<string, string> = {`);

		for (const [key, decision] of Object.entries(entries)) {
			let svg: string | undefined;

			if (CUSTOM_SVGS[setId]?.[key]) {
				svg = CUSTOM_SVGS[setId][key];
			} else if (decision.chosen != null && decision.status === "approved") {
				const iconVariants = variants.get(key);
				if (iconVariants) {
					const chosen = iconVariants.find((v) => v.n === decision.chosen);
					if (chosen) {
						svg = chosen.svg;
					} else {
						console.warn(`Variant ${decision.chosen} not found for ${setId}/${key}`);
					}
				} else {
					console.warn(`No variants for ${setId}/${key}`);
				}
			} else {
				console.warn(`Skipping undecided/unapproved: ${setId}/${key}`);
				continue;
			}

			if (svg) {
				const escaped = svg.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$/g, "\\$");
				const safeKey = key.includes("-") ? `"${key}"` : key;
				lines.push(`\t${safeKey}: \`${escaped}\`,`);
			}
		}

		lines.push(`};\n`);
	}

	const output = lines.join("\n") + "\n";
	fs.writeFileSync(OUTPUT_PATH, output, "utf-8");
	console.log(`Wrote ${OUTPUT_PATH}`);
}

main();
