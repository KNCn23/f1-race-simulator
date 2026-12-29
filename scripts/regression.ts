/** Small statistics toolbox: ordinary least squares and one-variable logistic regression. */

export function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[p]![c]!)) p = r;
    [m[c], m[p]] = [m[p]!, m[c]!];
    const pivot = m[c]![c]!;
    if (Math.abs(pivot) < 1e-9) throw new Error(`singular system at column ${c}`);
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r]![c]! / pivot;
      for (let k = c; k <= n; k++) m[r]![k]! -= f * m[c]![k]!;
    }
  }
  return m.map((row, i) => row[n]! / row[i]!);
}

export interface Fit { coef: Map<string, number>; stdErr: Map<string, number>; residualSd: number; n: number; predict(x: Map<string, number>): number }

/** Least squares over named features; a feature missing from a row counts as 0. */
export function ols(rows: { x: Map<string, number>; y: number }[]): Fit {
  const names = [...new Set(rows.flatMap((r) => [...r.x.keys()]))].sort();
  const k = names.length;
  const xtx = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const xty = new Array<number>(k).fill(0);
  for (const { x, y } of rows) {
    const v = names.map((n) => x.get(n) ?? 0);
    for (let i = 0; i < k; i++) {
      if (v[i] === 0) continue;
      xty[i]! += v[i]! * y;
      for (let j = 0; j < k; j++) xtx[i]![j]! += v[i]! * v[j]!;
    }
  }
  const beta = solve(xtx, xty);
  const coef = new Map(names.map((n, i) => [n, beta[i]!]));
  const predict = (x: Map<string, number>) => [...x].reduce((s, [n, v]) => s + v * (coef.get(n) ?? NaN), 0);
  const sse = rows.reduce((s, r) => s + (r.y - predict(r.x)) ** 2, 0);
  const s2 = sse / (rows.length - k);
  const stdErr = new Map(names.map((n, i) => {
    const e = new Array<number>(k).fill(0);
    e[i] = 1;
    return [n, Math.sqrt(s2 * solve(xtx, e)[i]!)];
  }));
  return { coef, stdErr, residualSd: Math.sqrt(s2), n: rows.length, predict };
}

/** P(y=1) = 1 / (1 + exp(-(a + b x))), fitted with Newton's method. */
export function logistic(data: { x: number; y: boolean }[]): { a: number; b: number } {
  let a = 0, b = 0;
  for (let it = 0; it < 50; it++) {
    let ga = 0, gb = 0, haa = 1e-9, hab = 0, hbb = 1e-9;
    for (const { x, y } of data) {
      const p = 1 / (1 + Math.exp(-(a + b * x)));
      const w = p * (1 - p);
      ga += (y ? 1 : 0) - p; gb += ((y ? 1 : 0) - p) * x;
      haa += w; hab += w * x; hbb += w * x * x;
    }
    const [da, db] = solve([[haa, hab], [hab, hbb]], [ga, gb]) as [number, number];
    a += da; b += db;
    if (Math.abs(da) + Math.abs(db) < 1e-10) break;
  }
  return { a, b };
}
