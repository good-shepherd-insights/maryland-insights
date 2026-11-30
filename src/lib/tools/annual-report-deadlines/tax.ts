/**
 * Business personal property tax view for the annual-report-deadlines tool.
 * Pure: the tool's Astro markup (build) and its browser script (after a county pick) both call
 * taxView(), so the prerendered county and a picked one are drawn from one rule.
 * Imports only types and pure modules, so the browser bundle never pulls in the data files.
 * Every word comes from the toolPage copy passed in as `TaxCopy`; every figure from SDAT's table (data.ts).
 */
import type { County, TaxRow } from "../data";
import { formatMoney } from "../format";
import { fill } from "../text";
import type { StatItem } from "../view";

/** Copy keys this view reads, with the {tokens} each may use. Tool.astro requests them with copy(). */
export const TAX_TOKENS = {
  taxTitle: ["county"],
  rateCounty: [],
  rateState: [],
  rateTotal: [],
  rateUnit: [],
  zeroRate: ["rate"],
  zeroCounty: ["county", "year"],
  missing: [],
  missingTax: ["county", "year"],
  townsTitle: ["county"],
  townsEmpty: ["county", "year"],
} as const;
export type TaxCopyKey = keyof typeof TAX_TOKENS;
export const TAX_KEYS = Object.keys(TAX_TOKENS) as TaxCopyKey[];
export type TaxCopy = Record<TaxCopyKey, string>;

/** The county fields the view needs; both data.ts's County and the endpoint's payload county fit. */
export type TaxCounty = Pick<County, "name" | "tax" | "towns">;

export type TownLine = {
  name: string;
  /** Formatted rates per $100; null when SDAT gives no figure. */
  town: string | null;
  county: string | null;
  total: string | null;
  /** True when the town's combined rate is zero. */
  zero: boolean;
};

export type TaxView = {
  title: string;
  /** StatRow items, keyed "county", "state" and "total"; values null when the county has no row. */
  stats: StatItem[];
  /** Shown when the county's combined rate is zero (Frederick County in 2026-2027), else null. */
  zeroNote: string | null;
  /** Shown when SDAT's table has no row for the county, else null. */
  missingNote: string | null;
  townsTitle: string;
  towns: TownLine[];
  /** Shown when the county lists no towns with their own rates, else null. */
  townsEmpty: string | null;
};

/** Stat keys, for setStat() in the browser. */
export const STAT_KEYS = ["county", "state", "total"] as const;

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/**
 * Decimal places that show a rate exactly as SDAT publishes it: four, as in its table,
 * or more when the rate has them (Highland Beach's town rate is 0.95375).
 */
export function rateDigits(n: number): number {
  for (let d = 4; d < 6; d += 1) {
    const scaled = n * 10 ** d;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-6) return d;
  }
  return 6;
}

/** "$2.0385" for a rate per $100, or null when there is no figure. */
export function formatRate(n: number | null | undefined): string | null {
  return finite(n) ? formatMoney(n, { digits: rateDigits(n) }) : null;
}

/** Sum of rates without floating-point noise (0.1 + 0.2 stays 0.3). Null if any part is missing. */
export function addRates(...parts: Array<number | null | undefined>): number | null {
  if (!parts.every(finite)) return null;
  return Math.round((parts as number[]).reduce((a, b) => a + b, 0) * 1e6) / 1e6;
}

/** A combined rate as shown: the zero wording when it is zero, so "0" never reads as missing. */
function shownTotal(total: number | null, t: TaxCopy): string | null {
  const shown = formatRate(total);
  if (shown === null) return null;
  return total === 0 ? fill(t.zeroRate, { rate: shown }) : shown;
}

/** One town row: its own rate, the county rate SDAT lists inside it, and the total with the state rate. */
export function townLine(row: TaxRow, t: TaxCopy): TownLine {
  const p = row.personal;
  const total = addRates(p?.municipal, p?.county, p?.state);
  return { name: row.jurisdiction, town: formatRate(p?.municipal), county: formatRate(p?.county), total: shownTotal(total, t), zero: total === 0 };
}

/** Everything the tax section shows for one county. `year` is SDAT's table year (data.ts taxYear). */
export function taxView(county: TaxCounty, t: TaxCopy, year: string): TaxView {
  const p = county.tax?.personal ?? null;
  const total = p ? addRates(p.county, p.state) : null;
  const note = t.rateUnit;
  return {
    title: fill(t.taxTitle, { county: county.name }),
    stats: [
      { key: "county", label: t.rateCounty, value: p ? formatRate(p.county) : null, note },
      { key: "state", label: t.rateState, value: p ? formatRate(p.state) : null, note },
      { key: "total", label: t.rateTotal, value: shownTotal(total, t), note },
    ],
    zeroNote: total === 0 ? fill(t.zeroCounty, { county: county.name, year }) : null,
    missingNote: p ? null : fill(t.missingTax, { county: county.name, year }),
    townsTitle: fill(t.townsTitle, { county: county.name }),
    towns: county.towns.map((row) => townLine(row, t)),
    townsEmpty: county.towns.length ? null : fill(t.townsEmpty, { county: county.name, year }),
  };
}
