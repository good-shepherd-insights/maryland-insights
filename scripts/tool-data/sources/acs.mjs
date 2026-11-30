// Homes, home age, ownership, income and internet access, by ZIP area and county.
import { STATE_FIPS, census, count, isMarylandZip } from "../lib.mjs";

const YEAR = 2024;
const VARS = {
  units: "B25001_001E",
  occupied: "B25003_001E",
  owner: "B25003_002E",
  income: "B19013_001E",
  households: "B28002_001E",
  cellOnly: "B28002_006E",
  builtTotal: "B25034_001E",
};
const BUILT_BEFORE_1980 = ["B25034_007E", "B25034_008E", "B25034_009E", "B25034_010E", "B25034_011E"];

export const meta = {
  name: `American Community Survey ${YEAR - 4}–${YEAR} 5-year estimates`,
  urls: [`https://api.census.gov/data/${YEAR}/acs/acs5`],
  tables: ["B25001", "B25003", "B25034", "B19013", "B28002"],
  note:
    "pre1980 sums homes built in 1979 or earlier. null means the Census Bureau published no estimate. " +
    "Median household income (B19013) is top- and bottom-coded: the API's jam value 250001 means \"$250,000 or more\" and 2499 means \"$2,500 or less\" " +
    "(ACS Summary File handbook, table 5.2), so income holds 250000 with incomeCapped true, or 2500 with incomeFloored true; never print them as exact.",
  incomeTop: 250000,
  incomeBottom: 2500,
};

/** B19013 jam values (census.gov ACS Summary File handbook 2021, table 5.2 "Jam Values for Medians"). */
export const INCOME_JAM = { top: { jam: 250001, value: 250000 }, bottom: { jam: 2499, value: 2500 } };

/** Median income as stored: the value, and whether it is the open-ended top or bottom interval. */
export function income(value) {
  const n = count(value);
  if (n === INCOME_JAM.top.jam) return { income: INCOME_JAM.top.value, incomeCapped: true, incomeFloored: false };
  if (n === INCOME_JAM.bottom.jam) return { income: INCOME_JAM.bottom.value, incomeCapped: false, incomeFloored: true };
  return { income: n, incomeCapped: false, incomeFloored: false };
}

export function record(row) {
  const out = Object.fromEntries(Object.entries(VARS).map(([k, v]) => [k, count(row[v])]));
  Object.assign(out, income(row[VARS.income]));
  const parts = BUILT_BEFORE_1980.map((v) => count(row[v]));
  out.pre1980 = parts.includes(null) ? null : parts.reduce((a, b) => a + b, 0);
  return out;
}

export async function pull() {
  const get = [...Object.values(VARS), ...BUILT_BEFORE_1980].join(",");
  const [zipRows, countyRows] = await Promise.all([
    census(`${YEAR}/acs/acs5`, { get, for: "zip code tabulation area:*" }),
    census(`${YEAR}/acs/acs5`, { get, for: "county:*", in: `state:${STATE_FIPS}` }),
  ]);
  const zips = {};
  for (const r of zipRows) if (isMarylandZip(r["zip code tabulation area"])) zips[r["zip code tabulation area"]] = record(r);
  const counties = Object.fromEntries(countyRows.map((r) => [r.county, record(r)]));
  return { zips, counties };
}
