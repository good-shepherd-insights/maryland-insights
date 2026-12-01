// How many firms of each trade are based in each county and ZIP code.
import { STATE_FIPS, census, count, isMarylandZip } from "../lib.mjs";

const YEAR = 2023;
// One NAICS 2017 code per trade the tools offer (the trades the Google Profile Audit recognizes).
// Labels are the Census Bureau's NAICS 2017 titles. Plumbing and HVAC share 238220 in NAICS.
export const INDUSTRIES = {
  "238220": "Plumbing, heating and air-conditioning contractors",
  "238160": "Roofing contractors",
  "238210": "Electrical contractors",
  "236118": "Residential remodelers",
  "238320": "Painting and wall covering contractors",
  "561730": "Landscaping services",
  "561720": "Janitorial services",
  "561710": "Exterminating and pest control services",
  "561622": "Locksmiths",
  "484210": "Used household and office goods moving",
  "621210": "Offices of dentists",
  "621310": "Offices of chiropractors",
  "541110": "Offices of lawyers",
  "5412": "Accounting, tax preparation, bookkeeping, and payroll services",
  "524210": "Insurance agencies and brokerages",
  "531210": "Offices of real estate agents and brokers",
  "541940": "Veterinary services",
  "722511": "Full-service restaurants",
  "812112": "Beauty salons",
  "812111": "Barber shops",
  "811111": "General automotive repair",
  "311811": "Retail bakeries",
  "453110": "Florists",
  "713940": "Fitness and recreational sports centers",
};

export const meta = {
  name: `County Business Patterns ${YEAR}`,
  urls: [`https://api.census.gov/data/${YEAR}/cbp`],
  industries: INDUSTRIES,
  note:
    "Establishments by NAICS 2017 code. Since reference year 2017 the Census Bureau publishes a cell only when it has three or more establishments " +
    "(census.gov, County Business Patterns methodology), so a place missing from an industry has \"none published\": it may have none, one or two. " +
    "Never read a missing cell as zero.",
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
