/**
 * "What if?" on a real race. One driver's race is replayed with a different
 * strategy. Rivals keep the lap times they really drove, except that a rival who
 * fails to pass the replayed car is held up behind it.
 *
 * The model only supplies differences (tyre age, pit laps, traffic). Whatever it
 * cannot explain about a real lap is kept as a residual, so replaying the
 * strategy that was really used gives back the real race exactly.
 */
import { cleanLap, passProbability } from "./model.ts";
import { type LapRow, withGaps } from "./laps.ts";
import { normal, Stream, uniform } from "./rng.ts";
import { validateStrategy } from "./strategy.ts";
import type { Compound, ModelParams, RaceResult, Strategy } from "./types.ts";

/** Uncertainty of tyre wear between races (s/lap); 2023 and 2024 differ by 0.004 to 0.010. */
const DEGRADATION_SD = 0.01;
/** The same for the time lost in dirty air: 0.367 in 2023, 0.234 in 2024. */
const DIRTY_AIR_SD = 0.1;
/**
 * Error of the replay method itself (s per changed lap, random): it cannot know
 * how the rest of the field would have shuffled. Measured on simulated races, where
 * the alternative race can be run (seeds 101-125; scripts/validate.ts checks seeds 1-25).
 */
const REPLAY_ERROR_SD = 0.4;
/** A lap that starts and ends this close behind a rival counts as held up (s). */
const HELD_UP_GAP = 0.5;

export interface Replay { total: number; position: number; cums: number[] }

export interface WhatIf {
  driver: string;
  strategy: Strategy;
  realTime: number;
  realPosition: number;
  /** Seconds gained over the real race (positive = faster) in each run, sorted. */
  gains: number[];
  /** Median gain from tyres and stops alone, as if nobody were in the way. */
  clearTrackGain: number;
  meanPosition: number;
  /** Share of runs finishing in each position. */
  positions: Map<number, number>;
  /** Race time after each lap over all runs. */
  trace: { p10: number; p50: number; p90: number }[];
  betterRate: number;
  worseRate: number;
}

/** Lookups that are the same for every run over one race. */
interface RaceIndex { byDriver: Map<string, LapRow[]>; byLap: Map<string, Map<number, LapRow>>; stuck: Set<LapRow> }
const indexes = new WeakMap<LapRow[], RaceIndex>();

function indexOf(race: LapRow[]): RaceIndex {
  let index = indexes.get(race);
  if (!index) {
    const byDriver = Map.groupBy(race, (r) => r.driver);
    const sameLap = Map.groupBy(race, (r) => r.lap);
    index = {
      byDriver,
      byLap: new Map([...byDriver].map(([d, rows]) => [d, new Map(rows.map((r) => [r.lap, r]))])),
      stuck: new Set(race.filter((r) => sameLap.get(r.lap)!.some((o) => o.cum < r.cum && r.cum - o.cum < HELD_UP_GAP))),
    };
    indexes.set(race, index);
  }
  return index;
}

const median = (xs: number[]) => xs.toSorted((a, b) => a - b)[xs.length >> 1]!;

export function replay(race: LapRow[], raceLaps: number, base: ModelParams, driver: string, real: Strategy, alt: Strategy, seed: number, traffic = true): Replay {
  const wear = structuredClone(base.tyres);
  (Object.keys(wear) as Compound[]).forEach((c, i) => {
    wear[c].degradation = Math.max(0, wear[c].degradation + DEGRADATION_SD * normal(seed, Stream.degradation, i, 0));
  });
  const dirtyAirLoss = Math.max(0, base.traffic.dirtyAirLoss + DIRTY_AIR_SD * normal(seed, Stream.degradation, 3, 0));
  const p: ModelParams = { ...base, tyres: wear, traffic: { ...base.traffic, dirtyAirLoss } };
  const { byDriver, byLap, stuck } = indexOf(race);
  const own = byDriver.get(driver);
  if (!own) throw new Error(`no laps for driver "${driver}"`);
  if (own.some((r, i) => r.lap !== i + 1)) throw new Error(`incomplete lap data for ${driver}`);

  const model = (r: { compound: string; age: number; lap: number }, level: number) =>
    cleanLap(p, level, r.compound as Compound, r.age, raceLaps - r.lap);
  const dirty = (gap: number) => (gap < p.traffic.dirtyAirGap ? p.traffic.dirtyAirLoss : 0);
  /** Pace of each driver relative to the reference car, from normal laps only. */
  const levels = new Map<string, number>();
  const level = (d: string): number => {
    let value = levels.get(d);
    if (value === undefined) {
      const normalLaps = byDriver.get(d)!.filter((r) => r.lap > 1 && !r.inLap && !r.outLap);
      value = normalLaps.length ? median(normalLaps.map((r) => r.time - model(r, 0) - dirty(r.gapAhead))) : 0;
      levels.set(d, value);
    }
    return value;
  };
  const pace = level(driver);

  /** Time lost on a lap because a rival was in the way. It is only lost again if the replay blocks the car again. */
  const heldUp = (r: LapRow) => {
    if (r.lap === 1 || r.inLap || r.outLap || r.gapAhead >= p.traffic.dirtyAirGap) return 0;
    if (!stuck.has(r)) return 0;
    return Math.max(0, r.time - model(r, level(r.driver)) - dirty(r.gapAhead));
  };

  // Split the unexplained part of each lap: stops keep theirs when they move, laps keep theirs in place.
  const lapResidual = own.map(() => 0);
  const stopResidual = real.stops.map(() => ({ in: 0, out: 0 }));
  own.forEach((r, i) => {
    const rest = r.time - model(r, pace) - dirty(r.gapAhead);
    const stopIn = real.stops.findIndex((s) => s.lap === r.lap);
    const stopOut = real.stops.findIndex((s) => s.lap === r.lap - 1);
    const pit = (stopIn >= 0 ? p.pit.inLapLoss : 0) + (stopOut >= 0 ? p.pit.outLapLoss : 0);
    if (stopIn >= 0) stopResidual[stopIn]!.in = rest - pit;
    else if (stopOut >= 0) stopResidual[stopOut]!.out = rest - pit;
    else lapResidual[i] = rest - heldUp(r);
  });

  const rivals = [...byLap].filter(([d]) => d !== driver).map(([d, rows], id) => ({ d, id, delay: 0, rows }));
  const cums: number[] = [];
  let tyre = { ...real.start, ...alt.start };
  let prev = 0;
  for (const row of own) {
    const { lap } = row;
    const stopIn = alt.stops.findIndex((s) => s.lap === lap);
    const stopOut = alt.stops.findIndex((s) => s.lap === lap - 1);
    // Nothing has changed yet: this lap is the real one.
    const same = Math.abs(prev - (own[lap - 2]?.cum ?? 0)) < 1e-6 && tyre.compound === row.compound && tyre.age === row.age
      && (stopIn >= 0) === real.stops.some((s) => s.lap === lap);
    let gap = traffic ? Infinity : row.gapAhead;
    if (traffic && lap > 1) {
      for (const { rows, delay } of rivals) {
        const before = rows.get(lap - 1);
        if (before && before.cum + delay < prev) gap = Math.min(gap, prev - before.cum - delay);
      }
    }
    const clean = model({ ...tyre, lap }, pace);
    let cum = prev + clean + dirty(gap) + lapResidual[lap - 1]! + REPLAY_ERROR_SD * normal(seed, Stream.degradation, 4, lap);
    if (stopIn >= 0) cum += p.pit.inLapLoss + (stopResidual[stopIn]?.in ?? 0);
    if (stopOut >= 0) cum += p.pit.outLapLoss + (stopIn >= 0 ? 0 : stopResidual[stopOut]?.out ?? 0);

    if (same) cum = row.cum;
    else if (traffic && stopIn < 0 && stopOut < 0 && lap > 1) {
      const onTrack = rivals.flatMap((rival) => {
        const before = rival.rows.get(lap - 1), now = rival.rows.get(lap);
        if (!before || !now || now.inLap || now.outLap) return [];
        return [{ rival, before, now, start: before.cum + rival.delay, finish: now.cum + rival.delay }];
      });
      const ahead = onTrack.filter((r) => r.start < prev).sort((a, b) => b.start - a.start);
      const realBefore = own[lap - 2]!.cum;
      for (const r of ahead) {
        if (cum >= r.finish + p.traffic.minGap) continue;
        const reallyBehind = realBefore > r.before.cum;
        if (reallyBehind && row.cum < r.now.cum && !row.inLap && !row.outLap) continue; // this pass really happened
        // Following closer than minGap is only accepted where the real car did it.
        if (cum >= r.finish && reallyBehind && row.cum - r.now.cum < p.traffic.minGap) continue;
        const advantage = model(r.now, level(r.rival.d)) - clean;
        if (cum < r.finish && uniform(seed, Stream.overtake, r.rival.id, lap) < passProbability(p, advantage)) continue;
        cum = r.finish + p.traffic.minGap;
        break;
      }
      // The same rule the other way round: rivals do not get past for free either.
      for (const r of onTrack) {
        if (r.start <= prev || r.finish >= cum) continue;
        if (realBefore < r.before.cum && row.cum > r.now.cum && !row.inLap && !row.outLap) continue; // really happened
        const advantage = clean - model(r.now, level(r.rival.d));
        if (uniform(seed, Stream.overtake, r.rival.id, lap, 1) >= passProbability(p, advantage)) {
          r.rival.delay += cum + p.traffic.minGap - r.finish;
        }
      }
    }
    cums.push(cum);
    prev = cum;
    tyre = stopIn >= 0 ? { compound: alt.stops[stopIn]!.compound, age: alt.stops[stopIn]!.age } : { ...tyre, age: tyre.age + 1 };
  }

  const total = cums.at(-1)!;
  const position = 1 + rivals.filter(({ rows, delay }) => {
    const last = Math.max(...rows.keys());
    return last > own.length || (last === own.length && rows.get(last)!.cum + delay < total);
  }).length;
  return { total, position, cums };
}

export function whatIf(race: LapRow[], raceLaps: number, params: ModelParams, driver: string, real: Strategy, alt: Strategy, runs: number, firstSeed: number): WhatIf {
  const own = race.filter((r) => r.driver === driver);
  validateStrategy(alt, own.length);
  const actual = replay(race, raceLaps, params, driver, real, real, firstSeed);
  const gains: number[] = [];
  const clear: number[] = [];
  const positions = new Map<number, number>();
  const cums: number[][] = own.map(() => []);
  for (let i = 0; i < runs; i++) {
    const r = replay(race, raceLaps, params, driver, real, alt, firstSeed + i);
    gains.push(actual.total - r.total);
    r.cums.forEach((c, lap) => cums[lap]!.push(c));
    clear.push(actual.total - replay(race, raceLaps, params, driver, real, alt, firstSeed + i, false).total);
    positions.set(r.position, (positions.get(r.position) ?? 0) + 1 / runs);
  }
  const share = (f: (pos: number) => boolean) => [...positions].reduce((s, [pos, v]) => s + (f(pos) ? v : 0), 0);
  return {
    driver, strategy: alt, realTime: own.at(-1)!.cum, realPosition: actual.position,
    gains: gains.sort((a, b) => a - b), clearTrackGain: median(clear),
    meanPosition: [...positions].reduce((s, [pos, v]) => s + pos * v, 0), positions,
    trace: cums.map((xs) => {
      xs.sort((a, b) => a - b);
      const q = (x: number) => xs[Math.floor(x * (xs.length - 1))]!;
      return { p10: q(0.1), p50: q(0.5), p90: q(0.9) };
    }),
    betterRate: share((x) => x < actual.position), worseRate: share((x) => x > actual.position),
  };
}

/** Moves one stop (1-based) by a number of laps; negative = earlier. */
export function shiftStop(s: Strategy, stop: number, by: number): Strategy {
  if (!s.stops[stop - 1]) throw new Error(`there is no stop ${stop}: the real race had ${s.stops.length}`);
  return { start: s.start, stops: s.stops.map((x, i) => (i === stop - 1 ? { ...x, lap: x.lap + by } : x)) };
}

/** Turns a simulated race into the format of the real lap data, to test the replay where the truth is known. */
export function toLapRows(race: RaceResult): LapRow[] {
  return withGaps(race.classification.flatMap((c) => c.laps.map((l, i) => ({
    driver: c.driver, lap: l.lap, time: l.time, cum: l.cum, compound: l.compound, age: l.age,
    inLap: l.pitted, outLap: !!c.laps[i - 1]?.pitted,
  }))));
}
