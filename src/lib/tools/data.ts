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
  income: number | null;
  households: number | null;
  cellOnly: number | null;
  builtTotal: number | null;
  pre1980: number | null;
};
export type Firms = Partial<Record<string, number | null>>;
export type Sales = { median: number; sales: number; jurs: string };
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
  county: string;
  counties: string[];
  center: number[] | null;
  homes: Homes | null;
  firms: Firms;
  sales: Sales | null;
};

const acs = acsFile.data as { zips: Record<string, Homes>; counties: Record<string, Homes> };
const cbp = cbpFile.data as { zips: Record<string, Firms>; counties: Record<string, Firms> };
const geo = geoFile.data as { zips: Record<string, { county: string; counties: string[]; center: number[] | null }> };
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
  ...g,
  homes: acs.zips[zip] ?? null,
  firms: cbp.zips[zip] ?? {},
  sales: sales.zips[zip] ?? null,
}));

export const zipByCode = (zip: string) => zips.find((z) => z.zip === zip);

/** ZIP areas whose land is mostly in this county. */
export const zipsInCounty = (fips: string) => zips.filter((z) => z.county === fips);

/** Share as a whole percent, or null when either side is missing. */
export const share = (part: number | null, whole: number | null) => (part === null || !whole ? null : Math.round((100 * part) / whole));
