// Buildings covered by Maryland's Building Energy Performance Standards, by county and type.
import { COUNTIES, count, get, withQuery } from "../lib.mjs";

const DATASET = "https://opendata.maryland.gov/resource/b6vg-xryq.json";
const VIEW = "https://opendata.maryland.gov/api/views/b6vg-xryq.json";
const LARGEST = 10;

export const meta = {
  name: "Maryland BEPS Covered Buildings (Maryland Department of the Environment)",
  urls: ["https://opendata.maryland.gov/d/b6vg-xryq"],
  note: "Jurisdiction codes the dataset does not tie to one county are kept under `unassigned`, as published.",
};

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
  for (const r of byCounty) {
    if (known.has(r.jurscode)) counties[r.jurscode] = { buildings: Number(r.n), types: {}, largest: [] };
    else unassigned[r.jurscode ?? "(blank)"] = Number(r.n);
  }
  for (const r of byType) if (counties[r.jurscode]) counties[r.jurscode].types[r.espm_prope ?? "Not recorded"] = Number(r.n);

  await Promise.all(
    Object.keys(counties).map(async (jurs) => {
      const rows = await soda({ $select: "first_addr,first_city,first_zipc,espm_prope,mde_sf", $where: `jurscode='${jurs}'`, $order: "mde_sf::number DESC", $limit: String(LARGEST) });
      counties[jurs].largest = rows.map((r) => ({ address: r.first_addr ?? null, city: r.first_city ?? null, zip: r.first_zipc ?? null, type: r.espm_prope ?? null, sqft: count(r.mde_sf) }));
    }),
  );

  return { total: Number(total), updated: new Date(view.rowsUpdatedAt * 1000).toISOString().slice(0, 10), counties, unassigned };
}
