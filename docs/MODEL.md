# Model and parameters

Times are in seconds. "2023" means measured on the 2023 Bahrain GP by
[`scripts/calibrate.ts`](../scripts/calibrate.ts). "Assumption" means the value
was chosen by hand and has no data behind it.

## Lap time

```
lap = baseLap + paceOffset + form
    + tyre offset + degradation * age + cliff * max(0, age - life)^2
    + fuelPerLap * laps remaining
    + noise
```

The coefficients come from one least-squares fit over 900 green-flag laps, with
one pace level per driver and separate terms for in-laps, out-laps and following
another car. Dropped: lap 1, laps 40-42 (virtual safety car), Ocon (penalties),
the only medium stint, and laps more than 1.5 s off the fit (3 s for in- and out-laps).

| Parameter | Value | Source |
|---|---|---|
| `baseLap` | 94.231 | 2023, Verstappen's pace on fresh hards without fuel |
| Soft offset / degradation | -0.150 / 0.133 per lap | 2023 |
| Hard degradation | 0.113 per lap | 2023 |
| Medium | halfway between soft and hard | Assumption; only one 10-lap stint in 2023 |
| Tyre life (soft / hard) | 24 / 28 laps | Highest tyre age seen in 2023; nothing was measured beyond it |
| `tyreCliff` | 0.03 | Assumption |
| `fuelPerLap` | 0.072 | 2023; also contains track evolution, the two cannot be separated |
| `lapNoiseSd` | 0.502 | 2023, residual of the fit |
| `paceOffset` | per driver | Gap to the pole lap in 2024 qualifying, assumed to carry over to race pace |
| `formSd` | 0.25 per lap | Assumption: how far race pace strays from qualifying pace |

## Start and pit stops

| Parameter | Value | Source |
|---|---|---|
| `start.loss` | 0.872 | 2023 |
| `start.perGridSlot` | 0.578 | 2023, spread of lap-1 times; includes pace differences, so lap 1 adds none |
| `start.noiseSd` | 0.8 | Assumption |
| `inLapLoss` + `outLapLoss` | 2.958 + 21.738 | 2023 |
| `pit.noiseSd` | 0.630 | 2023 |
| Slow stop | 4%, up to 12 s | Assumption |
| `neutralisedFactor` | 0.575 | 2023: 6 cars that stopped under the VSC lost 14.2 s more than 11 that did not. Used for the safety car too (assumption) |

## Traffic

A car within 2 s of the one ahead loses `dirtyAirLoss`. A car that starts the lap
within 1 s, or would catch up during it, attacks:

```
P(pass) = logistic(-3.231 + 2.803 * pace advantage)
```

If the attack fails it stays at least `minGap` behind; if it succeeds the other
car does. Cars in the pits do not take part.

| Parameter | Value | Source |
|---|---|---|
| `dirtyAirLoss` | 0.367 | 2023, laps started 1-2 s behind another car |
| Pass probability | see above | 2023, logistic fit: 131 car-laps within 1 s, only 15 passes, so it is uncertain |
| `minGap` | 0.2 | Assumption |

## Retirements and safety cars

| Parameter | Value | Source |
|---|---|---|
| `retirementPerLap` | 0.00284 | 2023: 3 retirements, a very small sample |
| Safety car / VSC after a retirement | 35% / 25% | Assumption |
| Length | SC 3-6 laps, VSC 1-2 | Assumption |
| `vscLapFactor` | 1.299 | 2023 |
| `scLapFactor`, `catchUpFactor`, `queueGap` | 1.45, 1.2, 0.8 | Assumption |

When the race is neutralised, a car brings its next stop forward if it was due
within 10 laps (assumption).

## What-if replay

[`src/whatif.ts`](../src/whatif.ts) replays one driver's real race with other stops:

1. Each real lap is split into what the model explains (pace, tyre, fuel, pit loss, dirty air) and a residual. The replay changes the model part and keeps the residual, so nothing changes until the first different lap.
2. The unexplained time of a real stop moves with the stop. Time lost while stuck within 0.5 s of another car is dropped; it is only lost again if the replay gets stuck too.
3. Catching a rival uses the pass probability above, in both directions. A rival that fails to pass the replayed car is delayed; otherwise rivals keep their real lap times.

Each run draws its own uncertainty: tyre wear (sd 0.01 s per lap) and dirty air
(sd 0.1 s), both about the difference between the 2023 and 2024 fits, and an error
of the method itself (sd 0.4 s per lap). The last one was sized on simulated races with
seeds 101-125 and checked on seeds 1-25.

"Clear track" ignores other cars; "In traffic" is the median of all runs. Rivals
never change their stops. A lapped driver keeps the number of laps really driven.

## Left out

Weather, red flags, penalties, damage, lap-1 collisions, tyre warm-up, team
orders, blue flags and the time lost while lapping. Safety cars only follow
retirements. Lapped cars catch up with the safety car queue, which stands in for
unlapping. Rivals follow fixed plans and do not react to an undercut.

## Random numbers

Every draw is a hash of `(seed, kind of event, car, lap)`. Changing one car's
strategy does not shift anybody's lap noise, slow stops or retirements, so two
strategies are compared over the same races.
