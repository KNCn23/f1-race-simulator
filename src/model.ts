import type { Compound, ModelParams } from "./types.ts";

export function tyreLoss(p: ModelParams, compound: Compound, age: number): number {
  const t = p.tyres[compound];
  return t.offset + t.degradation * age + p.tyreCliff * Math.max(0, age - t.life) ** 2;
}

/** Expected green-flag lap time in clean air, before any randomness. */
export function cleanLap(p: ModelParams, paceOffset: number, compound: Compound, age: number, lapsRemaining: number): number {
  return p.baseLap + paceOffset + tyreLoss(p, compound, age) + p.fuelPerLap * lapsRemaining;
}

export function passProbability(p: ModelParams, paceAdvantage: number): number {
  return 1 / (1 + Math.exp(-(p.traffic.passIntercept + p.traffic.passSlope * paceAdvantage)));
}
