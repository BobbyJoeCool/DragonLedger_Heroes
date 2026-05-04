/**
 * Downloads the entire Open5e v2 API to Legacy/API_Example/.
 * One merged JSON array per endpoint (all pages combined).
 *
 * Usage:  node scripts/downloadOpen5e.mjs
 * Requires Node 18+ (built-in fetch).
 */

import { mkdir, writeFile } from "fs/promises";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const API_ROOT = "https://api.open5e.com/v2/";
const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(__dirname, "..", "Legacy", "API_Example");

/** Fetch all pages for one endpoint URL and return a merged results array. */
async function fetchAllPages(url) {
  const allResults = [];
  let next = url;
  let pageNum = 1;

  while (next) {
    const res = await fetch(next);
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${next}`);
    const data = await res.json();
    allResults.push(...(data.results ?? []));
    next = data.next ?? null;
    process.stdout.write(`\r  page ${pageNum++} — ${allResults.length} records`);
  }

  process.stdout.write("\n");
  return allResults;
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  console.log(`Fetching endpoint list from ${API_ROOT}`);
  const rootRes = await fetch(API_ROOT);
  if (!rootRes.ok) throw new Error(`HTTP ${rootRes.status} at API root`);
  const rootData = await rootRes.json();

  const endpoints = Object.entries(rootData).filter(
    ([, v]) => typeof v === "string" && v.startsWith("http")
  );

  console.log(`Found ${endpoints.length} endpoints.\n`);

  for (const [name, url] of endpoints) {
    console.log(`Downloading: ${name}`);
    try {
      const records = await fetchAllPages(url);
      const outPath = join(OUT_DIR, `${name}.json`);
      await writeFile(outPath, JSON.stringify(records, null, 2), "utf8");
      console.log(`  Saved ${records.length} records → Legacy/API_Example/${name}.json\n`);
    } catch (err) {
      console.error(`  ERROR on ${name}: ${err.message}\n`);
    }
  }

  console.log("Done.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
