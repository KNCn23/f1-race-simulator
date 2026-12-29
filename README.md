# F1 Race Simulator

Simulates a Formula 1 race lap by lap: tyre wear, fuel, pit stops, overtaking,
retirements and safety cars for a full 20-car field. Run one race, or thousands
to see how a pit strategy holds up against traffic and bad luck.

TypeScript with no runtime dependencies. The core does not touch Node APIs, so it can also run in a browser.

## Run

Needs Node 24 or newer, which runs TypeScript directly. No install step.

```bash
node src/cli.ts race --seed 5 --lap-chart
node src/cli.ts montecarlo --runs 2000
node src/cli.ts compare --driver NOR --strategy S3-H-H@13,33 --strategy S3-H@22 --runs 5000
```

`S3-H-H@13,33` means: start on softs that are 3 laps old, then new hards at the end of laps 13 and 33.

```
Strategy      Mean pos  Mean pts    DNF  vs first (positions)
------------  --------  --------  -----  --------------------
S3-H-H@13,33      7.52      7.83  14.1%  reference
S3-H@22          10.93      3.19  14.1%  +3.41 ± 0.11
```

The same seed always gives the same race. Strategies are compared over the same
races, with identical noise and retirements for every car.

## How close is it to a real race?

Parameters are fitted on the **2023** Bahrain GP. The test is the **2024** race,
which the fit never sees; the simulator gets its grid, qualifying gaps and actual pit laps.

| Check | Result |
|---|---|
| Tyre wear, soft / hard (s per lap) | 0.133 / 0.113 fitted on 2023, 0.123 / 0.109 on 2024 |
| Finishing order, mean error | 2.40 places; the starting grid alone gives 2.30 |
| Same, with retirements switched off (2024 had none) | 2.00 places |
| Drivers finishing inside the simulated 10-90% range | 16 of 20 (16 expected) |
| Gap to Verstappen | 32 s mean error, almost always too small |
| On-track order changes | 45 simulated, 29 real |
| Winner's race time | 95 s too slow over 57 laps |

So tyre behaviour carries over between seasons, but the simulator does **not**
clearly beat the starting grid at predicting the result. Qualifying gaps
understate race pace gaps, 2024 cars were faster than 2023 ones, and overtaking
is too easy. Use it to compare strategies, not to forecast winners.

Every parameter, its source and what is only an assumption: [docs/MODEL.md](docs/MODEL.md).

## Development

```bash
npm ci
npm run typecheck
npm test
npm run data:fetch   # about 1.4 MB from OpenF1 into data/raw
npm run data:build   # refit the parameters
npm run validate     # the table above
```

## Related

- [f1-pit-strategy-optimizer](https://github.com/KNCn23/f1-pit-strategy-optimizer) finds the fastest plan for a single car on an empty track. This project tests such plans in a race.
- [f1-telemetry-dashboard](https://github.com/KNCn23/f1-telemetry-dashboard) shows real session data.

## License

Code: MIT. Files in `data/` are derived from [OpenF1](https://openf1.org) and are
CC BY-NC-SA 4.0. Unofficial project, not affiliated with Formula 1.
