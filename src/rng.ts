/**
 * Counter-based random numbers: every draw is a pure function of
 * (seed, stream, car, lap) instead of the next value of a shared sequence.
 *
 * Changing one car's strategy therefore leaves every other random event in the
 * race untouched, which is what makes strategy comparisons paired.
 */
export const Stream = {
  form: 1, lapNoise: 2, start: 3, pitNoise: 4, slowStop: 5, slowStopSize: 6,
  retirement: 7, neutralisation: 8, neutralisationLength: 9, overtake: 10, degradation: 11,
} as const;
export type Stream = (typeof Stream)[keyof typeof Stream];

function mix(h: number, v: number): number {
  h = Math.imul(h ^ v, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return h ^ (h >>> 16);
}

/** Uniform in the open interval (0, 1). */
export function uniform(seed: number, stream: Stream, car: number, lap: number, extra = 0): number {
  const h = mix(mix(mix(mix(mix(0x2545f491, seed | 0), stream), car), lap), extra);
  return ((h >>> 0) + 0.5) / 4294967296;
}

export function normal(seed: number, stream: Stream, car: number, lap: number): number {
  const u = uniform(seed, stream, car, lap, 1);
  const v = uniform(seed, stream, car, lap, 2);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
