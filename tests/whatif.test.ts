import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { loadLaps } from "../scripts/raw.ts";
import { bahrain2024, bahrain2024Actual, bahrain2024Laps } from "../src/scenarios.ts";
import { simulateRace } from "../src/simulate.ts";
import { formatStrategy, parseStrategy } from "../src/strategy.ts";
import { replay, shiftStop, toLapRows, whatIf } from "../src/whatif.ts";
import { entry, quietParams, scenario } from "./helpers.ts";

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not close to ${b}`);
const clean = { ...bahrain2024, params: { ...bahrain2024.params, retirementPerLap: 0 } };

test("replaying the strategy really used gives back the race, for every driver", () => {
  for (const seed of [1, 2, 3]) {
    const race = simulateRace(clean, seed);
    const rows = toLapRows(race);
    for (const e of clean.entries) {
      const c = race.classification.find((x) => x.driver === e.driver)!;
      const r = replay(rows, clean.laps, clean.params, e.driver, e.strategy, e.strategy, seed);
      r.cums.forEach((cum, i) => near(cum, c.laps[i]!.cum));
      assert.equal(r.position, c.position);
    }
  }
});

test("the committed lap data equals the raw OpenF1 data", { skip: !existsSync(new URL("../data/raw/2024-race-laps.json", import.meta.url)) && "raw data not downloaded" }, () => {
  const byKey = (rows: ReturnType<typeof bahrain2024Laps>) => rows.toSorted((a, b) => a.driver.localeCompare(b.driver) || a.lap - b.lap);
  assert.deepEqual(byKey(bahrain2024Laps()), byKey(loadLaps("2024-race")));
});

test("the same holds for the real 2024 race", () => {
  const rows = bahrain2024Laps();
  for (const { driver, position, time } of bahrain2024Actual) {
    const s = bahrain2024.entries.find((e) => e.driver === driver)!.strategy;
    const r = replay(rows, 57, bahrain2024.params, driver, s, s, 1);
    assert.equal(r.position, position, driver);
    near(r.total, time, 1e-3);
  }
});

test("without traffic the replay equals running the alternative race", () => {
  const params = quietParams();
  const run = (s: string) => simulateRace(scenario([entry("AAA", 1, 0, s)], params), 1);
  const [real, alt] = [parseStrategy("S-H-H@14,33"), parseStrategy("S-H-S@20,35")];
  const base = run(formatStrategy(real));
  const other = run(formatStrategy(alt)).classification[0]!;
  // Wear and method error are random with mean zero, so the mean has to agree within its standard error.
  const totals = Array.from({ length: 2000 }, (_, i) => replay(toLapRows(base), 57, params, "AAA", real, alt, i).total);
  const mean = totals.reduce((a, b) => a + b, 0) / totals.length;
  const stdErr = Math.sqrt(totals.reduce((a, b) => a + (b - mean) ** 2, 0)) / totals.length;
  assert.ok(stdErr < 0.3);
  near(mean, other.totalTime, 4 * stdErr);
});

test("undercut: stopping earlier can beat a car that cannot be passed on track", () => {
  const params = quietParams();
  params.traffic.passIntercept = -1e6;
  const race = simulateRace(scenario([entry("AAA", 1, 0, "S-H@20"), entry("BBB", 2, 0, "S-H@20")], params), 1);
  assert.equal(race.classification[1]!.driver, "BBB");
  const real = parseStrategy("S-H@20");
  const w = whatIf(toLapRows(race), 57, params, "BBB", real, shiftStop(real, 1, -3), 200, 1);
  assert.ok(w.betterRate > 0.9, `gained the place in ${w.betterRate}`);
});

test("results are reproducible and probabilities add up", () => {
  const rows = toLapRows(simulateRace(clean, 9));
  const s = clean.entries.find((e) => e.driver === "NOR")!.strategy;
  const run = () => whatIf(rows, 57, clean.params, "NOR", s, shiftStop(s, 1, -2), 100, 1);
  assert.deepEqual(run(), run());
  near([...run().positions.values()].reduce((a, b) => a + b, 0), 1);
});

test("shiftStop moves one stop and rejects a missing one", () => {
  const s = parseStrategy("S3-H-H@12,33");
  assert.equal(formatStrategy(shiftStop(s, 2, -2)), "S3-H-H@12,31");
  assert.throws(() => shiftStop(s, 3, 1), /no stop 3/);
});
