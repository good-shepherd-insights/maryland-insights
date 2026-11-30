// Buildings covered by Maryland's Building Energy Performance Standards, by county and type.
import { COUNTIES, count, get, withQuery } from "../lib.mjs";

const DATASET = "https://opendata.maryland.gov/resource/b6vg-xryq.json";
const VIEW = "https://opendata.maryland.gov/api/views/b6vg-xryq.json";
const LARGEST = 10;

export const meta = {
  name: "Maryland BEPS Covered Buildings (Maryland Department of the Environment)",
  urls: ["https://opendata.maryland.gov/d/b6vg-xryq"],
  note:
    "Jurisdiction codes the dataset does not tie to one county are kept under `unassigned`, as published. " +
    "One garbled code (\"ST.\u00c3\", a cut-off \"ST. MARY'S\") is counted under St. Mary's County (STMA): its rows are in Lexington Park (20653) and California (20619), ZIP areas wholly in St. Mary's County.",
};

/**
 * Codes the dataset garbles, mapped to the SDAT code they stand for. Checked against the rows (2026-11-30):
 * "ST.\u00c3" (bytes 53 54 2e c3 83, a cut-off mojibake of "ST. MARY'S") holds 4 rows, all self-storage
 * buildings at 22672 Three Notch Road, Lexington Park 20653 and 22465 Indian Bridge Rd, California 20619;
 * the 2020 ZCTA-to-county file puts both ZIP areas wholly in St. Mary's County (24037).
 * "BALT", "UNKN" and blank codes are not mapped: they are not verifiably one county.
 */
export const JURS_FIXES = { "ST.\u00c3": "STMA" };

/** The county code a row's jurisdiction code stands for, or null when it is not one county's. */
export function canonicalJurs(code, known = new Set(COUNTIES.map((c) => c.jurs))) {
  if (code && known.has(code)) return code;
  return (code && JURS_FIXES[code]) || null;
}

const quote = (s) => `'${String(s).replaceAll("'", "''")}'`;

const soda = (params) => get(withQuery(DATASET, params));

export async function pull() {
  const known = new Set(COUNTIES.map((c) => c.jurs));
  const [view, [{ count: total }], byCounty, byType] = await Promise.all([
    get(VIEW),
    soda({ $select: "count(*)" }),
    soda({ $select: "jurscode,count(*) AS n", $group: "jurscode", $limit: "100" }),
    soda({ $select: "jurscode,espm_prope,count(*) AS n", $group: "jurscode,espm_prope", $limit: "5000" }),
  ]);

  const counties = {};
  const unassigned = {};
  const codes = {};
  for (const r of byCounty) {
    const jurs = canonicalJurs(r.jurscode, known);
    if (!jurs) {
      unassigned[r.jurscode ?? "(blank)"] = Number(r.n);
      continue;
    }
    counties[jurs] ??= { buildings: 0, types: {}, largest: [] };
    counties[jurs].buildings += Number(r.n);
    (codes[jurs] ??= []).push(r.jurscode);
  }
  for (const r of byType) {
    const jurs = canonicalJurs(r.jurscode, known);
    if (!jurs || !counties[jurs]) continue;
    const type = r.espm_prope ?? "Not recorded";
    counties[jurs].types[type] = (counties[jurs].types[type] ?? 0) + Number(r.n);
  }

  await Promise.all(
    Object.keys(counties).map(async (jurs) => {
      const rows = await soda({ $select: "first_addr,first_city,first_zipc,espm_prope,mde_sf", $where: `jurscode in(${codes[jurs].map(quote).join(",")})`, $order: "mde_sf::number DESC", $limit: String(LARGEST) });
      counties[jurs].largest = rows.map((r) => ({ address: r.first_addr ?? null, city: r.first_city ?? null, zip: r.first_zipc ?? null, type: r.espm_prope ?? null, sqft: count(r.mde_sf) }));
    }),
  );

  return { total: Number(total), updated: new Date(view.rowsUpdatedAt * 1000).toISOString().slice(0, 10), counties, unassigned };
}
