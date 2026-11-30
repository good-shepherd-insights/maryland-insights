// Which county each ZIP area sits in, how much of its land each county holds, and its center point
// (used as a rank-check search point).
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STATE_FIPS, get } from "../lib.mjs";

const RELATIONSHIPS = "https://www2.census.gov/geo/docs/maps-data/data/rel2020/zcta520/tab20_zcta520_county20_natl.txt";
const CENTERS = "https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_Gaz_zcta_national.zip";
/** A ZIP area is kept only when at least this share of its land is in Maryland. */
export const MIN_MD_SHARE = 0.5;

export const meta = {
  name: "Census 2020 ZCTA-to-county relationships and 2024 Gazetteer ZCTA centers",
  urls: [RELATIONSHIPS, CENTERS],
  note:
    "Land shares count all of a ZIP area's land, in or out of Maryland: landShare gives each Maryland county's share (0 to 1) and mdShare their sum. " +
    `A ZIP area is kept only when at least ${MIN_MD_SHARE * 100}% of its land is in Maryland (so a Delaware ZIP area such as 19973, about 7% in Dorchester County, is left out), ` +
    "and is assigned to the Maryland county holding most of its land; every Maryland county it touches is listed. " +
    "Postal ZIP codes with no ZIP Code Tabulation Area (PO-box and single-address codes, such as 21522 Bittinger) are not in this file, so figures joined by ZIP area (sales, homes, firms) leave them out.",
};

const table = (text, sep) => {
  const [head, ...lines] = text.replace(/^﻿/, "").trim().split("\n");
  const cols = head.trim().split(sep);
  return lines.map((line) => Object.fromEntries(line.trim().split(sep).map((v, i) => [cols[i], v])));
};

const round4 = (n) => Math.round(n * 10000) / 10000;

/**
 * ZIP areas from relationship rows: each one's land per county, in and out of Maryland, turned into
 * shares of its whole land. ZIP areas mostly outside Maryland are left out.
 */
export function assign(rows, minShare = MIN_MD_SHARE) {
  const land = {};
  for (const r of rows) {
    const zip = r.GEOID_ZCTA5_20;
    if (!zip || !r.GEOID_COUNTY_20) continue;
    const z = (land[zip] ??= { total: 0, md: {} });
    const part = Number(r.AREALAND_PART) || 0;
    z.total += part;
    if (r.GEOID_COUNTY_20.startsWith(STATE_FIPS)) z.md[r.GEOID_COUNTY_20.slice(2)] = (z.md[r.GEOID_COUNTY_20.slice(2)] ?? 0) + part;
  }
  const zips = {};
  for (const [zip, { total, md }] of Object.entries(land)) {
    const counties = Object.keys(md).sort((a, b) => md[b] - md[a] || a.localeCompare(b));
    if (!counties.length || total <= 0) continue;
    const inMd = counties.reduce((s, c) => s + md[c], 0);
    if (inMd / total < minShare) continue;
    zips[zip] = {
      county: counties[0],
      counties,
      landShare: Object.fromEntries(counties.map((c) => [c, round4(md[c] / total)])),
      mdShare: round4(inMd / total),
    };
  }
  return zips;
}

export async function pull() {
  const zips = assign(table(await get(RELATIONSHIPS, { as: "text" }), "|"));

  const dir = mkdtempSync(join(tmpdir(), "gazetteer-"));
  writeFileSync(join(dir, "centers.zip"), await get(CENTERS, { as: "buffer" }));
  const centers = {};
  for (const r of table(execFileSync("unzip", ["-p", join(dir, "centers.zip")], { maxBuffer: 64 << 20 }).toString(), "\t")) {
    if (zips[r.GEOID]) centers[r.GEOID] = [Number(r.INTPTLAT), Number(r.INTPTLONG)];
  }
  for (const [zip, z] of Object.entries(zips)) zips[zip] = { county: z.county, counties: z.counties, center: centers[zip] ?? null, landShare: z.landShare, mdShare: z.mdShare };
  return { zips };
}
