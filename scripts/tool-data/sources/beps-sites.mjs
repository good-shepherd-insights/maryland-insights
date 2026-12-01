// Every building on MDE's BEPS covered-buildings estimate, one compact row each, for the BEPS Help address check.
import { COUNTIES, count, get, withQuery } from "../lib.mjs";
import { canonicalJurs } from "./beps.mjs";

const DATASET = "https://opendata.maryland.gov/resource/b6vg-xryq.json";
const VIEW = "https://opendata.maryland.gov/api/views/b6vg-xryq.json";

export const meta = {
  name: "Maryland BEPS Covered Buildings (Maryland Department of the Environment)",
  urls: ["https://opendata.maryland.gov/d/b6vg-xryq"],
  note:
    "MDE's estimate of covered buildings, built from property records; not the official list. Owners confirm coverage by Unique Building ID in MDE's BEPS portal. " +
    "Each row: [UBID, address, city, ZIP, county FIPS or null, estimated use type, estimated floor area (sq ft), latitude, longitude]. " +
    "Latitude and longitude are the centre of the UBID's Open Location Code (the building footprint's centre); footprints are dropped.",
};

const ALPHABET = "23456789CFGHJMPQRVWX";

/**
 * The centre of an Open Location Code (the first part of a UBID, "87F49HMP+H2W"), or null when it isn't one.
 * Pairs of digits refine latitude then longitude (20, 1, 0.05, 0.0025, 0.000125 degrees); digits after
 * the tenth are grid refinements (5 rows by 4 columns each).
 */
export function olcCenter(code) {
  const clean = String(code ?? "").toUpperCase().replace("+", "");
  if (clean.length < 10 || [...clean].some((ch) => !ALPHABET.includes(ch))) return null;
  let lat = -90;
  let lng = -180;
  let res = 20;
  for (let i = 0; i < 10; i += 2) {
    lat += ALPHABET.indexOf(clean[i]) * res;
    lng += ALPHABET.indexOf(clean[i + 1]) * res;
    if (i < 8) res /= 20;
  }
  let latRes = res;
  let lngRes = res;
  for (const ch of clean.slice(10)) {
    const d = ALPHABET.indexOf(ch);
    latRes /= 5;
    lngRes /= 4;
    lat += Math.floor(d / 4) * latRes;
    lng += (d % 4) * lngRes;
  }
  return [Number((lat + latRes / 2).toFixed(6)), Number((lng + lngRes / 2).toFixed(6))];
}

const text = (v) => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return s || null;
};

export async function pull() {
  const known = new Set(COUNTIES.map((c) => c.jurs));
  const fipsOf = new Map(COUNTIES.map((c) => [c.jurs, c.fips]));
  const view = await get(VIEW);
  const rows = await get(withQuery(DATASET, { $select: "ubid_combi,first_addr,first_city,first_zipc,jurscode,espm_prope,mde_sf", $order: "objectid", $limit: "50000" }));
  const out = rows.map((r) => {
    const ubid = text(r.ubid_combi);
    const at = olcCenter(ubid?.split("-")[0]);
    const jurs = canonicalJurs(r.jurscode, known);
    return [ubid, text(r.first_addr), text(r.first_city), text(r.first_zipc), jurs ? fipsOf.get(jurs) : null, text(r.espm_prope), count(r.mde_sf), at?.[0] ?? null, at?.[1] ?? null];
  });
  return { updated: new Date(view.rowsUpdatedAt * 1000).toISOString().slice(0, 10), rows: out };
}
