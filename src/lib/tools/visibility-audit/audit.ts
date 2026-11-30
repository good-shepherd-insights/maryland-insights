/**
 * Tool 07, visibility audit: the pure logic behind the page and its script. The visitor's side
 * comes from /api/tool-scan (listing checks and map rank) and /api/tool-sitepages (area pages on
 * their site); the market side from /tools/data/<fips>.json. Nothing here touches the DOM, the
 * network or the data files, so the browser script and the tests share it.
 */
import type { CountyPayload, CountyZip } from "../county";
import { shareOf } from "../format";
import { SCAN_LIMITS, auditCounts, parseZipList, rankSummary, type RankPoint, type ScanResult } from "../scan-query";
import { pagesSummary, type SitePagesResult } from "../sitepages";

export const MAX_ZIPS = SCAN_LIMITS.maxZips;

/** Copy keys for each trade, from its NAICS code: the select label and the phrase searched on Google (./copy). */
export { phraseKey, tradeKey } from "./copy";

/** ZIP codes grouped by the county holding most of their land: the page embeds this, not the data. */
export type ZipIndex = Record<string, string[]>;

export function zipIndex(zips: ReadonlyArray<{ zip: string; county: string }>): ZipIndex {
  const out: ZipIndex = {};
  for (const z of [...zips].sort((a, b) => a.zip.localeCompare(b.zip))) (out[z.county] ??= []).push(z.zip);
  return out;
}

/** The county FIPS a ZIP belongs to, or null for a code the data does not know. */
export function countyOf(index: ZipIndex, zip: string): string | null {
  for (const [fips, list] of Object.entries(index)) if (list.includes(zip)) return fips;
  return null;
}

export type ZipCheck = { ok: true; zips: string[] } | { ok: false; error: "empty" | "invalid" | "too-many" | "unknown"; unknown: string[] };

/** The ZIPs a visitor typed: 1 to MAX_ZIPS five-digit Maryland codes the data knows. */
export function checkZips(value: string, index: ZipIndex): ZipCheck {
  const list = parseZipList(value);
  if (!list.ok) return { ok: false, error: list.error, unknown: [] };
  if (list.zips.length === 0) return { ok: false, error: "empty", unknown: [] };
  const unknown = list.zips.filter((z) => countyOf(index, z) === null);
  if (unknown.length) return { ok: false, error: "unknown", unknown };
  return { ok: true, zips: list.zips };
}

/** The counties whose data files hold these ZIPs, most ZIPs first (ties in FIPS order). */
export function countiesFor(zips: readonly string[], index: ZipIndex): string[] {
  const count = new Map<string, number>();
  for (const z of zips) {
    const fips = countyOf(index, z);
    if (fips) count.set(fips, (count.get(fips) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([fips]) => fips);
}

/* ---------- market ---------- */

export type MarketRow = {
  zip: string;
  county: string;
  homes: number | null;
  pre1980: number | null;
  owner: number | null;
  /** Establishments of the trade in the ZIP; null when none is published for it. */
  firms: number | null;
};

/** A sum of the known values: null when none is known, and how many were missing. */
export function sumKnown(values: ReadonlyArray<number | null | undefined>): { total: number | null; missing: number } {
  const known = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  return { total: known.length ? known.reduce((a, b) => a + b, 0) : null, missing: values.length - known.length };
}

const firmsOf = (firms: CountyZip["firms"] | undefined, naics: string): number | null => {
  const v = firms?.[naics];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};

/** One row per chosen ZIP, from the county files that hold them (a ZIP missing from them has null figures). */
export function marketRows(zips: readonly string[], payloads: readonly CountyPayload[], naics: string): MarketRow[] {
  const byZip = new Map<string, CountyZip>();
  for (const p of payloads) for (const z of p.zips) if (!byZip.has(z.zip) || !z.partial) byZip.set(z.zip, z);
  return zips.map((zip) => {
    const z = byZip.get(zip);
    return {
      zip,
      county: z?.county ?? "",
      homes: z?.homes?.units ?? null,
      pre1980: z?.homes?.pre1980 ?? null,
      owner: z?.homes?.owner ?? null,
      firms: z ? firmsOf(z.firms, naics) : null,
    };
  });
}

export type MarketTotals = Record<"homes" | "pre1980" | "owner" | "firms", { total: number | null; missing: number }> & {
  /** Owner-occupied homes as a whole percent of homes, over ZIPs with both figures. */
  ownerShare: number | null;
};

export function marketTotals(rows: readonly MarketRow[]): MarketTotals {
  const both = rows.filter((r) => r.owner !== null && r.homes !== null);
  return {
    homes: sumKnown(rows.map((r) => r.homes)),
    pre1980: sumKnown(rows.map((r) => r.pre1980)),
    owner: sumKnown(rows.map((r) => r.owner)),
    firms: sumKnown(rows.map((r) => r.firms)),
    ownerShare: both.length ? shareOf(sumKnown(both.map((r) => r.owner)).total, sumKnown(both.map((r) => r.homes)).total) : null,
  };
}

export type CountyContext = { fips: string; name: string; firms: number | null; homes: number | null; homesPerFirm: number | null };

/** The trade's firms in a county against its homes, for the line under the market figures. */
export function countyContext(payload: CountyPayload, naics: string): CountyContext {
  const firms = firmsOf(payload.county.firms, naics);
  const homes = payload.county.homes?.units ?? null;
  return {
    fips: payload.county.fips,
    name: payload.county.name,
    firms,
    homes,
    homesPerFirm: firms !== null && firms > 0 && homes !== null ? Math.round(homes / firms) : null,
  };
}

/* ---------- the visitor's own visibility ---------- */

export type Visibility = {
  checksPassed: number;
  checksTotal: number;
  /** Mean position where the listing was found, one decimal; null when it was found nowhere. */
  avgRank: number | null;
  found: number;
  checked: number;
  failed: number;
  depth: number;
  reviews: number;
  rating: number | null;
};

export function visibilityOf(scan: ScanResult): Visibility {
  const counts = auditCounts(scan.checks);
  const sum = rankSummary(scan.rank.points);
  const ranks = scan.rank.points.filter((p) => p.ok && p.rank !== null).map((p) => p.rank as number);
  const reviews = scan.checks.find((c) => c.id === "reviews");
  return {
    checksPassed: counts.passed,
    checksTotal: counts.total,
    avgRank: ranks.length ? Math.round((10 * ranks.reduce((a, b) => a + b, 0)) / ranks.length) / 10 : null,
    found: sum.found,
    checked: sum.checked,
    failed: sum.failed,
    depth: scan.rank.depth,
    reviews: reviews && reviews.id === "reviews" ? reviews.count : 0,
    rating: reviews && reviews.id === "reviews" ? reviews.rating : null,
  };
}

/** Rank by ZIP from a scan, for the ZIP table. */
export function rankByZip(points: readonly RankPoint[]): Map<string, RankPoint> {
  return new Map(points.map((p) => [p.zip, p]));
}

/** Pages found per ZIP and across towns and counties. */
export function pagesOf(site: SitePagesResult): ReturnType<typeof pagesSummary> & { byZip: Map<string, string[]> } {
  return { ...pagesSummary(site), byZip: new Map(site.zips.map((z) => [z.zip, z.pages])) };
}

/** Firms totals: how many chosen ZIPs have no published firm count (CBP publishes only 3 or more). */
export const unpublishedFirms = (rows: readonly MarketRow[]): number => rows.filter((r) => r.firms === null).length;

/**
 * Hosts that are platforms, not a business's own site: a listing whose "website" is a social page or
 * a link page is not read as the business's site (its sitemaps would be the platform's).
 */
export const PLATFORM_HOSTS = ["facebook.com", "fb.com", "instagram.com", "linktr.ee", "yelp.com", "nextdoor.com", "x.com", "twitter.com", "tiktok.com", "youtube.com", "linkedin.com", "angi.com", "homeadvisor.com", "thumbtack.com", "bbb.org", "google.com", "g.page"];
export function isPlatformHost(host: string | null | undefined): boolean {
  if (!host) return false;
  const h = host.toLowerCase().replace(/^www\./, "");
  return PLATFORM_HOSTS.some((p) => h === p || h.endsWith(`.${p}`));
}

/** A page address shown without its scheme, "www." and trailing slash. */
export function shortUrl(url: string): string {
  return url.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\/$/, "");
}
