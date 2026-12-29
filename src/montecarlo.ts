import { simulateRace } from "./simulate.ts";
import type { Scenario, Strategy } from "./types.ts";

export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

export interface DriverStats {
  driver: string;
  grid: number;
  meanPosition: number;
  winRate: number;
  podiumRate: number;
  pointsRate: number;
  retirementRate: number;
  meanPoints: number;
}

export function monteCarlo(scenario: Scenario, runs: number, firstSeed: number): DriverStats[] {
  const stats = new Map(scenario.entries.map((e): [string, DriverStats] => [e.driver, {
    driver: e.driver, grid: e.grid, meanPosition: 0, winRate: 0, podiumRate: 0, pointsRate: 0, retirementRate: 0, meanPoints: 0,
  }]));
  for (let r = 0; r < runs; r++) {
    for (const c of simulateRace(scenario, firstSeed + r).classification) {
      const s = stats.get(c.driver)!;
      s.meanPosition += c.position / runs;
      if (c.retired) { s.retirementRate += 1 / runs; continue; }
      if (c.position === 1) s.winRate += 1 / runs;
      if (c.position <= 3) s.podiumRate += 1 / runs;
      if (c.position <= 10) s.pointsRate += 1 / runs;
      s.meanPoints += (POINTS[c.position - 1] ?? 0) / runs;
    }
  }
  return [...stats.values()].sort((a, b) => a.meanPosition - b.meanPosition);
}

export interface StrategyStats {
  strategy: Strategy;
  meanPosition: number;
  meanPoints: number;
  retirementRate: number;
  /** Position difference to the first strategy over the same seeds; negative = better. */
  deltaPosition: number;
  deltaStdErr: number;
}

/** Runs one driver on each strategy against the same rivals and the same random events. */
export function compareStrategies(scenario: Scenario, driver: string, strategies: Strategy[], runs: number, firstSeed: number): StrategyStats[] {
  if (!scenario.entries.some((e) => e.driver === driver)) throw new Error(`unknown driver "${driver}"`);
  const positions: number[][] = [];
  return strategies.map((strategy, k) => {
    const variant: Scenario = { ...scenario, entries: scenario.entries.map((e) => (e.driver === driver ? { ...e, strategy } : e)) };
    let points = 0, retired = 0;
    const pos = Array.from({ length: runs }, (_, r) => {
      const c = simulateRace(variant, firstSeed + r).classification.find((x) => x.driver === driver)!;
      if (c.retired) retired++;
      else points += POINTS[c.position - 1] ?? 0;
      return c.position;
    });
    positions[k] = pos;
    const diff = pos.map((x, r) => x - positions[0]![r]!);
    const mean = diff.reduce((a, b) => a + b, 0) / runs;
    const variance = diff.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, runs - 1);
    return {
      strategy, meanPosition: pos.reduce((a, b) => a + b, 0) / runs, meanPoints: points / runs,
      retirementRate: retired / runs, deltaPosition: mean, deltaStdErr: Math.sqrt(variance / runs),
    };
  });
}
