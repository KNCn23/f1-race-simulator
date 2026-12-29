import { bahrain2024 } from "../src/scenarios.ts";
import { parseStrategy } from "../src/strategy.ts";
import type { Entry, ModelParams, Scenario } from "../src/types.ts";

/** Real parameters with every random effect switched off. */
export function quietParams(): ModelParams {
  const p = structuredClone(bahrain2024.params);
  p.lapNoiseSd = p.formSd = p.start.noiseSd = p.pit.noiseSd = p.pit.slowProb = p.retirementPerLap = 0;
  return p;
}

export function entry(driver: string, grid: number, paceOffset: number, strategy = "S-H@20"): Entry {
  return { driver, team: "", grid, paceOffset, strategy: parseStrategy(strategy) };
}

export function scenario(entries: Entry[], params = quietParams(), laps = 57): Scenario {
  return { name: "test", laps, entries, params, reactWindow: 0 };
}
