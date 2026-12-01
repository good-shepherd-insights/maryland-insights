/**
 * Google Profile Audit (tool folder local-seo-checks): the pure logic behind the ZIP Codes filled in
 * from the Google listing, the rank map and the result lists. No DOM, no network, so the page script
 * and the tests share it. Map data: public/tools/geo/<county fips>.json, built by
 * scripts/tool-data/zip-shapes.py (Census TIGERweb shapes, GeoNames postal town names).
 */
import { RANK_TOP, rankBand, type RankBand, type RankPoint } from "../scan-query";

/** How many ZIP Codes are filled in around the listing. */
export const NEAR_COUNT = 8;

export type GeoZip = { zip: string; name: string | null; county: string; center: number[] | null; rings: number[][] };
export type GeoFile = { county: { fips: string; name: string; rings: number[][] }; zips: GeoZip[] };
export type Point = { lat: number; lng: number };

/** Path of a county's map file. */
export const geoPath = (fips: string) => `/tools/geo/${fips}.json`;

/** A map file's shape check: the browser only draws what it can read. */
export function readGeo(body: unknown): GeoFile | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Partial<GeoFile>;
  if (!b.county || typeof b.county.fips !== "string" || !Array.isArray(b.county.rings) || !Array.isArray(b.zips)) return null;
  return b as GeoFile;
}

/** The ZIP Codes offered for a county: those with most of their land in it and a center, by code. */
export function countyZips(geo: GeoFile): GeoZip[] {
  return geo.zips.filter((z) => z.county === geo.county.fips && z.center?.length === 2).sort((a, b) => a.zip.localeCompare(b.zip));
}

/** Distance in kilometers between two points (haversine). */
export function km(a: Point, b: Point): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * The ZIP Codes to fill in: the listing's own ZIP Code first (when it is offered), then the others
 * by distance from the listing's point to each ZIP Code's center, `count` in all, sorted by code.
 * With no point, the own ZIP Code's center stands in; with neither, nothing is picked.
 */
export function pickNearZips(offered: readonly GeoZip[], home: { zip: string | null; location: Point | null }, count = NEAR_COUNT): string[] {
  const own = home.zip ? offered.find((z) => z.zip === home.zip) : undefined;
  const from = home.location ?? (own?.center ? { lat: own.center[0], lng: own.center[1] } : null);
  if (!from) return [];
  const rest = offered
    .filter((z) => z !== own && z.center?.length === 2)
    .map((z) => ({ zip: z.zip, d: km(from, { lat: (z.center as number[])[0], lng: (z.center as number[])[1] }) }))
    .sort((a, b) => a.d - b.d || a.zip.localeCompare(b.zip))
    .map((z) => z.zip);
  return [...(own ? [own.zip] : []), ...rest].slice(0, Math.max(0, count)).sort();
}

/** Rank points best first: positions in order, then not in the results, then not answered; ties by ZIP. */
export function bestFirst<T extends Pick<RankPoint, "zip" | "rank" | "ok">>(points: readonly T[]): T[] {
  const key = (p: T) => (!p.ok ? 2e3 : p.rank === null ? 1e3 : p.rank);
  return [...points].sort((a, b) => key(a) - key(b) || a.zip.localeCompare(b.zip));
}

/** The map's colour class for a band ("top3" is gold: Google's map box shows RANK_TOP listings). */
export const BAND_CLASS: Record<RankBand, string> = { top3: "is-top", top10: "is-near", top20: "is-deep", none: "is-none", failed: "is-failed" };
export { RANK_TOP, rankBand };

/* ---------- the map ---------- */

export type Frame = { width: number; height: number; x: (lng: number) => number; y: (lat: number) => number };

/**
 * A flat projection that fits `rings` (flat [lng, lat, ...] lists) into `width` pixels with `pad` on
 * each side. Longitude is scaled by the cosine of the middle latitude, which keeps a county's shape.
 */
export function frameFor(rings: readonly number[][], width: number, pad = 12): Frame {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const r of rings) for (let i = 0; i + 1 < r.length; i += 2) {
    minX = Math.min(minX, r[i]); maxX = Math.max(maxX, r[i]);
    minY = Math.min(minY, r[i + 1]); maxY = Math.max(maxY, r[i + 1]);
  }
  if (!Number.isFinite(minX)) return { width, height: width, x: () => width / 2, y: () => width / 2 };
  const k = Math.cos((((minY + maxY) / 2) * Math.PI) / 180);
  const spanX = Math.max((maxX - minX) * k, 1e-9);
  const spanY = Math.max(maxY - minY, 1e-9);
  const scale = (width - pad * 2) / spanX;
  const height = Math.round(spanY * scale + pad * 2);
  return { width, height, x: (lng) => pad + (lng - minX) * k * scale, y: (lat) => pad + (maxY - lat) * scale };
}

/** An SVG path for rings in a frame (one sub-path per ring; draw with fill-rule evenodd for holes). */
export function pathOf(rings: readonly number[][], f: Frame): string {
  return rings
    .map((r) => {
      let d = "";
      for (let i = 0; i + 1 < r.length; i += 2) d += `${i ? "L" : "M"}${f.x(r[i]).toFixed(1)},${f.y(r[i + 1]).toFixed(1)}`;
      return d ? `${d}Z` : "";
    })
    .join("");
}

/* ---------- words built from data ---------- */

const DAY_SHORT: Record<string, string> = { monday: "Mon", tuesday: "Tue", wednesday: "Wed", thursday: "Thu", friday: "Fri", saturday: "Sat", sunday: "Sun" };

/**
 * Google's seven opening-hours lines ("Monday: 7:00 AM – 5:00 PM") as one short line, runs of days
 * with the same hours joined ("Mon to Sat, 7:00 AM to 5:00 PM; Sun, Closed"). `to` joins a range.
 * Null when the lines are not in that form.
 */
export function hoursSummary(days: readonly string[], to = "to"): string | null {
  const rows = days.map((line) => {
    const m = /^([A-Za-z]+):\s*(.+)$/.exec(line.trim());
    const day = m ? DAY_SHORT[m[1].toLowerCase()] : undefined;
    return day && m ? { day, hours: m[2].replace(/\s*[–—-]\s*/g, ` ${to} `).replace(/ | /g, " ").trim() } : null;
  });
  if (rows.length === 0 || rows.some((r) => r === null)) return null;
  const runs: Array<{ from: string; last: string; hours: string }> = [];
  for (const r of rows as Array<{ day: string; hours: string }>) {
    const prev = runs.at(-1);
    if (prev && prev.hours === r.hours) prev.last = r.day;
    else runs.push({ from: r.day, last: r.day, hours: r.hours });
  }
  return runs.map((r) => `${r.from === r.last ? r.from : `${r.from} ${to} ${r.last}`}, ${r.hours}`).join("; ");
}

/** "A", "A and B", "A, B and C". */
export function joinNames(names: readonly string[], and = "and"): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} ${and} ${names.at(-1)}`;
}

/** A web address as shown: no scheme, no "www.", no trailing slash. */
export function shortUrl(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");
}

const slug = (name: string) => name.toLowerCase().replace(/['’.]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * Where a page for `town` could go, following the pattern of a page the site already has for another
 * town (".../locations/frederick-md" gives ".../locations/new-market-md"); null without such a page.
 */
export function suggestTownUrl(found: ReadonlyArray<{ name: string; url: string }>, town: string): string | null {
  for (const f of found) {
    const s = slug(f.name);
    const path = shortUrl(f.url);
    const variants = [s, s.replace(/^mount-/, "mt-"), s.replace(/^mt-/, "mount-")];
    for (const v of variants) {
      const at = path.toLowerCase().lastIndexOf(v);
      if (v && at > 0) return `${path.slice(0, at)}${slug(town)}${path.slice(at + v.length)}`;
    }
  }
  return null;
}

/** A title split around its highlighted words; the whole title in `before` when the words are not in it. */
export function markParts(title: string, mark: string): { before: string; mark: string; after: string } {
  const at = mark ? title.indexOf(mark) : -1;
  if (at < 0) return { before: title, mark: "", after: "" };
  // Punctuation straight after the highlight joins it, so it never sits detached after the box ("help ,").
  const rest = title.slice(at + mark.length);
  const punct = /^[,.:;!?)]+/.exec(rest)?.[0] ?? "";
  return { before: title.slice(0, at), mark: mark + punct, after: rest.slice(punct.length) };
}
