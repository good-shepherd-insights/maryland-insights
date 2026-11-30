/**
 * Logic for the BEPS buildings tool (src/layouts/components/tools/beps-buildings/): county ranking,
 * map shading and legend, the map's frame, and one county's type breakdown and largest buildings.
 * Pure functions with type-only imports, so the tool's browser script can use them without
 * bundling the data files. Every figure comes from data.ts (server) or /tools/data/<fips>.json (browser).
 */
import type { Beps, Building } from "../data";
import { formatNumber } from "../format";
import { fill } from "../text";

/** Property types listed one by one before the rest are summed into one "other types" row. */
export const TOP_TYPES = 10;
/** Largest buildings shown for a county (the data set keeps this many per county). */
export const LARGEST_SHOWN = 10;

const count = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

export type CountyCount = { fips: string; name: string; buildings: number | null };
export type RankedCounty = CountyCount & {
  /** 1 for the most buildings; tied counties share a rank (1, 2, 2, 4). Null when the count is missing. */
  rank: number | null;
  /** Map shade from 0 (sand) to 1 (red), see shadeOf; null when the count is missing. */
  shade: number | null;
};

/** The largest county count, or 0 when there is none. */
export function maxCount(list: readonly CountyCount[]): number {
  return Math.max(0, ...list.map((c) => (count(c.buildings) ? c.buildings : 0)));
}

/**
 * A count's shade on a square-root scale from 0 (no buildings) to 1 (the largest county), so the
 * many small counties stay distinguishable next to the few large ones. Null for a missing count.
 */
export function shadeOf(n: number | null | undefined, max: number): number | null {
  if (!count(n)) return null;
  if (!(max > 0)) return 0;
  return Math.min(1, Math.sqrt(n / max));
}

/** Counties by covered buildings, most first (name breaks ties); counties without a count come last, unranked. */
export function rankCounties(list: readonly CountyCount[]): RankedCounty[] {
  const max = maxCount(list);
  const known = list.filter((c) => count(c.buildings)).sort((a, b) => (b.buildings as number) - (a.buildings as number) || a.name.localeCompare(b.name));
  const unknown = list.filter((c) => !count(c.buildings)).sort((a, b) => a.name.localeCompare(b.name));
  const ranked = known.map((c, i) => ({
    ...c,
    rank: i > 0 && known[i - 1].buildings === c.buildings ? -1 : i + 1,
    shade: shadeOf(c.buildings, max),
  }));
  ranked.forEach((c, i) => {
    if (c.rank === -1) c.rank = ranked[i - 1].rank;
  });
  return [...ranked, ...unknown.map((c) => ({ ...c, buildings: null, rank: null, shade: null }))];
}

/** A number rounded down to two significant figures (1,234 to 1,200), for legend ticks. */
export function roundDown2(n: number): number {
  if (!(n > 0)) return 0;
  const step = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1);
  return Math.floor(n / step) * step;
}

export type LegendTick = { value: number; at: number };

/**
 * Legend ticks for the shading: 0, about a quarter and the maximum, each placed where its shade
 * falls on the legend bar (`at`, 0 to 1). Ticks that would round to the same value are dropped.
 */
export function legendTicks(max: number): LegendTick[] {
  if (!(max > 0)) return [{ value: 0, at: 0 }];
  const values = [0, roundDown2(max / 4), max];
  return [...new Set(values)].map((value) => ({ value, at: shadeOf(value, max) ?? 0 }));
}

/** Bounds [minX, minY, maxX, maxY] of an SVG path made of absolute M/L/Z commands, or null when it has no points. */
export function pathBounds(d: string): [number, number, number, number] | null {
  const n = Array.from(d.matchAll(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gi), (m) => Number(m[0]));
  if (n.length < 2) return null;
  let b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 1 < n.length; i += 2) {
    b = [Math.min(b[0], n[i]), Math.min(b[1], n[i + 1]), Math.max(b[2], n[i]), Math.max(b[3], n[i + 1])];
  }
  return b;
}

/** An SVG viewBox framing every shape, with `pad` units around it. Throws when no shape has points. */
export function mapViewBox(shapes: ReadonlyArray<{ d: string }>, pad = 4): string {
  const all = shapes.map((s) => pathBounds(s.d)).filter((b): b is [number, number, number, number] => b !== null);
  if (!all.length) throw new Error("BEPS map: the county shapes have no points.");
  const x0 = Math.min(...all.map((b) => b[0])) - pad;
  const y0 = Math.min(...all.map((b) => b[1])) - pad;
  const x1 = Math.max(...all.map((b) => b[2])) + pad;
  const y1 = Math.max(...all.map((b) => b[3])) + pad;
  const r = (v: number) => Math.round(v * 10) / 10;
  return `${r(x0)} ${r(y0)} ${r(x1 - x0)} ${r(y1 - y0)}`;
}

export type TypeRow = { label: string; value: number };
export type TypeBreakdown = {
  /** The most common types, most first (name breaks ties). */
  top: TypeRow[];
  /** What the remaining types add up to; null when every type is listed. */
  rest: { types: number; buildings: number } | null;
};

/** A county's buildings by property type: the `top` most common, then the rest summed. Zero and invalid counts are left out. */
export function typeBreakdown(types: Record<string, number> | null | undefined, top = TOP_TYPES): TypeBreakdown {
  const rows = Object.entries(types ?? {})
    .filter(([, v]) => count(v) && v > 0)
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  const others = rows.slice(top);
  return {
    top: rows.slice(0, top),
    rest: others.length ? { types: others.length, buildings: others.reduce((s, r) => s + r.value, 0) } : null,
  };
}

/** The largest buildings, biggest first; buildings without a floor area go last. */
export function largestBuildings(list: readonly Building[] | null | undefined, limit = LARGEST_SHOWN): Building[] {
  return [...(list ?? [])]
    .sort((a, b) => (count(b.sqft) ? b.sqft : -1) - (count(a.sqft) ? a.sqft : -1))
    .slice(0, limit);
}

/** Buildings the data set files under codes that name no single county. */
export function unassignedCount(unassigned: Record<string, number> | null | undefined): number {
  return Object.values(unassigned ?? {}).reduce((s, v) => s + (count(v) ? v : 0), 0);
}

/** What a county panel can show: buildings, none listed, or no data for the county at all. */
export type CountyState = "ok" | "empty" | "missing";

export function countyState(beps: Beps | null | undefined): CountyState {
  if (!beps || !count(beps.buildings)) return "missing";
  return beps.buildings > 0 ? "ok" : "empty";
}

/** The page copy a county panel needs; templates are filled here so server and browser print the same words. */
export type PanelCopy = {
  /** {county} {count}: the county has covered buildings. */
  countyLine: string;
  /** {county}: the data set lists no covered buildings in it. */
  countyEmpty: string;
  /** {county}: the data set has no entry for it. */
  countyMissing: string;
  /** {count}: the "other types" row, count = how many types it sums. */
  typesOther: string;
  /** Shown for a building with no street address. */
  noAddress: string;
};

/** One table row: `place` is the city and ZIP on one line under the address (null when neither is listed). */
export type BuildingRow = { address: string; place: string | null; type: string | null; sqft: string | null };
export type CountyPanel = {
  state: CountyState;
  line: string;
  bars: Array<{ label: string; value: number; display: string | null }>;
  rows: BuildingRow[];
};

const text = (v: string | null | undefined) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

/** A building's ZIP, or null when it is missing or a placeholder of zeros ("00000"), which names no place. */
export function zipOf(v: string | null | undefined): string | null {
  const z = text(v);
  return z === null || /^0+$/.test(z) ? null : z;
}

/** A label that may wrap after each slash ("College/University"), so narrow table columns need not scroll. */
export const slashBreaks = (v: string | null): string | null => (v === null ? null : v.replace(/\//g, "/\u200B"));

/** City and ZIP for the line under the address, or null when neither is listed. */
export function placeOf(city: string | null | undefined, zip: string | null | undefined): string | null {
  const parts = [text(city), zipOf(zip)].filter((p): p is string => p !== null);
  return parts.length ? parts.join(" ") : null;
}

/** One county's panel: its headline line, type bars and largest-buildings rows, from its BEPS entry. */
export function countyPanel(name: string, beps: Beps | null | undefined, t: PanelCopy): CountyPanel {
  const state = countyState(beps);
  if (state !== "ok" || !beps) {
    return { state, line: fill(state === "empty" ? t.countyEmpty : t.countyMissing, { county: name }), bars: [], rows: [] };
  }
  const { top, rest } = typeBreakdown(beps.types);
  const bars = top.map((r) => ({ label: r.label, value: r.value, display: formatNumber(r.value) }));
  if (rest) bars.push({ label: fill(t.typesOther, { count: formatNumber(rest.types) ?? String(rest.types) }), value: rest.buildings, display: formatNumber(rest.buildings) });
  const rows = largestBuildings(beps.largest).map((b) => ({
    address: text(b.address) ?? t.noAddress,
    place: placeOf(b.city, b.zip),
    type: slashBreaks(text(b.type)),
    sqft: formatNumber(b.sqft),
  }));
  return { state, line: fill(t.countyLine, { county: name, count: formatNumber(beps.buildings) ?? String(beps.buildings) }), bars, rows };
}

export type MapShape = { fips: string; d: string };
export type MapCounty = RankedCounty & { d: string };

/**
 * The map's counties: each ranked county joined to its shape (src/lib/pages/counties.json) by FIPS.
 * Throws when a county has no shape or a shape has no county, so a changed county list fails the build
 * instead of leaving a hole in the map.
 */
export function mapCounties(ranked: readonly RankedCounty[], shapes: readonly MapShape[]): MapCounty[] {
  const byFips = new Map(shapes.map((s) => [s.fips, s.d]));
  const noShape = ranked.filter((c) => !byFips.get(c.fips)).map((c) => c.fips);
  const noCounty = shapes.filter((s) => !ranked.some((c) => c.fips === s.fips)).map((s) => s.fips);
  if (noShape.length || noCounty.length) {
    throw new Error(`BEPS map: counties without a shape (${noShape.join(", ") || "none"}), shapes without a county (${noCounty.join(", ") || "none"}).`);
  }
  return ranked.map((c) => ({ ...c, d: byFips.get(c.fips) as string }));
}

export type Statewide = {
  /** Covered buildings in the whole list, as published. */
  total: number | null;
  /** Of those, the ones filed under a county. */
  inCounties: number;
  /** Filed under codes that name no single county. */
  unassigned: number;
  /** The county with the most, or null when no county has a count. */
  top: { name: string; buildings: number } | null;
};

/** The statewide figures above the map. */
export function statewide(list: readonly CountyCount[], totals: { total: number | null | undefined; unassigned: Record<string, number> | null | undefined }): Statewide {
  const ranked = rankCounties(list);
  const first = ranked[0];
  return {
    total: count(totals.total) ? totals.total : null,
    inCounties: list.reduce((s, c) => s + (count(c.buildings) ? c.buildings : 0), 0),
    unassigned: unassignedCount(totals.unassigned),
    top: first && first.buildings !== null && first.buildings > 0 ? { name: first.name, buildings: first.buildings } : null,
  };
}
