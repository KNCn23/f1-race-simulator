/**
 * Tests the model against the 2024 Bahrain GP, a race that calibrate.ts never
 * sees. Inputs taken from 2024: grid, qualifying laps and the pit stops made.
 */
import { monteCarlo } from "../src/montecarlo.ts";
import { bahrain2024, bahrain2024Actual } from "../src/scenarios.ts";
import { simulateRace } from "../src/simulate.ts";
import type { Scenario } from "../src/types.ts";
import { fitLapTimes } from "./calibrate.ts";
import { loadLaps } from "./raw.ts";

const RUNS = 2000;
const actual = new Map(bahrain2024Actual.map((a) => [a.driver, a]));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const quantile = (xs: number[], q: number) => xs.toSorted((a, b) => a - b)[Math.floor(q * (xs.length - 1))]!;

function spearman(order: { driver: string }[]): number {
  const n = order.length;
  const d2 = order.reduce((s, o, i) => s + (i + 1 - actual.get(o.driver)!.position) ** 2, 0);
  return 1 - (6 * d2) / (n * (n * n - 1));
}
const orderMae = (order: { driver: string }[]) => mean(order.map((o, i) => Math.abs(i + 1 - actual.get(o.driver)!.position)));

console.log("1. Lap-time coefficients, fitted separately on each race (s/lap)");
const f23 = fitLapTimes(loadLaps("2023-race"), (r) => r.driver === "OCO" || [40, 41, 42].includes(r.lap)).fit;
const f24 = fitLapTimes(loadLaps("2024-race"), () => false).fit;
for (const k of ["age:SOFT", "age:HARD", "fuel", "gap1-2", "inLap", "outLap"]) {
  const show = (f: typeof f23) => `${f.coef.get(k)!.toFixed(3)} ± ${f.stdErr.get(k)!.toFixed(3)}`;
  console.log(`   ${k.padEnd(9)} 2023: ${show(f23).padStart(14)}   2024: ${show(f24).padStart(14)}`);
}

console.log(`\n2. Finishing order, ${RUNS} races`);
const grid = bahrain2024Actual.toSorted((a, b) => a.grid - b.grid);
const forecast = monteCarlo(bahrain2024, RUNS, 1);
// The real race had no retirements and no safety car.
const clean: Scenario = { ...bahrain2024, params: { ...bahrain2024.params, retirementPerLap: 0 } };
const cleanForecast = monteCarlo(clean, RUNS, 1);
for (const [name, order] of [["starting grid (baseline)", grid], ["simulator", forecast], ["simulator, no retirements", cleanForecast]] as const) {
  console.log(`   ${name.padEnd(26)} Spearman ${spearman(order).toFixed(3)}   mean error ${orderMae(order).toFixed(2)} places`);
}

console.log("\n3. Race without retirements against the real one");
const lead = actual.get("VER")!;
const gaps = new Map<string, number[]>(), pos = new Map<string, number[]>();
const winnerTimes: number[] = [], swaps: number[] = [];
/** Order changes between consecutive laps where neither car was in the pits. */
function countSwaps(rows: { driver: string; lap: number; cum: number; pits: boolean }[]): number {
  const byLap = Map.groupBy(rows, (r) => r.lap);
  let n = 0;
  for (const [lap, now] of byLap) {
    const before = new Map(byLap.get(lap - 1)?.map((r) => [r.driver, r]));
    const cars = now.filter((r) => !r.pits && before.has(r.driver)).map((r) => ({ a: before.get(r.driver)!.cum, b: r.cum }));
    for (let i = 0; i < cars.length; i++) for (let j = 0; j < i; j++) if ((cars[i]!.a - cars[j]!.a) * (cars[i]!.b - cars[j]!.b) < 0) n++;
  }
  return n;
}
for (let seed = 1; seed <= RUNS; seed++) {
  const { classification } = simulateRace(clean, seed);
  const ver = classification.find((c) => c.driver === "VER")!;
  winnerTimes.push(classification[0]!.totalTime);
  for (const c of classification) {
    pos.set(c.driver, [...(pos.get(c.driver) ?? []), c.position]);
    // Compare at the last lap the car completed in reality, so lapped cars count too.
    const lap = Math.min(actual.get(c.driver)!.laps, c.lapsCompleted, ver.lapsCompleted) - 1;
    gaps.set(c.driver, [...(gaps.get(c.driver) ?? []), c.laps[lap]!.cum - ver.laps[lap]!.cum]);
  }
  swaps.push(countSwaps(classification.flatMap((c) => c.laps.map((l, i) => ({ driver: c.driver, lap: l.lap, cum: l.cum, pits: l.pitted || !!c.laps[i - 1]?.pitted })))));
}
const real = loadLaps("2024-race");
const cumOf = (d: string, lap: number) => real.find((r) => r.driver === d && r.lap === lap)!.cum;
const errors: number[] = [];
let covered = 0;
console.log("   driver  finish  sim 10-90%   gap to VER  sim median");
for (const a of bahrain2024Actual.toSorted((x, y) => x.position - y.position)) {
  const p = pos.get(a.driver)!, realGap = cumOf(a.driver, a.laps) - cumOf("VER", a.laps), simGap = quantile(gaps.get(a.driver)!, 0.5);
  const [lo, hi] = [quantile(p, 0.1), quantile(p, 0.9)];
  if (a.position >= lo && a.position <= hi) covered++;
  if (a.driver !== "VER") errors.push(simGap - realGap);
  console.log(`   ${a.driver}     ${String(a.position).padStart(4)}  ${`${lo}-${hi}`.padStart(9)}  ${realGap.toFixed(1).padStart(10)}  ${simGap.toFixed(1).padStart(10)}`);
}
console.log(`   finish inside the 10-90% range: ${covered}/20 (80% expected)`);
console.log(`   gap to VER: mean absolute error ${mean(errors.map(Math.abs)).toFixed(1)} s, mean error ${mean(errors).toFixed(1)} s`);
console.log(`   on-track order changes: real ${countSwaps(real.map((r) => ({ ...r, pits: r.inLap || r.outLap })))}, sim mean ${mean(swaps).toFixed(0)}`);
console.log(`   winner's race time: real ${lead.time.toFixed(0)} s, sim mean ${mean(winnerTimes).toFixed(0)} s (${(mean(winnerTimes) - lead.time).toFixed(0)} s off)`);
