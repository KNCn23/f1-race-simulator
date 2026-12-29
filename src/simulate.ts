import { cleanLap, passProbability } from "./model.ts";
import { normal, Stream, uniform } from "./rng.ts";
import { validateStrategy } from "./strategy.ts";
import type { CarResult, Compound, Entry, LapRecord, RaceEvent, RaceResult, Scenario, Stop, TrackStatus } from "./types.ts";

interface Car {
  id: number;
  entry: Entry;
  form: number;
  compound: Compound;
  age: number;
  stops: Stop[];
  onOutLap: boolean;
  /** Pit loss multiplier fixed when the car enters the pits. */
  pitFactor: number;
  cum: number;
  retired: boolean;
  laps: LapRecord[];
  // Scratch values for the lap being simulated:
  pace: number;
  finish: number;
  inLoss: number;
  outLoss: number;
  inPits: boolean;
}

export function simulateRace(scenario: Scenario, seed: number): RaceResult {
  const { params: p, laps: raceLaps } = scenario;
  if (!Number.isSafeInteger(seed)) throw new Error("seed must be an integer");
  for (const e of scenario.entries) validateStrategy(e.strategy, raceLaps);

  // Car ids follow the entry list, so a car keeps its random draws whatever strategy it runs.
  const cars: Car[] = scenario.entries.map((entry, id) => ({
    id, entry,
    form: p.formSd * normal(seed, Stream.form, id, 0),
    compound: entry.strategy.start.compound,
    age: entry.strategy.start.age,
    stops: [...entry.strategy.stops],
    onOutLap: false, pitFactor: 1, cum: 0, retired: false, laps: [],
    pace: 0, finish: 0, inLoss: 0, outLoss: 0, inPits: false,
  }));

  const events: RaceEvent[] = [];
  const trackStatus: TrackStatus[] = [];
  let overtakes = 0;
  let status: TrackStatus = "GREEN";
  let statusEnds = 0; // last lap of the current neutralisation
  let running = [...cars].sort((a, b) => a.entry.grid - b.entry.grid);

  for (let lap = 1; lap <= raceLaps; lap++) {
    if (status !== "GREEN" && lap > statusEnds) {
      status = "GREEN";
      events.push({ lap, type: "GREEN" });
    }
    trackStatus.push(status);

    // Retirements take effect during the lap; any safety car starts on the next one.
    let next: TrackStatus = "GREEN";
    for (const car of running) {
      if (uniform(seed, Stream.retirement, car.id, lap) >= p.retirementPerLap) continue;
      car.retired = true;
      events.push({ lap, type: "RETIREMENT", driver: car.entry.driver });
      const u = uniform(seed, Stream.neutralisation, car.id, lap);
      if (u < p.neutralisation.scProb) next = "SC";
      else if (u < p.neutralisation.scProb + p.neutralisation.vscProb && next !== "SC") next = "VSC";
    }
    running = running.filter((c) => !c.retired);

    for (const car of running) prepareLap(car, lap);
    if (status === "SC") formQueue();
    else if (lap > 1) overtakes += resolveTraffic(lap);

    running.sort((a, b) => a.finish - b.finish || a.id - b.id);
    running.forEach((car, i) => finishLap(car, lap, i + 1));

    if (next !== "GREEN" && status === "GREEN" && lap < raceLaps) {
      status = next;
      const [min, max] = next === "SC" ? p.neutralisation.scLaps : p.neutralisation.vscLaps;
      statusEnds = lap + min + Math.floor(uniform(seed, Stream.neutralisationLength, 0, lap) * (max - min + 1));
      events.push({ lap: lap + 1, type: next });
    }
  }

  const classification = classify(cars);
  // A lapped car that already took the flag cannot retire on a lap it never drove.
  const out = new Set(classification.filter((c) => c.retired).map((c) => c.driver));
  return {
    scenario: scenario.name, seed, classification, trackStatus, overtakes,
    events: events.filter((e) => e.type !== "RETIREMENT" || out.has(e.driver!)),
  };

  /** Sets pace and finish as if the car had the track to itself. */
  function prepareLap(car: Car, lap: number): void {
    const { neutralisation: n } = p;
    const due = car.stops[0];
    if (due && status !== "GREEN" && due.lap > lap && due.lap - lap <= scenario.reactWindow && lap < raceLaps) {
      car.stops[0] = { ...due, lap };
    }
    const pitting = car.stops[0]?.lap === lap;
    car.inPits = pitting || car.onOutLap;
    car.pace = cleanLap(p, car.entry.paceOffset + car.form, car.compound, car.age, raceLaps - lap);

    let time = car.pace + p.lapNoiseSd * normal(seed, Stream.lapNoise, car.id, lap);
    if (status === "VSC") time *= n.vscLapFactor;
    if (lap === 1) {
      // perGridSlot was measured on real lap-1 gaps, which already contain the pace differences.
      time += p.start.loss - car.entry.paceOffset - car.form + p.start.perGridSlot * (car.entry.grid - 1) + p.start.noiseSd * normal(seed, Stream.start, car.id, lap);
    }
    car.outLoss = car.onOutLap ? p.pit.outLapLoss * car.pitFactor : 0;
    car.inLoss = 0;
    if (pitting) {
      car.pitFactor = status === "GREEN" ? 1 : p.pit.neutralisedFactor;
      car.inLoss = p.pit.inLapLoss * car.pitFactor + p.pit.noiseSd * normal(seed, Stream.pitNoise, car.id, lap);
      if (uniform(seed, Stream.slowStop, car.id, lap) < p.pit.slowProb) {
        car.inLoss += p.pit.slowMax * uniform(seed, Stream.slowStopSize, car.id, lap);
      }
    }
    car.finish = car.cum + time + car.outLoss + car.inLoss;
  }

  /**
   * Safety car: everybody joins one queue behind the leader. Cars leaving the
   * pits join it where they rejoin; cars entering the pits drop out of it at the end of the lap.
   */
  function formQueue(): void {
    const n = p.neutralisation;
    const rejoin = (c: Car) => c.cum + c.outLoss;
    let tail = -Infinity;
    for (const car of running.toSorted((a, b) => rejoin(a) - rejoin(b) || a.id - b.id)) {
      const alone = rejoin(car) + car.pace * (tail === -Infinity ? n.scLapFactor : n.catchUpFactor);
      tail = Math.max(alone, tail + n.queueGap);
      car.finish = tail + car.inLoss;
    }
  }

  /**
   * Walks through the field from the front. A car that catches another either
   * passes it or is held up behind it. Cars in the pit lane neither block nor attack.
   */
  function resolveTraffic(lap: number): number {
    const t = p.traffic;
    const placed: Car[] = [];
    let passes = 0;
    for (const car of running) {
      if (car.inPits) continue;
      let i = placed.length;
      const direct = placed[i - 1];
      if (status === "GREEN" && direct && car.cum - direct.cum < t.dirtyAirGap) car.finish += t.dirtyAirLoss;
      while (i > 0) {
        const ahead = placed[i - 1]!;
        const attacking = car.cum - ahead.cum < t.attackGap || car.finish < ahead.finish + t.minGap;
        if (!attacking || status !== "GREEN") break;
        if (uniform(seed, Stream.overtake, car.id, lap, ahead.id + 1) >= passProbability(p, ahead.pace - car.pace)) break;
        passes++;
        i--;
      }
      placed.splice(i, 0, car);
      // Whoever is now behind has to stay behind: the loser of the move pays the time.
      for (let k = Math.max(i, 1); k < placed.length; k++) {
        placed[k]!.finish = Math.max(placed[k]!.finish, placed[k - 1]!.finish + t.minGap);
      }
    }
    return passes;
  }

  function finishLap(car: Car, lap: number, position: number): void {
    const pitted = car.stops[0]?.lap === lap;
    car.laps.push({ lap, time: car.finish - car.cum, cum: car.finish, position, compound: car.compound, age: car.age, pitted });
    car.cum = car.finish;
    car.age++;
    car.onOutLap = pitted;
    if (pitted) {
      const stop = car.stops.shift()!;
      car.compound = stop.compound;
      car.age = stop.age;
    }
  }
}

/** The race ends for everyone at their first crossing of the line after the winner's. */
function classify(cars: Car[]): CarResult[] {
  const finishers = cars.filter((c) => !c.retired);
  const flag = Math.min(...finishers.map((c) => c.cum));
  const results = cars.map((car): CarResult => {
    const last = car.laps.findIndex((l) => l.cum >= flag);
    const retired = last === -1;
    const laps = retired ? car.laps : car.laps.slice(0, last + 1);
    return {
      driver: car.entry.driver, team: car.entry.team, grid: car.entry.grid, position: 0, retired,
      lapsCompleted: laps.length,
      totalTime: laps.at(-1)?.cum ?? 0,
      stops: laps.filter((l) => l.pitted).length,
      laps,
    };
  });
  results.sort((a, b) =>
    Number(a.retired) - Number(b.retired) || b.lapsCompleted - a.lapsCompleted || a.totalTime - b.totalTime || a.grid - b.grid);
  results.forEach((r, i) => (r.position = i + 1));
  return results;
}
