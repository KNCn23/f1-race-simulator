/**
 * Estimates model parameters from the 2023 Bahrain GP and writes
 * data/bahrain-params.json. The 2024 race is never read here: it is the test set.
 */
import { writeFileSync } from "node:fs";
import type { ModelParams } from "../src/types.ts";
import type { LapRow } from "../src/laps.ts";
import { loadLaps } from "./raw.ts";
import { type Fit, logistic, ols } from "./regression.ts";

const RACE_LAPS = 57;
const REFERENCE = "VER"; // 2023 pole-sitter; pace offsets are gaps to the pole lap
const VSC_LAPS = [40, 41, 42]; // laps touched by the virtual safety car

const median = (xs: number[]) => { const s = xs.toSorted((a, b) => a - b); return (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2; };
const sd = (xs: number[]) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1)); };

export function features(r: LapRow): Map<string, number> {
  const f = new Map([[`driver:${r.driver}`, 1], [`age:${r.compound}`, r.age], ["fuel", RACE_LAPS - r.lap]]);
  if (r.compound === "SOFT") f.set("soft", 1);
  if (r.inLap) f.set("inLap", 1);
  if (r.outLap) f.set("outLap", 1);
  if (r.gapAhead < 1) f.set("gap<1", 1);
  else if (r.gapAhead < 2) f.set("gap1-2", 1);
  else if (r.gapAhead < 3) f.set("gap2-3", 1);
  return f;
}

/** Green-flag laps of one race. OCO 2023 is excluded for his penalties, MEDIUM for having a single 10-lap stint. */
export function fitLapTimes(all: LapRow[], exclude: (r: LapRow) => boolean): { fit: Fit; rows: LapRow[] } {
  let rows = all.filter((r) => r.lap > 1 && r.compound !== "MEDIUM" && !exclude(r));
  let fit = ols(rows.map((r) => ({ x: features(r), y: r.time })));
  for (let i = 0; i < 5; i++) { // drop mistakes and slow stops
    rows = rows.filter((r) => Math.abs(r.time - fit.predict(features(r))) < (r.inLap || r.outLap ? 3 : 1.5));
    fit = ols(rows.map((r) => ({ x: features(r), y: r.time })));
  }
  return { fit, rows };
}

if (import.meta.main) {
  const all = loadLaps("2023-race");
  const { fit, rows } = fitLapTimes(all, (r) => r.driver === "OCO" || VSC_LAPS.includes(r.lap));
  const c = (name: string) => fit.coef.get(name)!;

  // Overtaking: car within 1 s at the start of a green lap, neither car in the pits. Did it finish the lap ahead?
  const pace = (r: LapRow) => fit.predict(new Map([...features(r)].filter(([k]) => !k.startsWith("gap"))));
  const attempts: { x: number; y: boolean }[] = [];
  for (const r of all) {
    if (r.lap < 3 || r.gapAhead >= 1 || VSC_LAPS.includes(r.lap)) continue;
    const a = all.find((o) => o.driver === r.carAhead && o.lap === r.lap);
    if (!a || [r, a].some((o) => o.inLap || o.outLap || o.compound === "MEDIUM" || o.driver === "OCO")) continue;
    attempts.push({ x: pace(a) - pace(r), y: r.cum < a.cum });
  }
  const pass = logistic(attempts);

  // Lap 1, ordered by position at the end of the lap (starting grid is not in the 2023 file).
  const lap1 = all.filter((r) => r.lap === 1).map((r) => r.time).sort((a, b) => a - b);
  const perSlot = (lap1.at(-1)! - lap1[0]!) / (lap1.length - 1);
  const ver1 = all.find((r) => r.lap === 1 && r.driver === REFERENCE)!;
  const startLoss = ver1.time - fit.predict(features(ver1));

  // VSC on laps 40-41: extra time against the driver's own laps 38-39, with and without a stop.
  const extra = (d: string) => {
    const t = [38, 39, 40, 41].map((l) => all.find((r) => r.driver === d && r.lap === l));
    if (t.some((r) => !r || r.outLap && r.lap < 40)) return null;
    return { stopped: t[2]!.inLap, seconds: t[2]!.time + t[3]!.time - t[0]!.time - t[1]!.time };
  };
  const vsc = [...new Set(all.map((r) => r.driver))].map(extra).filter((e) => e !== null);
  const vscStay = median(vsc.filter((e) => !e.stopped).map((e) => e.seconds));
  const vscStop = median(vsc.filter((e) => e.stopped).map((e) => e.seconds));
  const greenLoss = c("inLap") + c("outLap");
  const normalLap = median(all.filter((r) => r.lap === 39 && !r.outLap).map((r) => r.time));

  const pitResiduals = rows.filter((r) => r.outLap).map((r) => r.time - fit.predict(features(r)));
  const longest = (comp: string) => Math.max(...all.filter((r) => r.compound === comp).map((r) => r.age));
  const lastRunning = new Set(all.filter((r) => r.lap >= 55).map((r) => r.driver)).size;
  const round = (x: number, d = 3) => Number(x.toFixed(d));

  const soft = { offset: round(c("soft")), degradation: round(c("age:SOFT")), life: longest("SOFT") };
  const hard = { offset: 0, degradation: round(c("age:HARD")), life: longest("HARD") };
  const params: ModelParams = {
    baseLap: round(c(`driver:${REFERENCE}`)),
    tyres: {
      SOFT: soft, HARD: hard,
      MEDIUM: { // assumption: halfway between the two measured compounds
        offset: round(soft.offset / 2), degradation: round((soft.degradation + hard.degradation) / 2), life: Math.round((soft.life + hard.life) / 2),
      },
    },
    tyreCliff: 0.03, // assumption
    fuelPerLap: round(c("fuel")),
    lapNoiseSd: round(fit.residualSd),
    formSd: 0.25, // assumption
    start: { loss: round(startLoss), perGridSlot: round(perSlot), noiseSd: 0.8 /* assumption */ },
    pit: {
      inLapLoss: round(c("inLap")), outLapLoss: round(c("outLap")),
      // The lap noise is already in this residual, so only the remainder belongs to the stop.
      noiseSd: round(Math.sqrt(Math.max(0, sd(pitResiduals) ** 2 - fit.residualSd ** 2))),
      slowProb: 0.04, slowMax: 12, // assumptions
      neutralisedFactor: round((vscStop - vscStay) / greenLoss),
    },
    traffic: {
      dirtyAirLoss: round(c("gap1-2")), dirtyAirGap: 2, attackGap: 1, minGap: 0.2 /* assumption */,
      passIntercept: round(pass.a), passSlope: round(pass.b),
    },
    retirementPerLap: round((20 - lastRunning) / all.length, 5),
    neutralisation: {
      scProb: 0.35, vscProb: 0.25, // assumptions
      scLapFactor: 1.45, catchUpFactor: 1.2, // assumptions
      vscLapFactor: round(1 + vscStay / normalLap),
      scLaps: [3, 6], vscLaps: [1, 2], // assumptions
      queueGap: 0.8, // assumption
    },
  };
  writeFileSync(new URL("../data/bahrain-params.json", import.meta.url), JSON.stringify(params, null, 2) + "\n");
  console.log(params);
  console.log(`lap-time fit: ${fit.n} laps, residual sd ${fit.residualSd.toFixed(3)} s`);
  for (const k of ["age:SOFT", "age:HARD", "soft", "fuel", "gap<1", "gap1-2", "gap2-3", "inLap", "outLap"]) {
    console.log(`  ${k.padEnd(9)} ${c(k).toFixed(3)} ± ${fit.stdErr.get(k)!.toFixed(3)}`);
  }
  console.log(`overtaking fit: ${attempts.length} car-laps within 1 s, ${attempts.filter((a) => a.y).length} passes`);
  console.log(`VSC: ${vsc.filter((e) => e.stopped).length} stopped (+${vscStop.toFixed(1)} s), ${vsc.filter((e) => !e.stopped).length} stayed out (+${vscStay.toFixed(1)} s)`);
}
