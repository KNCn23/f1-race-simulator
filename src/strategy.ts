import type { Compound, Strategy } from "./types.ts";

const LETTERS: Record<string, Compound> = { S: "SOFT", M: "MEDIUM", H: "HARD" };

/**
 * Parses "S3-H-H@14,31": start on softs that are 3 laps old, then fresh hards
 * at the end of laps 14 and 31.
 */
export function parseStrategy(text: string): Strategy {
  const [tyresPart = "", lapsPart = "", ...rest] = text.trim().split("@");
  const tyres = tyresPart.split("-").map((t) => {
    const m = /^([SMH])(\d*)$/i.exec(t);
    if (!m) throw new Error(`invalid strategy "${text}": expected something like S3-H-H@14,31`);
    return { compound: LETTERS[m[1]!.toUpperCase()]!, age: Number(m[2] || 0) };
  });
  const laps = lapsPart === "" ? [] : lapsPart.split(",").map((l) => (/^\d+$/.test(l) ? Number(l) : NaN));
  if (rest.length > 0 || laps.some(Number.isNaN) || laps.length !== tyres.length - 1) {
    throw new Error(`invalid strategy "${text}": ${tyres.length} tyre sets need ${tyres.length - 1} pit laps`);
  }
  return { start: tyres[0]!, stops: laps.map((lap, i) => ({ lap, ...tyres[i + 1]! })) };
}

export function formatStrategy(s: Strategy): string {
  const tyres = [s.start, ...s.stops].map((t) => t.compound[0]! + (t.age || "")).join("-");
  return s.stops.length ? `${tyres}@${s.stops.map((p) => p.lap).join(",")}` : tyres;
}

export function validateStrategy(s: Strategy, raceLaps: number): void {
  const text = formatStrategy(s);
  let prev = 0;
  for (const { lap } of s.stops) {
    if (lap <= prev || lap >= raceLaps) {
      throw new Error(`invalid strategy "${text}": pit laps must increase and lie between 1 and ${raceLaps - 1}`);
    }
    prev = lap;
  }
  if (new Set([s.start, ...s.stops].map((t) => t.compound)).size < 2) {
    throw new Error(`invalid strategy "${text}": a dry race requires two different compounds`);
  }
}
