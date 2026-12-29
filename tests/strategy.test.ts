import assert from "node:assert/strict";
import { test } from "node:test";
import { compareStrategies, monteCarlo } from "../src/montecarlo.ts";
import { normal, Stream, uniform } from "../src/rng.ts";
import { bahrain2024 } from "../src/scenarios.ts";
import { formatStrategy, parseStrategy, validateStrategy } from "../src/strategy.ts";

test("strategy notation round-trips", () => {
  for (const s of ["S3-H-H@14,31", "S-H@20", "M2-S1@40"]) assert.equal(formatStrategy(parseStrategy(s)), s);
});

test("malformed or illegal strategies are rejected", () => {
  for (const s of ["", "X-H@10", "S-H", "S-H@10,20", "S-H@ten", "S-H@10@20"]) assert.throws(() => parseStrategy(s), /invalid strategy/, s);
  assert.throws(() => validateStrategy(parseStrategy("H-H@20"), 57), /two different compounds/);
  assert.throws(() => validateStrategy(parseStrategy("S-H-S@30,20"), 57), /pit laps/);
  assert.throws(() => validateStrategy(parseStrategy("S-H@57"), 57), /pit laps/);
});

test("random draws are uniform, normal and independent between neighbouring keys", () => {
  const n = 20000;
  const u: number[] = [], z: number[] = [];
  for (let i = 0; i < n; i++) { u.push(uniform(i, Stream.overtake, i % 20, i % 57)); z.push(normal(i, Stream.form, i % 20, 0)); }
  const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
  const variance = (x: number[]) => mean(x.map((v) => (v - mean(x)) ** 2));
  assert.ok(Math.abs(mean(u) - 0.5) < 0.01 && Math.abs(variance(u) - 1 / 12) < 0.003);
  assert.ok(Math.abs(mean(z)) < 0.03 && Math.abs(variance(z) - 1) < 0.05);
  const lag = mean(u.slice(1).map((v, i) => (v - 0.5) * (u[i]! - 0.5))) * 12;
  assert.ok(Math.abs(lag) < 0.03, `correlation ${lag}`);
});

test("Monte Carlo probabilities add up", () => {
  const stats = monteCarlo(bahrain2024, 200, 1);
  const sum = (f: (s: (typeof stats)[number]) => number) => stats.reduce((a, s) => a + f(s), 0);
  assert.ok(Math.abs(sum((s) => s.winRate) - 1) < 1e-9);
  assert.ok(Math.abs(sum((s) => s.podiumRate) - 3) < 1e-9);
  assert.ok(Math.abs(sum((s) => s.meanPosition) - 210) < 1e-6);
});

test("strategy comparison is paired", () => {
  const good = parseStrategy("S3-H-H@14,35"), poor = parseStrategy("S3-H-H@2,4");
  const [a, same, worse] = compareStrategies(bahrain2024, "NOR", [good, good, poor], 200, 1);
  assert.equal(same!.deltaPosition, 0);
  assert.equal(same!.meanPosition, a!.meanPosition);
  assert.ok(worse!.deltaPosition > 2, `delta ${worse!.deltaPosition}`);
  assert.throws(() => compareStrategies(bahrain2024, "XXX", [good], 1, 1), /unknown driver/);
});
