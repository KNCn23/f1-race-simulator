export interface LapRow {
  driver: string;
  lap: number;
  time: number;
  /** Race time when crossing the line at the end of this lap. */
  cum: number;
  compound: string;
  age: number;
  inLap: boolean;
  outLap: boolean;
  /** Gap to the car ahead at the start of the lap (Infinity for the leader). */
  gapAhead: number;
  carAhead: string | null;
}

/** Fills in gapAhead and carAhead from the order at the end of the previous lap. */
export function withGaps(laps: Omit<LapRow, "gapAhead" | "carAhead">[]): LapRow[] {
  const rows = laps.map((l): LapRow => ({ ...l, gapAhead: Infinity, carAhead: null }));
  const byLap = Map.groupBy(rows, (r) => r.lap);
  for (const r of rows) {
    const before = byLap.get(r.lap - 1);
    const own = before?.find((b) => b.driver === r.driver);
    if (!before || !own) continue;
    for (const b of before) {
      if (b.cum < own.cum && own.cum - b.cum < r.gapAhead) {
        r.gapAhead = own.cum - b.cum;
        r.carAhead = b.driver;
      }
    }
  }
  return rows;
}
