import { bahrain2024, bahrain2024Actual, bahrain2024Laps } from "../src/scenarios.ts";
import { formatStrategy, parseStrategy, validateStrategy } from "../src/strategy.ts";
import type { Compound, Strategy } from "../src/types.ts";
import { type WhatIf, whatIf } from "../src/whatif.ts";

const { laps: LAPS, params } = bahrain2024;
const race = bahrain2024Laps();
const byDriver = Map.groupBy(race, (r) => r.driver);
const finishers = bahrain2024Actual.toSorted((a, b) => a.position - b.position);
const TYRES: Compound[] = ["SOFT", "MEDIUM", "HARD"];
const MAX_STOPS = 4;

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const cap = (s: string) => s[0] + s.slice(1).toLowerCase();
const signed = (x: number) => (Math.abs(x) < 0.05 ? "0.0" : (x > 0 ? "+" : "\u2212") + Math.abs(x).toFixed(1));
const slower = (x: number) => (Math.abs(x) < 0.05 ? "no change" : `${Math.abs(x).toFixed(1)} s ${x > 0 ? "faster" : "slower"}`);
const percent = (x: number) => (x > 0 && x < 0.01 ? "<1%" : `${Math.round(100 * x)}%`);

let driver = "HAM";
let plan = realPlan(driver);
let result: WhatIf;

function realPlan(d: string): Strategy {
  return structuredClone(bahrain2024.entries.find((e) => e.driver === d)!.strategy);
}
const driven = () => byDriver.get(driver)!.length;

// ---- state in the address, so a scenario can be shared ----

function readHash(): void {
  const q = new URLSearchParams(location.hash.slice(1));
  const d = q.get("driver") ?? "";
  if (!byDriver.has(d)) {
    driver = "HAM";
    plan = parseStrategy("S3-H-H@12,31");
    return;
  }
  driver = d;
  try {
    plan = parseStrategy(q.get("stops") ?? "");
    validateStrategy(plan, driven());
  } catch {
    plan = realPlan(driver);
  }
}

// ---- running ----

let queued = 0;
function schedule(runs: number): void {
  cancelAnimationFrame(queued);
  queued = requestAnimationFrame(() => run(runs));
}

function run(runs: number): void {
  drawStrips();
  try {
    validateStrategy(plan, driven());
  } catch {
    $("error").textContent = "Use at least two different tyres. The rules require it in a dry race.";
    document.body.classList.add("invalid");
    return;
  }
  $("error").textContent = "";
  document.body.classList.remove("invalid");
  result = whatIf(race, LAPS, params, driver, realPlan(driver), plan, runs, 1);
  drawBoard();
  drawChart();
  drawChances();
  drawTable();
}
const preview = () => schedule(150);
function commit(): void {
  // Not while dragging: browsers limit how often the address may change.
  history.replaceState(null, "", `#driver=${driver}&stops=${formatStrategy(plan)}`);
  drawStrips(); // at once: the handles must match the stops before the next key or click
  drawStops();
  schedule(1000);
}

// ---- controls ----

function drawDrivers(): void {
  $("drivers").replaceChildren(...finishers.map((f) => {
    const label = document.createElement("label");
    const input = Object.assign(document.createElement("input"), { type: "radio", name: "driver", value: f.driver, checked: f.driver === driver });
    input.addEventListener("change", () => { driver = f.driver; plan = realPlan(driver); commit(); });
    const place = document.createElement("span");
    place.textContent = `P${f.position}`;
    label.append(input, f.driver, place);
    return label;
  }));
}

function moveStop(i: number, lap: number): void {
  const min = (plan.stops[i - 1]?.lap ?? 0) + 1, max = (plan.stops[i + 1]?.lap ?? driven()) - 1;
  plan.stops[i]!.lap = Math.min(max, Math.max(min, Math.round(lap) || min));
}

function stints(s: Strategy) {
  return [s.start, ...s.stops].map((t, i) => ({ compound: t.compound, from: s.stops[i - 1]?.lap ?? 0, to: s.stops[i]?.lap ?? driven() }));
}

function drawStrips(): void {
  const bars = (s: Strategy, named: boolean) => stints(s).map(({ compound, from, to }) => {
    const el = document.createElement("div");
    el.className = `stint ${compound}`;
    el.style.left = `${(100 * from) / LAPS}%`;
    el.style.width = `calc(${(100 * (to - from)) / LAPS}% - 2px)`;
    if (named) el.textContent = to - from > 9 && innerWidth > 560 ? cap(compound) : compound[0]!;
    return el;
  });
  const real = $("strip-real"), mine = $("strip");
  real.dataset.label = "Real";
  mine.dataset.label = "What if";
  real.replaceChildren(...bars(realPlan(driver), false));
  mine.querySelectorAll(".stint").forEach((e) => e.remove());
  mine.prepend(...bars(plan, true));

  // Handles are kept while dragging, otherwise the pointer capture would be lost.
  const handles = [...mine.querySelectorAll<HTMLButtonElement>(".handle")];
  while (handles.length > plan.stops.length) handles.pop()!.remove();
  while (handles.length < plan.stops.length) {
    const h = makeHandle(handles.length);
    handles.push(h);
    mine.append(h);
  }
  handles.forEach((h, i) => {
    const { lap } = plan.stops[i]!;
    h.style.left = `calc(${(100 * lap) / LAPS}% - 1px)`;
    h.setAttribute("aria-valuenow", String(lap));
    h.setAttribute("aria-valuemin", String((plan.stops[i - 1]?.lap ?? 0) + 1));
    h.setAttribute("aria-valuemax", String((plan.stops[i + 1]?.lap ?? driven()) - 1));
    h.setAttribute("aria-valuetext", `lap ${lap}`);
  });
}

function makeHandle(i: number): HTMLButtonElement {
  const h = document.createElement("button");
  h.type = "button";
  h.className = "handle";
  h.setAttribute("role", "slider");
  h.setAttribute("aria-label", `Stop ${i + 1}`);
  h.addEventListener("pointerdown", (e) => { h.setPointerCapture(e.pointerId); h.classList.add("dragging"); });
  h.addEventListener("pointermove", (e) => {
    if (!h.classList.contains("dragging")) return;
    const box = $("strip").getBoundingClientRect();
    const before = plan.stops[i]!.lap;
    moveStop(i, ((e.clientX - box.left) / box.width) * LAPS);
    if (plan.stops[i]!.lap !== before) { drawStops(); preview(); }
  });
  const end = () => { if (h.classList.contains("dragging")) { h.classList.remove("dragging"); commit(); } };
  h.addEventListener("pointerup", end);
  h.addEventListener("pointercancel", end);
  h.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5 }[e.key];
    if (!step) return;
    e.preventDefault();
    moveStop(i, plan.stops[i]!.lap + step);
    commit();
  });
  return h;
}

function drawStops(): void {
  const tyreSelect = (t: { compound: Compound; age: number }, label: string) => {
    const el = document.createElement("select");
    el.setAttribute("aria-label", label);
    el.append(...TYRES.map((c) => new Option(cap(c), c, false, c === t.compound)));
    el.addEventListener("change", () => { t.compound = el.value as Compound; t.age = 0; commit(); });
    return el;
  };
  const row = (...cells: (Node | string)[]) => {
    const el = document.createElement("div");
    el.className = "row";
    el.append(...cells.map((c) => (typeof c === "string" ? Object.assign(document.createElement("span"), { textContent: c }) : c)));
    return el;
  };
  const rows = [row("Start", "", tyreSelect(plan.start, "Starting tyre"))];
  plan.stops.forEach((stop, i) => {
    const input = Object.assign(document.createElement("input"), { type: "number", min: "1", max: String(driven() - 1), value: String(stop.lap) });
    input.setAttribute("aria-label", `Stop ${i + 1}, lap`);
    input.addEventListener("change", () => { moveStop(i, Number(input.value)); commit(); });
    const remove = Object.assign(document.createElement("button"), { type: "button", textContent: "\u00d7" });
    remove.setAttribute("aria-label", `Remove stop ${i + 1}`);
    remove.hidden = plan.stops.length === 1;
    remove.addEventListener("click", () => { plan.stops.splice(i, 1); commit(); });
    rows.push(row(`Stop ${i + 1}`, input, tyreSelect(stop, `Stop ${i + 1}, tyre`), remove));
  });
  const add = Object.assign(document.createElement("button"), { type: "button", textContent: "Add a stop" });
  add.hidden = plan.stops.length >= MAX_STOPS;
  add.addEventListener("click", () => {
    const longest = stints(plan).toSorted((a, b) => b.to - b.from - (a.to - a.from))[0]!;
    plan.stops.push({ lap: Math.round((longest.from + longest.to) / 2), compound: "HARD", age: 0 });
    plan.stops.sort((a, b) => a.lap - b.lap);
    commit();
  });
  $("stops").replaceChildren(...rows, add);
  $("reset").hidden = isReal();
}
const isReal = () => formatStrategy(plan) === formatStrategy(realPlan(driver));

// ---- results ----

const gain = (q: number) => result.gains[Math.floor(q * (result.gains.length - 1))]!;

function drawBoard(): void {
  const likely = [...result.positions].sort((a, b) => b[1] - a[1]).slice(0, 2);
  const slot = (big: string, small: string) => {
    const el = document.createElement("div");
    el.append(big, Object.assign(document.createElement("small"), { textContent: small }));
    return el;
  };
  $("board").replaceChildren(
    slot(driver, `really P${result.realPosition}`),
    slot(`${Math.abs(gain(0.5)).toFixed(1)} s`, isReal() ? "no change" : gain(0.5) > 0 ? "faster" : "slower"),
    ...likely.map(([pos, share]) => slot(`P${pos}`, `${percent(share)} chance`)),
  );

  const [lo, mid, hi] = [gain(0.1), gain(0.5), gain(0.9)];
  let text = "These are the stops really made. Move one to change the race.";
  if (!isReal()) {
    const time = lo < 0 && hi > 0 && Math.abs(mid) < 3 ? "No clear difference in race time"
      : `About ${Math.abs(mid).toFixed(1)} s ${mid > 0 ? "faster" : "slower"} over the race`;
    const { betterRate: up, worseRate: down } = result;
    const place = up < 0.05 && down < 0.05 ? "and most likely the same finishing place"
      : up >= down ? `with a ${percent(up)} chance of finishing higher` : `with a ${percent(down)} chance of finishing lower`;
    text = `${time}, ${place}. The likely range is ${slower(lo)} to ${slower(hi)}. On an empty track: ${slower(result.clearTrackGain)}.`;
  }
  $("verdict").textContent = text;
  $("race-title").textContent = `${driver}, lap by lap`;
}

/** Race time a car at this driver's average pace would show, with the fuel burning off evenly. */
function reference(): number[] {
  const own = byDriver.get(driver)!;
  const mean = own.at(-1)!.cum / own.length, middle = (own.length + 1) / 2;
  let sum = 0;
  return Array.from({ length: LAPS }, (_, i) => (sum += mean + params.fuelPerLap * (middle - i - 1)));
}

let hover: ((x: number | null) => void) | null = null;
function drawChart(): void {
  const svg = $<SVGSVGElement>("chart");
  const style = getComputedStyle(document.documentElement);
  const left = parseInt(style.getPropertyValue("--left")), right = parseInt(style.getPropertyValue("--right"));
  const { width: W, height: H } = svg.getBoundingClientRect();
  if (!W) return;
  const top = 8, bottom = 24;
  const ref = reference();
  const own = byDriver.get(driver)!;
  const ahead = (cum: number, i: number) => ref[i]! - cum;

  const me = finishers.findIndex((f) => f.driver === driver);
  const rivals = finishers.filter((f, i) => i !== me && Math.abs(i - me) <= 2 && f.laps === own.length)
    .map((f) => ({ name: f.driver, ys: byDriver.get(f.driver)!.map((r, i) => ahead(r.cum, i)) }));
  const was = own.map((r, i) => ahead(r.cum, i));
  const what = result.trace.map((t, i) => ({ hi: ahead(t.p10, i), mid: ahead(t.p50, i), lo: ahead(t.p90, i) }));
  const values = [...was, ...what.flatMap((w) => [w.hi, w.lo]), ...rivals.map((r) => r.ys.at(-1)!)];
  const min = Math.min(...values) - 3, max = Math.max(...values) + 3;
  const x = (lap: number) => left + ((W - left - right) * lap) / LAPS;
  const y = (v: number) => top + ((H - top - bottom) * (max - v)) / (max - min);
  const path = (ys: number[]) => ys.map((v, i) => `${i ? "L" : "M"}${x(i + 1).toFixed(1)} ${y(v).toFixed(1)}`).join("");

  const step = max - min > 90 ? 20 : 10;
  let html = `<title id="chart-title">${driver}: real race and what if, seconds ahead of a steady pace</title><clipPath id="clip"><rect x="${left}" y="0" width="${W - left - right}" height="${H - bottom}"/></clipPath>`;
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) {
    html += `<line class="grid" x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}"/><text x="${left - 8}" y="${y(v) + 4}" text-anchor="end">${v > 0 ? "+" : ""}${v}${v === 0 ? " s" : ""}</text>`;
  }
  for (let lap = 10; lap < LAPS; lap += 10) html += `<text x="${x(lap)}" y="${H - 6}" text-anchor="middle">${lap === 10 ? "Lap 10" : lap}</text>`;
  html += `<g clip-path="url(#clip)">${rivals.map((r) => `<path class="rival" d="${path(r.ys)}"/>`).join("")}`;
  if (!isReal()) {
    const back = what.map((w, i) => `L${x(i + 1).toFixed(1)} ${y(w.lo).toFixed(1)}`).reverse().join("");
    html += `<path class="band" d="${path(what.map((w) => w.hi))}${back}Z"/>`;
  }
  html += `<path class="was" d="${path(was)}"/>${isReal() ? "" : `<path class="what" d="${path(what.map((w) => w.mid))}"/>`}</g>`;

  // Names at the line ends, pushed apart where they would overlap.
  const names = [...rivals.map((r) => ({ name: r.name, at: y(r.ys.at(-1)!), me: false })), { name: driver, at: y(what.at(-1)!.mid), me: true }].sort((a, b) => a.at - b.at);
  for (let i = 1; i < names.length; i++) names[i]!.at = Math.max(names[i]!.at, names[i - 1]!.at + 15);
  let limit = H - bottom;
  for (const n of names.toReversed()) { n.at = Math.min(n.at, limit); limit = n.at - 15; }
  html += names.map((n) => `<text class="name${n.me ? " me" : ""}" x="${x(own.length) + 6}" y="${n.at + 5}">${n.name}</text>`).join("");
  html += `<line class="cross" id="cross" y1="${top}" y2="${H - bottom}" visibility="hidden"/>`;
  svg.innerHTML = html;

  hover = (px) => {
    const cross = $<SVGLineElement>("cross"), tip = $("tip");
    const lap = px === null ? 0 : Math.round(((px - left) / (W - left - right)) * LAPS);
    const inside = lap >= 1 && lap <= own.length;
    cross.setAttribute("visibility", inside ? "visible" : "hidden");
    tip.hidden = !inside;
    if (!inside) return;
    cross.setAttribute("x1", String(x(lap)));
    cross.setAttribute("x2", String(x(lap)));
    const diff = own[lap - 1]!.cum - result.trace[lap - 1]!.p50;
    const head = document.createElement("b");
    head.textContent = `Lap ${lap}`;
    tip.replaceChildren(head, Math.abs(diff) < 0.05 ? "Same as the real race" : `${Math.abs(diff).toFixed(1)} s ${diff > 0 ? "ahead of" : "behind"} the real ${driver}`);
    tip.style.top = `${svg.getBoundingClientRect().top - $("plot").getBoundingClientRect().top + 8}px`;
    const wide = tip.offsetWidth;
    tip.style.left = `${x(lap) + 12 + wide > W ? x(lap) - 12 - wide : x(lap) + 12}px`;
  };
}

function drawChances(): void {
  $("chances").replaceChildren(...[...result.positions].filter(([, v]) => v >= 0.005).sort((a, b) => a[0] - b[0]).map(([pos, share]) => {
    const row = document.createElement("div");
    row.className = "chance";
    const track = document.createElement("div");
    track.className = "track";
    const bar = document.createElement("i");
    bar.style.width = `${80 * share}%`;
    track.append(bar, percent(share) + (pos === result.realPosition ? " (real result)" : ""));
    row.append(Object.assign(document.createElement("b"), { textContent: `P${pos}` }), track);
    return row;
  }));
}

function drawTable(): void {
  const cell = (tag: string, text: string) => `<${tag}>${text}</${tag}>`;
  const clock = (s: number) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${(s % 60).toFixed(1).padStart(4, "0")}`;
  $("table").innerHTML = `<thead><tr>${["Lap", "Real race time", "What if", "Gained"].map((h) => cell("th", h)).join("")}</tr></thead><tbody>${
    byDriver.get(driver)!.map((r, i) => {
      const w = result.trace[i]!.p50;
      return `<tr>${[String(r.lap), clock(r.cum), clock(w), signed(r.cum - w)].map((t) => cell("td", t)).join("")}</tr>`;
    }).join("")}</tbody>`;
}

// ---- start ----

const chart = $<SVGSVGElement>("chart");
chart.addEventListener("pointermove", (e) => hover?.(e.clientX - chart.getBoundingClientRect().left));
chart.addEventListener("pointerleave", () => hover?.(null));
$("reset").addEventListener("click", () => { plan = realPlan(driver); commit(); });
$("stops").addEventListener("submit", (e) => e.preventDefault());
addEventListener("hashchange", () => { readHash(); drawDrivers(); commit(); });
readHash();
drawDrivers();
drawStops();
run(1000);
new ResizeObserver(() => { drawStrips(); drawChart(); }).observe($("plot"));
