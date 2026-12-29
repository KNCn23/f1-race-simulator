export type Compound = "SOFT" | "MEDIUM" | "HARD";

export interface TyreParams {
  /** Fresh-tyre lap time relative to HARD (s). */
  offset: number;
  /** Time lost per lap of tyre age (s/lap). */
  degradation: number;
  /** Age after which the cliff term starts (laps). */
  life: number;
}

/** All times in seconds. Where each value comes from is documented in docs/MODEL.md. */
export interface ModelParams {
  /** Lap time of the reference car: fresh HARD tyres, no fuel, clean air. */
  baseLap: number;
  tyres: Record<Compound, TyreParams>;
  /** Extra time per (laps beyond life)^2. */
  tyreCliff: number;
  /** Time per lap of fuel still on board; also absorbs track evolution. */
  fuelPerLap: number;
  lapNoiseSd: number;
  /** Spread of a driver's race pace around the qualifying pace, constant within a race. */
  formSd: number;
  start: { loss: number; perGridSlot: number; noiseSd: number };
  pit: { inLapLoss: number; outLapLoss: number; noiseSd: number; slowProb: number; slowMax: number; neutralisedFactor: number };
  traffic: {
    /** Lap time lost when starting the lap within dirtyAirGap of the car ahead. */
    dirtyAirLoss: number;
    dirtyAirGap: number;
    attackGap: number;
    minGap: number;
    /** P(pass on this lap) = logistic(passIntercept + passSlope * pace advantage in s/lap). */
    passIntercept: number;
    passSlope: number;
  };
  retirementPerLap: number;
  neutralisation: {
    scProb: number; vscProb: number;
    scLapFactor: number; vscLapFactor: number; catchUpFactor: number;
    scLaps: [number, number]; vscLaps: [number, number];
    queueGap: number;
  };
}

export interface Stop { /** The car pits at the end of this lap. */ lap: number; compound: Compound; age: number }
export interface Strategy { start: { compound: Compound; age: number }; stops: Stop[] }

export interface Entry {
  driver: string;
  team: string;
  grid: number;
  /** Clean-air pace relative to the reference car (s/lap). */
  paceOffset: number;
  strategy: Strategy;
}

export interface Scenario {
  name: string;
  laps: number;
  entries: Entry[];
  params: ModelParams;
  /** Bring a planned stop forward if a (V)SC is out and the stop is due within this many laps. 0 = never. */
  reactWindow: number;
}

export type TrackStatus = "GREEN" | "SC" | "VSC";

export interface LapRecord {
  lap: number;
  time: number;
  /** Race time at the end of the lap. */
  cum: number;
  position: number;
  compound: Compound;
  age: number;
  pitted: boolean;
}

export interface CarResult {
  driver: string;
  team: string;
  grid: number;
  position: number;
  retired: boolean;
  lapsCompleted: number;
  totalTime: number;
  stops: number;
  laps: LapRecord[];
}

export interface RaceEvent { lap: number; type: "RETIREMENT" | "SC" | "VSC" | "GREEN"; driver?: string }

export interface RaceResult {
  scenario: string;
  seed: number;
  /** Cars in finishing order. */
  classification: CarResult[];
  events: RaceEvent[];
  trackStatus: TrackStatus[];
  overtakes: number;
}
