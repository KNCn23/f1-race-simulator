# F1 Race Simulator

**What if Hamilton had pitted two laps earlier?** Replays the real 2024 Bahrain
Grand Prix with one driver's pit stops changed and shows what it would have
cost or gained, traffic included.

**[Try it in the browser](https://kncn23.github.io/f1-race-simulator/)**

[![Moving Hamilton's second stop in the demo](web/preview.jpg)](https://kncn23.github.io/f1-race-simulator/)

Underneath is a lap-by-lap race simulator (tyre wear, fuel, pit stops,
overtaking, retirements, safety cars) that can also run whole races from scratch.

TypeScript with no runtime dependencies. The core does not touch Node APIs, so it can also run in a browser.

## Run

Needs Node 24 or newer, which runs TypeScript directly. No install step.

```bash
node src/cli.ts whatif --driver HAM --stop 2 --earlier 2
```

```
Bahrain Grand Prix 2024, real race: HAM finished P7 with S3-H-H@12,33

What if       Clear track  In traffic        10-90%  Mean pos  Better  Worse
------------  -----------  ----------  ------------  --------  ------  -----
S3-H-H@12,31       -1.3 s      -1.7 s  -4.5 to +1.0      6.61   39.3%   0.4%
```

He would have been about 2 s slower overall, yet had a 39% chance of finishing a
place higher: the early stop puts him ahead of Norris on the road. Leave out
`--earlier` to try every shift up to 6 laps, or pass a full plan with `--strategy`.

The other modes simulate the race from the grid:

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

The same seed always gives the same result. Strategies are compared over the same
races, with identical noise and retirements for every car.

## Can the what-if answers be trusted?

The race that did not happen cannot be measured. Two checks are possible:

- Replaying the stops really made returns the real race exactly, for all 20 drivers.
- In simulated races the alternative can actually be run. Over 469 such cases with one stop moved by 2 or 4 laps, the replay misses the time gained by 2.9 s on average (tyre wear alone: 3.2 s, assuming no change: 3.8 s), and the true value lies inside the 10-90% range 80% of the time. It is about 1 s too pessimistic.

So read the range, not the single number: differences of a second or two are
within the error. Rivals do not change their own stops in response.

## How close is the simulator to a real race?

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
clearly beat the starting grid at predicting the result from scratch. Qualifying gaps
understate race pace gaps, 2024 cars were faster than 2023 ones, and overtaking
is too easy. Use it to compare strategies, not to forecast winners. The what-if mode avoids
most of this, because pace and gaps come from the real race.

Every parameter, its source and what is only an assumption: [docs/MODEL.md](docs/MODEL.md).

## Development

```bash
npm ci
npm run typecheck
npm test
npm run data:fetch   # about 1.4 MB from OpenF1 into data/raw
npm run data:build   # refit the parameters
npm run validate     # the numbers above
npm run web:build    # the demo, into dist/
```

## Related

- [f1-pit-strategy-optimizer](https://github.com/KNCn23/f1-pit-strategy-optimizer) finds the fastest plan for a single car on an empty track. This project tests such plans in traffic.
- [f1-telemetry-dashboard](https://github.com/KNCn23/f1-telemetry-dashboard) shows real session data.

## License

Code: MIT. Files in `data/` are derived from [OpenF1](https://openf1.org) and are
CC BY-NC-SA 4.0. Unofficial project, not affiliated with Formula 1.
