import { parseArgs } from "node:util";
import { compareStrategies, monteCarlo } from "./montecarlo.ts";
import { bahrain2024 } from "./scenarios.ts";
import { simulateRace } from "./simulate.ts";
import { formatStrategy, parseStrategy, validateStrategy } from "./strategy.ts";
import type { RaceResult, Scenario } from "./types.ts";

const HELP = `Usage: node src/cli.ts <command> [options]

Commands
  race         Simulate one race and print the classification
  montecarlo   Simulate many races and print finishing probabilities
  compare      Compare pit strategies for one driver over the same random races

Options
  --seed <n>        Random seed (default 1); the same seed always gives the same race
  --runs <n>        Number of races for montecarlo and compare (default 1000)
  --driver <code>   Driver for compare, e.g. NOR
  --strategy <s>    Strategy for compare, repeatable, e.g. S3-H-H@14,31
                    (soft that is 3 laps old, then hards at the end of laps 14 and 31)
  --lap-chart       race: also print the running order after every lap
  --json            Print the full result as JSON
  --help            Show this text`;

function time(s: number): string {
  const ms = Math.round(s * 1000);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${Math.floor(ms / 3_600_000)}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}.${pad(ms % 1000, 3)}`;
}

function table(header: string[], rows: (string | number)[][]): string {
  const cells = [header, ...rows.map((r) => r.map(String))];
  const width = header.map((_, i) => Math.max(...cells.map((r) => r[i]!.length)));
  const numeric = header.map((_, i) => rows.every((r) => /^[+\-\d]/.test(String(r[i]))));
  const lines = cells.map((r) => r.map((c, i) => (numeric[i] ? c.padStart(width[i]!) : c.padEnd(width[i]!))).join("  ").trimEnd());
  return [lines[0], width.map((w) => "-".repeat(w)).join("  "), ...lines.slice(1)].join("\n");
}

const pct = (x: number) => `${(100 * x).toFixed(1)}%`;

function printRace(scenario: Scenario, r: RaceResult, lapChart: boolean): void {
  console.log(`${r.scenario}: ${scenario.laps} laps, seed ${r.seed}\n`);
  const winner = r.classification[0]!;
  console.log(table(["Pos", "Driver", "Grid", "Laps", "Time/Gap", "Tyres"], r.classification.map((c) => {
    const down = winner.lapsCompleted - c.lapsCompleted;
    const gap = c.retired ? "DNF" : c === winner ? time(c.totalTime) : down ? `+${down} lap${down > 1 ? "s" : ""}` : `+${(c.totalTime - winner.totalTime).toFixed(3)}`;
    const stints = c.laps.filter((l, i) => i === 0 || c.laps[i - 1]!.pitted);
    return [c.position, c.driver, c.grid, c.lapsCompleted, gap, stints.map((l) => `${l.compound[0]}(${l.lap})`).join(" ")];
  })));
  console.log(`\nTyres show the first lap of each stint. On-track passes: ${r.overtakes}`);
  for (const e of r.events) {
    console.log(`Lap ${e.lap}: ${e.type === "RETIREMENT" ? `${e.driver} retires` : { SC: "safety car", VSC: "virtual safety car", GREEN: "green flag" }[e.type]}`);
  }
  if (!lapChart) return;
  console.log("\nRunning order after each lap (* = pits)");
  for (let lap = 1; lap <= scenario.laps; lap++) {
    const order = r.classification.flatMap((c) => c.laps[lap - 1] ? [{ d: c.driver, l: c.laps[lap - 1]! }] : []).sort((a, b) => a.l.position - b.l.position);
    console.log(`${String(lap).padStart(3)} ${r.trackStatus[lap - 1]!.padEnd(5)} ${order.map((o) => o.d + (o.l.pitted ? "*" : " ")).join(" ")}`.trimEnd());
  }
}

function integer(text: string, name: string, min: number): number {
  const n = Number(text);
  if (!/^-?\d+$/.test(text) || !Number.isSafeInteger(n) || n < min) throw new Error(`--${name} must be an integer${min > -Infinity ? ` of at least ${min}` : ""}`);
  return n;
}

function main(): void {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      seed: { type: "string", default: "1" }, runs: { type: "string", default: "1000" },
      driver: { type: "string" }, strategy: { type: "string", multiple: true },
      "lap-chart": { type: "boolean", default: false }, json: { type: "boolean", default: false }, help: { type: "boolean", default: false },
    },
  });
  const [command, ...extra] = positionals;
  if (values.help || !command) return console.log(HELP);
  if (extra.length) throw new Error(`unexpected argument "${extra[0]}"`);
  const scenario = bahrain2024;
  const seed = integer(values.seed, "seed", -Infinity);
  const runs = integer(values.runs, "runs", 1);
  const json = (x: unknown) => console.log(JSON.stringify(x, null, 2));

  if (command === "race") {
    const result = simulateRace(scenario, seed);
    return values.json ? json(result) : printRace(scenario, result, values["lap-chart"]);
  }
  if (command === "montecarlo") {
    const stats = monteCarlo(scenario, runs, seed);
    if (values.json) return json(stats);
    console.log(`${scenario.name}: ${runs} races, seeds ${seed} to ${seed + runs - 1}\n`);
    return console.log(table(["Driver", "Grid", "Mean pos", "Win", "Podium", "Points", "DNF", "Mean pts"], stats.map((s) =>
      [s.driver, s.grid, s.meanPosition.toFixed(2), pct(s.winRate), pct(s.podiumRate), pct(s.pointsRate), pct(s.retirementRate), s.meanPoints.toFixed(2)])));
  }
  if (command === "compare") {
    const driver = values.driver?.toUpperCase();
    if (!driver || !values.strategy) throw new Error("compare needs --driver and at least one --strategy");
    const strategies = values.strategy.map(parseStrategy);
    strategies.forEach((s) => validateStrategy(s, scenario.laps));
    const stats = compareStrategies(scenario, driver, strategies, runs, seed);
    if (values.json) return json(stats);
    console.log(`${driver}, ${scenario.name}: ${runs} paired races per strategy, seeds ${seed} to ${seed + runs - 1}\n`);
    console.log(table(["Strategy", "Mean pos", "Mean pts", "DNF", "vs first (positions)"], stats.map((s, i) =>
      [formatStrategy(s.strategy), s.meanPosition.toFixed(2), s.meanPoints.toFixed(2), pct(s.retirementRate),
        i === 0 ? "reference" : `${s.deltaPosition >= 0 ? "+" : ""}${s.deltaPosition.toFixed(2)} ± ${(1.96 * s.deltaStdErr).toFixed(2)}`])));
    return console.log("\nNegative = finishes higher. ± is the 95% interval of the simulation, not of the model.");
  }
  throw new Error(`unknown command "${command}"`);
}

try {
  main();
} catch (e) {
  console.error(`error: ${(e as Error).message}\nRun with --help for usage.`);
  process.exitCode = 1;
}
