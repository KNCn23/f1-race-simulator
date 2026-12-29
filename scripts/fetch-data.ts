/**
 * Downloads the raw timing data used for calibration and validation from the
 * OpenF1 API into data/raw/ (git-ignored: the data is CC BY-NC-SA 4.0).
 *
 *   node scripts/fetch-data.ts
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";

const OUT = new URL("../data/raw/", import.meta.url);
const SESSIONS = {
  "2023-race": { key: 7953, endpoints: ["laps", "stints", "race_control", "drivers"] },
  "2024-race": { key: 9472, endpoints: ["laps", "stints", "pit", "race_control", "drivers", "position"] },
  "2024-quali": { key: 9468, endpoints: ["laps"] },
};

mkdirSync(OUT, { recursive: true });
for (const [name, { key, endpoints }] of Object.entries(SESSIONS)) {
  for (const endpoint of endpoints) {
    const file = new URL(`${name}-${endpoint}.json`, OUT);
    if (existsSync(file)) continue;
    const res = await fetch(`https://api.openf1.org/v1/${endpoint}?session_key=${key}`);
    if (res.status === 404) {
      console.warn(`${name}-${endpoint}: not available from OpenF1, skipped`);
      continue;
    }
    if (!res.ok) throw new Error(`${name}/${endpoint}: HTTP ${res.status}`);
    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error(`${name}/${endpoint}: unexpected response`);
    writeFileSync(file, JSON.stringify(rows));
    console.log(`${name}-${endpoint}: ${rows.length} rows`);
    await new Promise((r) => setTimeout(r, 1000)); // stay well under the public rate limit
  }
}
