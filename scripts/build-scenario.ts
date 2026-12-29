/**
 * Builds data/bahrain-2024.json (grid, qualifying pace, strategies, actual
 * result) and data/bahrain-2024-laps.json (every lap time, in seconds).
 */
import { writeFileSync } from "node:fs";
import { formatStrategy } from "../src/strategy.ts";
import type { Compound } from "../src/types.ts";
import { bestLaps, firstAndLastPosition, loadDrivers, loadLaps, loadStints } from "./raw.ts";

const quali = bestLaps("2024-quali");
const pole = Math.min(...quali.values());
const positions = firstAndLastPosition("2024-race");
const stints = loadStints("2024-race");
const laps = loadLaps("2024-race");

const drivers = loadDrivers("2024-race").map((d) => {
  const mine = stints.filter((s) => s.driver_number === d.driver_number).sort((a, b) => a.stint_number - b.stint_number);
  const tyre = (s: (typeof mine)[number]) => ({ compound: s.compound as Compound, age: s.tyre_age_at_start });
  const last = laps.filter((l) => l.driver === d.name_acronym).at(-1)!;
  return {
    driver: d.name_acronym, team: d.team_name,
    grid: positions.get(d.driver_number)!.grid,
    qualifyingGap: Number((quali.get(d.driver_number)! - pole).toFixed(3)),
    strategy: formatStrategy({ start: tyre(mine[0]!), stops: mine.slice(1).map((s, i) => ({ lap: mine[i]!.lap_end, ...tyre(s) })) }),
    actual: { position: positions.get(d.driver_number)!.finish, laps: last.lap, time: Number(last.cum.toFixed(3)) },
  };
}).sort((a, b) => a.grid - b.grid);

const scenario = { name: "Bahrain Grand Prix 2024", laps: 57, drivers };
writeFileSync(new URL("../data/bahrain-2024.json", import.meta.url), JSON.stringify(scenario, null, 2) + "\n");
const times = drivers.map((d) => `  "${d.driver}": ${JSON.stringify(laps.filter((l) => l.driver === d.driver).map((l) => l.time))}`);
writeFileSync(new URL("../data/bahrain-2024-laps.json", import.meta.url), `{\n${times.join(",\n")}\n}\n`);
console.table(drivers.map(({ actual, ...d }) => ({ ...d, finish: actual.position })));
