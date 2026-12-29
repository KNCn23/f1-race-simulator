import race from "../data/bahrain-2024.json" with { type: "json" };
import lapTimes from "../data/bahrain-2024-laps.json" with { type: "json" };
import params from "../data/bahrain-params.json" with { type: "json" };
import { type LapRow, withGaps } from "./laps.ts";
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

/** Every lap of the real race; tyres follow from the stops really made. */
export function bahrain2024Laps(): LapRow[] {
  return withGaps(bahrain2024.entries.flatMap(({ driver, strategy }) => {
    let cum = 0;
    let tyre = { ...strategy.start };
    return (lapTimes as Record<string, number[]>)[driver]!.map((time, i) => {
      const lap = i + 1;
      const stop = strategy.stops.find((s) => s.lap === lap);
      const row = {
        driver, lap, time, cum: (cum += time), compound: tyre.compound, age: tyre.age,
        inLap: !!stop, outLap: strategy.stops.some((s) => s.lap === lap - 1),
      };
      tyre = stop ? { compound: stop.compound, age: stop.age } : { ...tyre, age: tyre.age + 1 };
      return row;
    });
  }));
}
