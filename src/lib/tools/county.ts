/**
 * One county's tool data, as served at /tools/data/<fips>.json (src/pages/tools/data/[fips].json.ts).
 * Browser scripts load it with loadCounty() from ./client, so no page ships every county's data.
 */
import { counties, countyByFips, zips as allZips, type County, type Zip } from "./data";

/**
 * A ZIP in the payload. `county` is the FIPS holding most of its land; `partial` is true when
 * that is another county (the ZIP only touches this one), so its figures are not all this county's.
 * `sales.jurs` names the jurisdiction the sales median comes from, which can differ from `county`.
 */
export type CountyZip = Zip & { partial: boolean };
export type CountyPayload = { county: County; zips: CountyZip[] };

/** Every county FIPS code, for prerendering. */
export const countyFips = (): string[] => counties.map((c) => c.fips);

/**
 * The county and every ZIP area with land in it, sorted by ZIP: those mostly in it first-class,
 * those only touching it flagged `partial`. Throws for an unknown FIPS.
 */
export function countyPayload(fips: string): CountyPayload {
  const county = countyByFips(fips);
  if (!county) throw new Error(`No Maryland county has FIPS ${fips}.`);
  const zips = allZips
    .filter((z) => z.county === fips || z.counties.includes(fips))
    .map((z) => ({ ...z, partial: z.county !== fips }))
    .sort((a, b) => a.zip.localeCompare(b.zip));
  return { county, zips };
}
