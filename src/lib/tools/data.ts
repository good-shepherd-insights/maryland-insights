/**
 * Read-only access to the tool data in src/data/tools/, joined by county and ZIP.
 * The files come from `yarn tool-data` (scripts/tool-data/); tool pages import from here, never the files directly.
 */
import countyList from "@/lib/pages/counties.json";
import acsFile from "@/data/tools/acs.json";
import bepsFile from "@/data/tools/beps.json";
import cbpFile from "@/data/tools/cbp.json";
import geoFile from "@/data/tools/geo.json";
import salesFile from "@/data/tools/sales.json";
import taxFile from "@/data/tools/tax.json";

export type Homes = {
  units: number | null;
  occupied: number | null;
  owner: number | null;
  /**
   * Median household income (ACS B19013). The Census Bureau top-codes it: when `incomeCapped` is true the
   * median is "$250,000 or more" and `income` holds 250000, so print it with the page's own "or more" copy,
   * never as an exact figure. Likewise `incomeFloored` means "$2,500 or less" (`income` is 2500).
   * Print it only through formatIncome() (./measures), which honours both flags.
   */
  income: number | null;
  /** Always set on data from this module; optional in the type so hand-built Homes (tests) stay valid. */
  incomeCapped?: boolean;
  incomeFloored?: boolean;
  households: number | null;
  cellOnly: number | null;
  builtTotal: number | null;
  pre1980: number | null;
};
export type Firms = Partial<Record<string, number | null>>;
/** Recorded sales in a ZIP over the period in sources.sales: the whole ZIP's median and count, across counties. */
export type Sales = {
  median: number;
  sales: number;
  /** SDAT code of the county with the most of the ZIP's sales. */
  jurs: string;
  /** Per county, only for a ZIP whose sales fall in more than one county. */
  byCounty?: Record<string, { median: number; sales: number }>;
};
export type Rates = { municipal: number; county: number; state: number };
export type TaxRow = { jurisdiction: string; county: string; homesteadCap: string; real: Rates; personal: Rates; utility: Rates };
export type Building = { address: string | null; city: string | null; zip: string | null; type: string | null; sqft: number | null };
export type Beps = { buildings: number; types: Record<string, number>; largest: Building[] };

export type County = {
  fips: string;
  jurs: string;
  name: string;
  homes: Homes | null;
  firms: Firms;
  beps: Beps | null;
  tax: TaxRow | null;
  towns: TaxRow[];
};
export type Zip = {
  zip: string;
  /** FIPS of the Maryland county holding most of the ZIP area's land. */
  county: string;
  /** Every Maryland county it touches, most land first. */
  counties: string[];
  center: number[] | null;
  /** Each Maryland county's share (0 to 1) of the ZIP area's whole land, out-of-state land included. Keyed by FIPS; use `counties` for order. */
  landShare: Record<string, number>;
  /** Share (0 to 1) of the ZIP area's land in Maryland. ZIP areas mostly outside Maryland are not in the data. */
  mdShare: number;
  homes: Homes | null;
  firms: Firms;
  sales: Sales | null;
};

/** ACS B19013 jam values (census.gov, ACS Summary File handbook, table 5.2): 250001 = "250,000 or more", 2499 = "2,500 or less". */
export const INCOME_TOP = 250000;
export const INCOME_BOTTOM = 2500;
const INCOME_TOP_JAM = 250001;
const INCOME_BOTTOM_JAM = 2499;

type RawHomes = Homes;
/** Reads both files written before the flags existed (raw jam values) and after (flags set by acs.mjs). */
export function homesOf(raw: RawHomes): Homes & { incomeCapped: boolean; incomeFloored: boolean } {
  const capped = raw.incomeCapped === true || raw.income === INCOME_TOP_JAM;
  const floored = raw.incomeFloored === true || raw.income === INCOME_BOTTOM_JAM;
  return { ...raw, income: capped ? INCOME_TOP : floored ? INCOME_BOTTOM : raw.income, incomeCapped: capped, incomeFloored: floored };
}
const acsRaw = acsFile.data as { zips: Record<string, RawHomes>; counties: Record<string, RawHomes> };
const mapValues = <T, U>(o: Record<string, T>, f: (v: T) => U): Record<string, U> => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));
const acs = { zips: mapValues(acsRaw.zips, homesOf), counties: mapValues(acsRaw.counties, homesOf) };
const cbp = cbpFile.data as { zips: Record<string, Firms>; counties: Record<string, Firms> };
type GeoZip = { county: string; counties: string[]; center: number[] | null; landShare?: Record<string, number>; mdShare?: number };
const geo = geoFile.data as { zips: Record<string, GeoZip> };
const sales = salesFile.data as { zips: Record<string, Sales> };
const beps = bepsFile.data as { total: number; updated: string; counties: Record<string, Beps>; unassigned: Record<string, number> };
const tax = taxFile.data as { year: string; pdf: string; rows: TaxRow[] };

/** Where each figure came from, for the source line under every tool. */
export const sources = {
  homes: acsFile.source,
  firms: cbpFile.source,
  places: geoFile.source,
  sales: salesFile.source,
  beps: bepsFile.source,
  tax: taxFile.source,
};

export const industries = cbpFile.source.industries as Record<string, string>;
/** The trade a tool opens on: plumbing, heating and air-conditioning when the firm data covers it, else its first industry. */
export const DEFAULT_TRADE = Object.hasOwn(industries, "238220") ? "238220" : Object.keys(industries)[0];
export const taxYear = tax.year;
export const bepsTotals = { total: beps.total, updated: beps.updated, unassigned: beps.unassigned };

const fullName = (name: string) => (name.startsWith("Baltimore ") ? name : `${name} County`);

export const counties: County[] = countyList.map(({ name, fips, jurs }) => {
  const label = fullName(name);
  return {
    fips,
    jurs,
    name: label,
    homes: acs.counties[fips] ?? null,
    firms: cbp.counties[fips] ?? {},
    beps: beps.counties[jurs] ?? null,
    tax: tax.rows.find((r) => r.jurisdiction === label) ?? null,
    towns: tax.rows.filter((r) => r.county === label && r.jurisdiction !== label),
  };
});

export const countyByFips = (fips: string) => counties.find((c) => c.fips === fips);

export const zips: Zip[] = Object.entries(geo.zips).map(([zip, g]) => ({
  zip,
  county: g.county,
  counties: g.counties,
  center: g.center,
  // Files written before shares were kept: one county gets all the land, several are unknown (equal split).
  landShare: g.landShare ?? Object.fromEntries(g.counties.map((c) => [c, 1 / g.counties.length])),
  mdShare: g.mdShare ?? 1,
  homes: acs.zips[zip] ?? null,
  firms: cbp.zips[zip] ?? {},
  sales: sales.zips[zip] ?? null,
}));

export const zipByCode = (zip: string) => zips.find((z) => z.zip === zip);

/** Share (0 to 1) of a ZIP area's land in a county; 0 when it does not touch it. */
export const landShareIn = (zip: Pick<Zip, "landShare">, fips: string): number => zip.landShare[fips] ?? 0;

/** ZIP areas whose land is mostly in this county (more of it than in any other Maryland county). */
export const zipsInCounty = (fips: string) => zips.filter((z) => z.county === fips);

/** Share as a whole percent, or null when either side is missing or the whole is zero. One rule, kept in ./format. */
export { shareOf as share } from "./format";
/** The derived figures (older-homes and owner shares, firms for a trade, income as printed), kept in ./measures so browser code can import them without the data files. */
export { firmsFor, formatIncome, ownerShare, pre1980Share, type IncomeWords } from "./measures";
