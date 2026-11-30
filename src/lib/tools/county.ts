/**
 * One county's tool data, as served at /tools/data/<fips>.json (src/pages/tools/data/[fips].json.ts).
 * Browser scripts load it with loadCounty() from ./client, so no page ships every county's data.
 */
import { counties, countyByFips, landShareIn, zips as allZips, type County, type Zip } from "./data";

/**
 * A ZIP in the payload. `county` is the FIPS holding most of its land; `partial` is true when
 * that is another county (the ZIP only touches this one), so its figures are not all this county's.
 * `share` is the share (0 to 1) of the ZIP area's land in this county: a tool can skip slivers
 * with `z.share >= MIN_PIECE_SHARE` from ./view (browser-safe) or its own threshold.
 * `sales` covers the whole ZIP; `sales.jurs` names the county with the most of its sales.
 */
export type CountyZip = Zip & { partial: boolean; share: number };

export { MIN_PIECE_SHARE } from "./view";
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
    .map((z) => ({ ...z, partial: z.county !== fips, share: landShareIn(z, fips) }))
    .sort((a, b) => a.zip.localeCompare(b.zip));
  return { county, zips };
}
