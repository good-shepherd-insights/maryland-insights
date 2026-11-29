// Which county each ZIP area sits in, and its center point (used as a rank-check search point).
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STATE_FIPS, get } from "../lib.mjs";

const RELATIONSHIPS = "https://www2.census.gov/geo/docs/maps-data/data/rel2020/zcta520/tab20_zcta520_county20_natl.txt";
const CENTERS = "https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_Gaz_zcta_national.zip";

export const meta = {
  name: "Census 2020 ZCTA-to-county relationships and 2024 Gazetteer ZCTA centers",
  urls: [RELATIONSHIPS, CENTERS],
  note: "A ZIP area is assigned to the county holding most of its land; every county it touches is listed.",
};

const table = (text, sep) => {
  const [head, ...lines] = text.replace(/^﻿/, "").trim().split("\n");
  const cols = head.trim().split(sep);
  return lines.map((line) => Object.fromEntries(line.trim().split(sep).map((v, i) => [cols[i], v])));
};

export async function pull() {
  const land = {};
  for (const r of table(await get(RELATIONSHIPS, { as: "text" }), "|")) {
    if (!r.GEOID_ZCTA5_20 || !r.GEOID_COUNTY_20?.startsWith(STATE_FIPS)) continue;
    (land[r.GEOID_ZCTA5_20] ??= {})[r.GEOID_COUNTY_20.slice(2)] = Number(r.AREALAND_PART) || 0;
  }

  const dir = mkdtempSync(join(tmpdir(), "gazetteer-"));
  writeFileSync(join(dir, "centers.zip"), await get(CENTERS, { as: "buffer" }));
  const centers = {};
  for (const r of table(execFileSync("unzip", ["-p", join(dir, "centers.zip")], { maxBuffer: 64 << 20 }).toString(), "\t")) {
    if (land[r.GEOID]) centers[r.GEOID] = [Number(r.INTPTLAT), Number(r.INTPTLONG)];
  }

  const zips = {};
  for (const [zip, parts] of Object.entries(land)) {
    const counties = Object.keys(parts).sort((a, b) => parts[b] - parts[a]);
    zips[zip] = { county: counties[0], counties, center: centers[zip] ?? null };
  }
  return { zips };
}
