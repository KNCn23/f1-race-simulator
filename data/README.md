# Data

| File | Content |
|---|---|
| `bahrain-params.json` | Model parameters, written by `scripts/calibrate.ts` from the 2023 race |
| `bahrain-2024.json` | Grid, qualifying gaps, pit stops and result of the 2024 race, written by `scripts/build-scenario.ts` |
| `bahrain-2024-laps.json` | Every lap time of the 2024 race in seconds, written by the same script |
| `raw/` | Raw API responses, not committed; create them with `npm run data:fetch` |

The JSON files are derived from [OpenF1](https://openf1.org) (sessions 7953, 9468 and 9472)
and are shared under the same licence, [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
The MIT licence of this repository covers the code only.
