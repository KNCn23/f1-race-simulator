/** Typed access to the raw OpenF1 files plus the per-lap table derived from them. */
import { readFileSync } from "node:fs";
import { type LapRow, withGaps } from "../src/laps.ts";

interface RawLap { driver_number: number; lap_number: number; lap_duration: number | null; is_pit_out_lap: boolean }
interface RawStint { driver_number: number; stint_number: number; lap_start: number; lap_end: number; compound: string; tyre_age_at_start: number }
interface RawDriver { driver_number: number; name_acronym: string; full_name: string; team_name: string }
interface RawPosition { driver_number: number; date: string; position: number }

export function readRaw<T>(name: string): T[] {
  const file = new URL(`../data/raw/${name}.json`, import.meta.url);
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T[];
  } catch {
    throw new Error(`data/raw/${name}.json is missing: run "npm run data:fetch" first`);
  }
}

export function loadLaps(session: string): LapRow[] {
  const raw = readRaw<RawLap>(`${session}-laps`);
  const stints = readRaw<RawStint>(`${session}-stints`);
  const rows: Parameters<typeof withGaps>[0] = [];
  for (const { driver_number: num, name_acronym: driver } of readRaw<RawDriver>(`${session}-drivers`)) {
    const mine = stints.filter((s) => s.driver_number === num).sort((a, b) => a.stint_number - b.stint_number);
    let cum = 0;
    for (const l of raw.filter((r) => r.driver_number === num).sort((a, b) => a.lap_number - b.lap_number)) {
      if (l.lap_duration === null) break; // only happens on the lap a car retires
      cum += l.lap_duration;
      const stint = mine.find((s) => l.lap_number >= s.lap_start && l.lap_number <= s.lap_end);
      if (!stint) continue;
      rows.push({
        driver, lap: l.lap_number, time: l.lap_duration, cum,
        compound: stint.compound,
        age: stint.tyre_age_at_start + l.lap_number - stint.lap_start,
        inLap: mine.some((s) => s.lap_end === l.lap_number && s !== mine.at(-1)),
        outLap: l.lap_number === stint.lap_start && stint !== mine[0],
      });
    }
  }
  return withGaps(rows);
}

export function loadDrivers(session: string): RawDriver[] {
  return readRaw<RawDriver>(`${session}-drivers`);
}

export function firstAndLastPosition(session: string): Map<number, { grid: number; finish: number }> {
  const out = new Map<number, { grid: number; finish: number }>();
  const rows = readRaw<RawPosition>(`${session}-position`).sort((a, b) => a.date.localeCompare(b.date));
  for (const p of rows) {
    const e = out.get(p.driver_number);
    if (e) e.finish = p.position;
    else out.set(p.driver_number, { grid: p.position, finish: p.position });
  }
  return out;
}

export function bestLaps(session: string): Map<number, number> {
  const out = new Map<number, number>();
  for (const l of readRaw<RawLap>(`${session}-laps`)) {
    if (l.lap_duration !== null) out.set(l.driver_number, Math.min(out.get(l.driver_number) ?? Infinity, l.lap_duration));
  }
  return out;
}

export function loadStints(session: string): RawStint[] {
  return readRaw<RawStint>(`${session}-stints`);
}
