/**
 * ZIP demand report logic (tool: zip-demand-report). Pure: the tool's Astro markup (build) and its
 * browser script (after a county or trade pick) both call reportView(), so the prerendered county and
 * a picked one are drawn by one rule. Imports only types and pure modules, so the browser bundle never
 * pulls in the data files. Every word comes from the toolPage copy passed in; every figure from the
 * county payload (data.ts at build, /tools/data/<fips>.json in the browser).
 */
import type { County, Homes } from "../data";
import type { CountyZip } from "../county";
import { formatDate, formatMoney, formatNumber, formatPercent, shareOf } from "../format";
import { fill } from "../text";
import { barRows, type StatItem } from "../view";

/** Copy keys the view reads, with the {tokens} each may use. Tool.astro requests them with copy(). */
export const REPORT_TOKENS = {
  missing: [],
  firmsNone: [],
  reportEyebrow: ["trade"],
  reportTitle: ["county"],
  statHomes: [],
  statPre1980: ["year"],
  statOwner: [],
  statIncome: [],
  statFirms: ["trade"],
  caption: ["county", "count", "homes"],
  colFirms: ["trade"],
  salesCount: ["count"],
  salesElsewhere: ["county"],
  partialTitle: ["county"],
  mostlyIn: ["county"],
  empty: ["county"],
} as const;
export type ReportCopyKey = keyof typeof REPORT_TOKENS;
export const REPORT_KEYS = Object.keys(REPORT_TOKENS) as ReportCopyKey[];
/** The view's copy, plus each trade's name by NAICS code (copy keys trade<code>). */
export type ReportCopy = Record<ReportCopyKey, string> & { trades: Record<string, string> };

/** The copy key holding a trade's name: "trade238160". */
export const tradeKey = (naics: string) => `trade${naics}`;

/** Each county by FIPS: its name and SDAT jurisdiction code (to name the county behind a sales median). */
export type Places = Record<string, { name: string; jurs: string }>;

/** What the view needs from a county payload; data.ts's County and the endpoint's payload both fit. */
export type ReportData = {
  county: Pick<County, "fips" | "name" | "homes" | "firms">;
  zips: readonly CountyZip[];
};

export type ZipRow = {
  zip: string;
  /** Formatted cells; null shows the copy's "missing" words. */
  homes: string | null;
  pre1980: string | null;
  /** Bar length for the built-before-1980 share, 0 to 1 of the whole. */
  pre1980Width: number;
  owner: string | null;
  income: string | null;
  sale: string | null;
  /** "1,720 sales", or null when there is no sales median. */
  saleCount: string | null;
  /** Names the county a sales median comes from when it is not the ZIP's own county, else null. */
  saleWhere: string | null;
  /** Firm count; null when the Census Bureau published no figure (shows firmsNone or missing). */
  firms: string | null;
  /** True when the ZIP has no published entry for the trade (shows firmsNone, not missing). */
  firmsNone: boolean;
  /** For a ZIP mostly in another county: "Mostly in Carroll County". Else null. */
  mostlyIn: string | null;
};

export type ReportView = {
  eyebrow: string;
  title: string;
  /** StatRow items keyed as STAT_KEYS. */
  stats: StatItem[];
  colFirms: string;
  /** True when the county has no published firm count for the trade (its stat shows firmsNone). */
  firmsNone: boolean;
  /** Table caption: the count of ZIPs mostly in the county and their homes. Null when there are none. */
  caption: string | null;
  /** ZIPs mostly in the county, most homes first. */
  rows: ZipRow[];
  partialTitle: string;
  /** ZIPs that touch the county but lie mostly in another, most homes first. */
  partial: ZipRow[];
  /** Shown when no ZIP lies mostly in the county, else null. */
  empty: string | null;
};

export const STAT_KEYS = ["homes", "pre1980", "owner", "income", "firms"] as const;

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Built-before-1980 share of homes with a known year built, as a whole percent, or null. */
export const pre1980Share = (h: Homes | null) => shareOf(h?.pre1980, h?.builtTotal);
/** Owner-occupied share of occupied homes, as a whole percent, or null. */
export const ownerShare = (h: Homes | null) => shareOf(h?.owner, h?.occupied);

/** A firm count for a trade: the number, "none published" (no entry), or missing (published as null). */
export function firmsOf(firms: Partial<Record<string, number | null>>, naics: string): { n: number | null; none: boolean } {
  if (!Object.hasOwn(firms, naics) || firms[naics] === undefined) return { n: null, none: true };
  const n = firms[naics];
  return { n: finite(n) ? n : null, none: false };
}

/** Most homes first; ZIPs with no homes figure last; ties by ZIP code. */
export function byHomes<T extends { zip: string; homes: Homes | null }>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => {
    const x = a.homes?.units;
    const y = b.homes?.units;
    if (finite(x) && finite(y) && x !== y) return y - x;
    if (finite(x) !== finite(y)) return finite(x) ? -1 : 1;
    return a.zip.localeCompare(b.zip);
  });
}

/** Sum of the known values; null when none is known. */
export function total(values: ReadonlyArray<number | null | undefined>): number | null {
  const known = values.filter(finite);
  return known.length ? known.reduce((s, n) => s + n, 0) : null;
}

/**
 * The year-built cutoff behind `pre1980`, read from the homes source's own note ("built in 1979 or
 * earlier"), so copy names the same years the data uses: { year: "1980", last: "1979" }.
 */
export function builtBefore(note: string): { year: string; last: string } {
  const last = /(\d{4}) or earlier/.exec(note)?.[1];
  if (!last) throw new Error(`zip-demand-report: the homes source note "${note}" names no year-built cutoff.`);
  return { year: String(Number(last) + 1), last };
}

/** The ISO day a sales period starts from ("Transfers from 2023-01-01"), or a build error. */
export function salesFrom(period: string): string {
  const day = /\d{4}-\d{2}-\d{2}/.exec(period)?.[0];
  if (!day || formatDate(day) === null) throw new Error(`zip-demand-report: the sales source period "${period}" names no start date.`);
  return day;
}

function zipRow(z: CountyZip, naics: string, c: ReportCopy, places: Places): ZipRow {
  const pre = pre1980Share(z.homes);
  const [bar] = barRows([{ label: z.zip, value: pre, display: null }], 100);
  const f = firmsOf(z.firms, naics);
  const home = places[z.county];
  const salesIn = z.sales ? Object.values(places).find((p) => p.jurs === z.sales!.jurs) : undefined;
  return {
    zip: z.zip,
    homes: formatNumber(z.homes?.units),
    pre1980: formatPercent(pre),
    pre1980Width: bar.width,
    owner: formatPercent(ownerShare(z.homes)),
    income: formatMoney(z.homes?.income),
    sale: formatMoney(z.sales?.median),
    saleCount: z.sales && finite(z.sales.sales) ? fill(c.salesCount, { count: formatNumber(z.sales.sales)! }) : null,
    saleWhere: z.sales && salesIn && salesIn.jurs !== home?.jurs ? fill(c.salesElsewhere, { county: salesIn.name }) : null,
    firms: formatNumber(f.n),
    firmsNone: f.none,
    mostlyIn: z.partial ? fill(c.mostlyIn, { county: home?.name ?? z.county }) : null,
  };
}

/** The whole report for one county and trade. `year` is the year-built cutoff (builtBefore().year). */
export function reportView(data: ReportData, naics: string, c: ReportCopy, places: Places, year: string): ReportView {
  const trade = c.trades[naics];
  if (!trade) throw new Error(`zip-demand-report: no trade name for NAICS ${naics}.`);
  const { county } = data;
  const h = county.homes;
  const f = firmsOf(county.firms, naics);
  const inCounty = byHomes(data.zips.filter((z) => !z.partial));
  const partial = byHomes(data.zips.filter((z) => z.partial));
  const homes = total(inCounty.map((z) => z.homes?.units));
  return {
    eyebrow: fill(c.reportEyebrow, { trade }),
    title: fill(c.reportTitle, { county: county.name }),
    stats: [
      { key: "homes", label: c.statHomes, value: formatNumber(h?.units) },
      { key: "pre1980", label: fill(c.statPre1980, { year }), value: formatPercent(pre1980Share(h)) },
      { key: "owner", label: c.statOwner, value: formatPercent(ownerShare(h)) },
      { key: "income", label: c.statIncome, value: formatMoney(h?.income) },
      { key: "firms", label: fill(c.statFirms, { trade }), value: f.none ? c.firmsNone : formatNumber(f.n) },
    ],
    colFirms: fill(c.colFirms, { trade }),
    firmsNone: f.none,
    caption: inCounty.length ? fill(c.caption, { county: county.name, count: formatNumber(inCounty.length)!, homes: formatNumber(homes) ?? c.missing }) : null,
    rows: inCounty.map((z) => zipRow(z, naics, c, places)),
    partialTitle: fill(c.partialTitle, { county: county.name }),
    partial: partial.map((z) => zipRow(z, naics, c, places)),
    empty: inCounty.length ? null : fill(c.empty, { county: county.name }),
  };
}
