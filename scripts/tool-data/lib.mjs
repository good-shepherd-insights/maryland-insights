// Shared helpers for the tool-data sources. Each source imports only what it needs.
import { readFileSync } from "node:fs";

export const STATE_FIPS = "24";

/** Maryland ZIP codes and ZCTAs run 20600–21999. */
export const isMarylandZip = (zip) => /^2(0[6-9]|1\d)\d\d$/.test(zip);

/** The site's one county list: name, FIPS code, SDAT jurisdiction code (used by the parcel and BEPS services). */
export const COUNTIES = JSON.parse(readFileSync(new URL("../../src/lib/pages/counties.json", import.meta.url), "utf8")).map(({ name, fips, jurs }) => ({
  fips,
  jurs,
  name: name.startsWith("Baltimore ") ? name : `${name} County`,
}));

/** Fetch with retries. `as` is "json", "text" or "buffer". */
export async function get(url, { as = "json", tries = 4 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (as === "json") return await res.json();
      if (as === "text") return await res.text();
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (attempt >= tries) throw new Error(`${url.split("?")[0]}: ${err.message}`);
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}

export const withQuery = (base, params) => `${base}?${new URLSearchParams(params)}`;

/** A Census API call, returned as an array of row objects keyed by column name. */
export async function census(path, params) {
  const key = process.env.CENSUS_API_KEY;
  if (!key) throw new Error("Set CENSUS_API_KEY.");
  const [head, ...rows] = await get(withQuery(`https://api.census.gov/data/${path}`, { ...params, key }));
  return rows.map((row) => Object.fromEntries(head.map((name, i) => [name, row[i]])));
}

/** A non-negative number, or null. Census marks missing estimates with large negative codes. */
export function count(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
