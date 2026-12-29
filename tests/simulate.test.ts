import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cleanLap } from "../src/model.ts";
import { bahrain2024 } from "../src/scenarios.ts";
import { simulateRace } from "../src/simulate.ts";
import type { CarResult, RaceResult } from "../src/types.ts";
import { entry, quietParams, scenario } from "./helpers.ts";

const car = (r: RaceResult, d: string): CarResult => r.classification.find((c) => c.driver === d)!;
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not close to ${b}`);

describe("reproducibility", () => {
  test("the same seed gives the same race, a different seed another one", () => {
    assert.deepEqual(simulateRace(bahrain2024, 7), simulateRace(bahrain2024, 7));
    assert.notDeepEqual(simulateRace(bahrain2024, 7).classification, simulateRace(bahrain2024, 8).classification);
  });
  test("simulating does not modify the scenario", () => {
    const before = structuredClone(bahrain2024);
    simulateRace(bahrain2024, 3);
    assert.deepEqual(bahrain2024, before);
  });
  test("changing one strategy leaves the retirements of all cars unchanged", () => {
    const params = { ...bahrain2024.params, retirementPerLap: 0.01 };
    const entries = bahrain2024.entries.map((e) => (e.driver === "NOR" ? { ...entry("NOR", e.grid, e.paceOffset, "S-H@25"), team: e.team } : e));
    const early = (s: typeof bahrain2024) => simulateRace(s, 5).events.filter((e) => e.type === "RETIREMENT" && e.lap < 50);
    assert.ok(early({ ...bahrain2024, params }).length > 0);
    assert.deepEqual(early({ ...bahrain2024, params }), early({ ...bahrain2024, params, entries }));
  });
});

describe("tyres, fuel and pit stops", () => {
  const p = quietParams();
  const solo = (strategy: string) => car(simulateRace(scenario([entry("AAA", 1, 0, strategy)]), 1), "AAA").laps;

  test("wear slows the car once the fuel effect is removed", () => {
    const laps = solo("S-H@30");
    const corrected = (lap: number) => laps[lap - 1]!.time - p.fuelPerLap * (57 - lap);
    for (let lap = 3; lap <= 29; lap++) assert.ok(corrected(lap) > corrected(lap - 1), `lap ${lap}`);
    near(corrected(10) - corrected(9), p.tyres.SOFT.degradation);
  });
  test("past the tyre's life the loss per lap grows", () => {
    const laps = solo("H-S@45");
    const step = (lap: number) => laps[lap - 1]!.time - laps[lap - 2]!.time;
    assert.ok(step(40) > step(35) && step(35) > step(20));
  });
  test("burning fuel makes the car faster", () => {
    const params = quietParams();
    for (const t of Object.values(params.tyres)) t.degradation = 0;
    const laps = car(simulateRace(scenario([entry("AAA", 1, 0, "H-S@20")], params), 1), "AAA").laps;
    near(laps[4]!.time - laps[5]!.time, params.fuelPerLap);
  });
  test("a stop costs the pit loss and resets the tyre", () => {
    const a = solo("S-H@20"), b = solo("S-H@21");
    near(a[19]!.time - b[19]!.time, p.pit.inLapLoss);
    assert.equal(a[19]!.pitted, true);
    assert.equal(a[20]!.age, 0);
    assert.equal(a[20]!.compound, "HARD");
    near(a[20]!.time - a[21]!.time, p.pit.outLapLoss - p.tyres.HARD.degradation + p.fuelPerLap);
    assert.ok(a[21]!.time < a[18]!.time, "fresh tyres are faster than the worn ones");
  });
  test("a lone car matches the closed-form race time", () => {
    // Same stint formula as f1-pit-strategy-optimizer: L*base + deg*L(L-1)/2.
    const stint = (c: "SOFT" | "HARD", L: number) => L * (p.baseLap + p.tyres[c].offset) + (p.tyres[c].degradation * L * (L - 1)) / 2;
    const expected = stint("SOFT", 17) + stint("HARD", 20) + stint("SOFT", 20) + (p.fuelPerLap * 57 * 56) / 2
      + 2 * (p.pit.inLapLoss + p.pit.outLapLoss) + p.start.loss;
    near(solo("S-H-S@17,37").at(-1)!.cum, expected);
  });
});

describe("traffic", () => {
  const duel = (paceGain: number, seed: number, tweak = (_: ReturnType<typeof quietParams>) => {}) => {
    const params = quietParams();
    tweak(params);
    return simulateRace(scenario([entry("SLO", 1, paceGain), entry("FAS", 2, 0)], params), seed);
  };
  const lapOfPass = (r: RaceResult) => car(r, "FAS").laps.find((l) => l.position === 1)?.lap ?? 58;
  const meanLap = (gain: number) => Array.from({ length: 200 }, (_, s) => lapOfPass(duel(gain, s))).reduce((a, b) => a + b, 0) / 200;

  test("a bigger pace advantage gets past sooner", () => {
    const [small, medium, large] = [meanLap(0.3), meanLap(0.8), meanLap(2)];
    assert.ok(large < medium && medium < small, `${large} < ${medium} < ${small}`);
  });
  test("a faster car that cannot pass is held up", () => {
    const r = duel(1, 1, (p) => { p.traffic.passIntercept = -1e6; });
    assert.equal(r.overtakes, 0);
    const [slow, fast] = [car(r, "SLO"), car(r, "FAS")];
    for (let i = 0; i < 19; i++) assert.equal(slow.laps[i]!.position, 1); // both stop on lap 20
    near(fast.laps[15]!.cum - slow.laps[15]!.cum, quietParams().traffic.minGap);
  });
  test("an undercut works: the pits are the way past a car that blocks the track", () => {
    const params = quietParams();
    params.traffic.passIntercept = -1e6;
    const r = simulateRace(scenario([entry("SLO", 1, 0, "S-H@24"), entry("FAS", 2, 0, "S-H@20")], params), 1);
    assert.equal(r.classification[0]!.driver, "FAS");
  });
});

describe("safety car and retirements", () => {
  const races = Array.from({ length: 400 }, (_, seed) => simulateRace(bahrain2024, seed));

  test("a safety car closes up the field", () => {
    const params = quietParams();
    params.neutralisation = { ...params.neutralisation, scProb: 1, vscProb: 0, scLaps: [5, 5] };
    params.retirementPerLap = 0.01;
    const s = scenario([entry("AAA", 1, 0, "S-H@50"), entry("BBB", 2, 1.5, "S-H@50"), entry("CCC", 3, 3, "S-H@50"), entry("DDD", 4, 3.2, "S-H@50")], params);
    let checked = 0;
    for (let seed = 0; seed < 200; seed++) {
      const r = simulateRace(s, seed);
      const start = r.trackStatus.indexOf("SC"); // 0-based index of the first SC lap
      if (start < 10 || start > 40) continue;
      const spread = (i: number) => {
        const cums = r.classification.filter((c) => c.laps[start + 5]).map((c) => c.laps[i]!.cum);
        return Math.max(...cums) - Math.min(...cums);
      };
      if (r.classification.filter((c) => c.laps[start + 5]).length < 2) continue;
      assert.ok(spread(start + 4) < spread(start - 1) / 2 || spread(start + 4) < 3, `seed ${seed}`);
      checked++;
    }
    assert.ok(checked > 20, `only ${checked} races checked`);
  });
  test("no car passes another on track while the race is neutralised", () => {
    let checked = 0;
    for (const r of races) {
      for (let i = 1; i < r.trackStatus.length; i++) {
        if (r.trackStatus[i] === "GREEN") continue;
        const onTrack = r.classification.filter((c) => c.laps[i] && !c.laps[i]!.pitted && !c.laps[i - 1]!.pitted);
        const before = onTrack.toSorted((a, b) => a.laps[i - 1]!.position - b.laps[i - 1]!.position).map((c) => c.driver);
        const after = onTrack.toSorted((a, b) => a.laps[i]!.position - b.laps[i]!.position).map((c) => c.driver);
        assert.deepEqual(after, before, `seed ${r.seed}, lap ${i + 1}`);
        checked++;
      }
    }
    assert.ok(checked > 100);
  });
  test("stopping under the safety car never gains a place on a car that stayed out", () => {
    for (const r of races) {
      for (let i = 1; i < r.trackStatus.length; i++) {
        if (r.trackStatus[i] !== "SC") continue;
        const cars = r.classification.filter((c) => c.laps[i]);
        const visitors = cars.filter((c) => c.laps[i]!.pitted || c.laps[i - 1]!.pitted);
        const others = cars.filter((c) => !visitors.includes(c));
        for (const v of visitors) for (const o of others) {
          if (o.laps[i - 1]!.cum < v.laps[i - 1]!.cum) assert.ok(o.laps[i]!.cum < v.laps[i]!.cum, `seed ${r.seed} lap ${i + 1}: ${v.driver} passed ${o.driver}`);
        }
      }
    }
  });
  test("a stop is cheaper under a neutralisation, and a nearby stop is brought forward", () => {
    const params = quietParams();
    params.neutralisation = { ...params.neutralisation, scProb: 0, vscProb: 1, vscLaps: [2, 2] };
    params.retirementPerLap = 0.004;
    const s = { ...scenario([entry("AAA", 1, 0, "S-H@30"), entry("BBB", 2, 3, "S-H@30")], params), reactWindow: 10 };
    let moved = 0;
    for (let seed = 0; seed < 300; seed++) {
      const r = simulateRace(s, seed);
      const first = r.trackStatus.indexOf("VSC") + 1;
      const a = car(r, "AAA");
      if (first < 20 || first > 29 || a.lapsCompleted <= first + 2) continue;
      assert.equal(a.laps.find((l) => l.pitted)!.lap, first);
      // The out-lap is still under the VSC: slower lap, but only part of the green-flag pit loss.
      const pace = cleanLap(params, 0, "HARD", 0, 57 - (first + 1));
      near(a.laps[first]!.time, pace * params.neutralisation.vscLapFactor + params.pit.outLapLoss * params.pit.neutralisedFactor);
      assert.ok(params.pit.neutralisedFactor < 1);
      moved++;
    }
    assert.ok(moved > 5, `only ${moved} cases`);
  });
  test("retirements happen at the configured rate", () => {
    const dnf = races.flatMap((r) => r.classification).filter((c) => c.retired).length / (races.length * 20);
    const expected = 1 - (1 - bahrain2024.params.retirementPerLap) ** 57;
    assert.ok(Math.abs(dnf - expected) < 0.02, `${dnf} vs ${expected}`);
  });
  test("every classification is consistent", () => {
    for (const r of races) {
      assert.deepEqual(r.classification.map((c) => c.position), Array.from({ length: 20 }, (_, i) => i + 1));
      const flag = r.classification[0]!;
      assert.equal(flag.lapsCompleted, 57);
      r.classification.forEach((c, i) => {
        let cum = 0;
        for (const l of c.laps) { assert.ok(l.time > 80); cum += l.time; near(cum, l.cum); }
        if (c.retired) return;
        assert.ok(c.totalTime >= flag.totalTime);
        const prev = r.classification[i - 1];
        if (prev) assert.ok(prev.lapsCompleted > c.lapsCompleted || prev.totalTime <= c.totalTime);
        assert.ok((c.laps.at(-2)?.cum ?? 0) < flag.totalTime, "no car drives on after taking the flag");
      });
      const dnfs = r.classification.filter((c) => c.retired).map((c) => c.driver).sort();
      assert.deepEqual(r.events.filter((e) => e.type === "RETIREMENT").map((e) => e.driver!).sort(), dnfs);
    }
  });
});
