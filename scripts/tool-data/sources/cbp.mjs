// How many firms of each trade are based in each county and ZIP code.
import { STATE_FIPS, census, count, isMarylandZip } from "../lib.mjs";

const YEAR = 2023;
export const INDUSTRIES = {
  "238220": "Plumbing, heating and air-conditioning contractors",
  "238160": "Roofing contractors",
  "238210": "Electrical contractors",
};

export const meta = {
  name: `County Business Patterns ${YEAR}`,
  urls: [`https://api.census.gov/data/${YEAR}/cbp`],
  industries: INDUSTRIES,
  note:
    "Establishments by NAICS 2017 code. Since reference year 2017 the Census Bureau publishes a cell only when it has three or more establishments " +
    "(census.gov, County Business Patterns methodology), so a place missing from an industry has \"none published\": it may have none, one or two. " +
    "Never read a missing cell as zero. Published counts carry the Bureau's noise infusion.",
  minPublished: 3,
};

export async function pull() {
  const counties = {};
  const zips = {};
  for (const naics of Object.keys(INDUSTRIES)) {
    const [byCounty, byZip] = await Promise.all([
      census(`${YEAR}/cbp`, { get: "ESTAB", for: "county:*", in: `state:${STATE_FIPS}`, NAICS2017: naics }),
      census(`${YEAR}/cbp`, { get: "ESTAB", for: "zipcode:*", NAICS2017: naics }),
    ]);
    for (const r of byCounty) (counties[r.county] ??= {})[naics] = count(r.ESTAB);
    for (const r of byZip) if (isMarylandZip(r["zip code"])) (zips[r["zip code"]] ??= {})[naics] = count(r.ESTAB);
  }
  return { counties, zips };
}
