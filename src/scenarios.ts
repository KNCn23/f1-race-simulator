import race from "../data/bahrain-2024.json" with { type: "json" };
import params from "../data/bahrain-params.json" with { type: "json" };
import { parseStrategy } from "./strategy.ts";
import type { ModelParams, Scenario } from "./types.ts";

export const bahrain2024: Scenario = {
  name: race.name,
  laps: race.laps,
  params: params as ModelParams,
  reactWindow: 10,
  entries: race.drivers.map((d) => ({
    driver: d.driver, team: d.team, grid: d.grid, paceOffset: d.qualifyingGap, strategy: parseStrategy(d.strategy),
  })),
};

/** What really happened, for validation only. */
export const bahrain2024Actual = race.drivers.map((d) => ({ driver: d.driver, grid: d.grid, ...d.actual }));
