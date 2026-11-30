/**
 * The shape of one listing scan (GET /api/tool-scan), shared by the route, src/lib/tools/scan.ts
 * and any tool's browser script. Pure: no data files, no network, so scripts can import it.
 *
 *   /api/tool-scan?place=<Google place id>&q=<search phrase>[&zips=20850,20852][&county=031]
 *
 * Without `zips` or `county`, the rank check uses the ZIP areas of the county the listing's
 * address is in. Build the address with scanPath() so equal scans share one CDN cache entry.
 */
import { cleanText } from "./http";

export const SCAN_LIMITS = {
  /** Most ZIPs a visitor may list. */
  maxZips: 12,
  /** Safety cap on a county's search points (Maryland's largest county has fewer). */
  maxCountyPoints: 60,
  /** Results Google returns per Text Search page, and so the deepest rank the check can see. */
  depth: 20,
  /** Radius of the locationBias circle around each ZIP center, in meters. */
  radiusM: 5000,
  /** Text Search calls in flight at once. */
  concurrency: 8,
  /**
   * Total time for a scan, in ms: searches not started by (budget - one search timeout) are skipped and
   * shown as not checked, so the route answers before the host's function limit (Montgomery has ~48 points).
   */
  budgetMs: 25000,
  phraseMin: 2,
  phraseMax: 80,
} as const;

export const PLACE_ID = /^[A-Za-z0-9_-]{10,90}$/;
const ZIP = /^\d{5}$/;
const FIPS = /^\d{3}$/;

export type ScanQuery = {
  place: string;
  /** Normalised: trimmed, single spaces, lower case. */
  phrase: string;
  /** ZIPs the visitor listed, sorted and distinct; null to use a county's ZIPs. */
  zips: string[] | null;
  /** County FIPS whose ZIPs to search; null to use the listing's own county. */
  county: string | null;
};

/** One search phrase in its canonical form, or null when it is too short or too long. */
export function normalizePhrase(value: unknown): string | null {
  const v = cleanText(value, 200)?.replace(/\s+/g, " ").toLowerCase() ?? null;
  return v && v.length >= SCAN_LIMITS.phraseMin && v.length <= SCAN_LIMITS.phraseMax ? v : null;
}

/**
 * Longest ZIP list a visitor may type (the fields' maxlength), shared by every tool that takes one.
 * Generous on purpose: a browser trims pasted text to maxlength, so a tight cap would cut a long
 * list silently; parseZipList() counts the ZIPs and says when there are too many.
 */
export const ZIP_LIST_MAX_CHARS = SCAN_LIMITS.maxZips * 16;

export type ZipList = { ok: true; zips: string[] } | { ok: false; error: "invalid" | "too-many" };

/**
 * ZIP codes typed by a visitor ("20850, 20852 20854"), sorted and distinct. Empty input is an
 * empty list (use the county). Anything that is not a five-digit code is invalid.
 */
export function parseZipList(value: unknown): ZipList {
  if (value === null || value === undefined) return { ok: true, zips: [] };
  if (typeof value !== "string") return { ok: false, error: "invalid" };
  const parts = value.split(/[\s,;]+/).filter(Boolean);
  if (parts.some((p) => !ZIP.test(p))) return { ok: false, error: "invalid" };
  const zips = [...new Set(parts)].sort();
  if (zips.length > SCAN_LIMITS.maxZips) return { ok: false, error: "too-many" };
  return { ok: true, zips };
}

/**
 * The scan a query string asks for, or null when any parameter is malformed. Checks shape only;
 * the route also checks that each ZIP and county is one the data knows (see scan.ts).
 */
export function parseScanQuery(params: URLSearchParams): ScanQuery | null {
  const place = params.get("place") ?? "";
  if (!PLACE_ID.test(place)) return null;
  const phrase = normalizePhrase(params.get("q"));
  if (!phrase) return null;
  let zips: string[] | null = null;
  if (params.has("zips")) {
    const list = parseZipList(params.get("zips"));
    if (!list.ok || list.zips.length === 0) return null;
    zips = list.zips;
  }
  let county: string | null = null;
  if (params.has("county")) {
    county = params.get("county") ?? "";
    if (!FIPS.test(county)) return null;
  }
  return { place, phrase, zips, county };
}

/** The canonical address of a scan, so the CDN caches one copy per distinct scan. */
export function scanPath(query: ScanQuery, base = "/api/tool-scan"): string {
  const params = new URLSearchParams({ place: query.place, q: query.phrase });
  if (query.zips?.length) params.set("zips", [...new Set(query.zips)].sort().join(","));
  if (query.county) params.set("county", query.county);
  return `${base}?${params.toString()}`;
}

/* ---------- the answer ---------- */

/** Audit checks read from the public listing. */
export const DATA_CHECKS = ["status", "category", "hours", "photos", "website", "reviews", "reviewLink"] as const;
/**
 * Checks the scan cannot make: the facts are public on the listing, but the Places API does not return them;
 * only Google's Business Profile APIs do, with the owner's sign-in.
 */
export const SIGNIN_CHECKS = ["serviceArea", "posts", "replies"] as const;
export type CheckId = (typeof DATA_CHECKS)[number] | (typeof SIGNIN_CHECKS)[number];

/** Why the status check failed: Google's businessStatus, or none given. */
export type StatusDetail = "temporary" | "permanent" | "future" | "unknown";

export type Check =
  | { id: "status"; state: "pass" | "fail"; detail: StatusDetail | null }
  | { id: "category"; state: "pass" | "fail"; label: string | null }
  | { id: "hours"; state: "pass" | "fail" }
  | { id: "photos"; state: "pass" | "fail"; count: number; capped: boolean }
  | { id: "website"; state: "pass" | "fail"; host: string | null }
  | { id: "reviews"; state: "pass" | "fail"; count: number; rating: number | null }
  | { id: "reviewLink"; state: "pass" | "fail" }
  | { id: (typeof SIGNIN_CHECKS)[number]; state: "signin" };

export type RankPoint = {
  zip: string;
  /** FIPS of the county holding most of the ZIP's land, and its name. */
  county: string;
  countyName: string;
  /** Households in the ZIP (ACS), for weighing where a rank matters; null when none is published. */
  households: number | null;
  /** 1-based position of the listing among the results, or null when it is not in them. */
  rank: number | null;
  /** False when Google did not answer for this point; rank is then null and unknown. */
  ok: boolean;
};

export type ScanResult = {
  place: {
    id: string;
    name: string | null;
    address: string | null;
    /** The listing's ZIP and county, when its address gives them and they are in Maryland. */
    zip: string | null;
    county: string | null;
    mapsUri: string | null;
  };
  checks: Check[];
  /** Google's "write a review" link for the listing. */
  reviewUri: string | null;
  rank: {
    phrase: string;
    /** Where the search points came from; null when no area could be found (list ZIPs). */
    area: "zips" | "county" | "listing" | null;
    county: string | null;
    countyName: string | null;
    radiusM: number;
    depth: number;
    points: RankPoint[];
  };
};

/** Error codes the route answers with (see src/lib/tools/http.ts). */
export type ScanError = "bad-request" | "not-found" | "rate-limited" | "upstream-failed" | "not-configured";

/**
 * The positions shown as the top band (highlighted, and counted in the summary): Google's map pack shows
 * three listings. Copy names the band with a {top} token filled from this, never with a written number.
 */
export const RANK_TOP = 3;
/** The second band's last position (the first page of a typical list of results). */
export const RANK_NEAR = 10;

/** Rank band for display: top RANK_TOP ("top3"), up to RANK_NEAR, up to the depth, not found, or not checked. */
export type RankBand = "top3" | "top10" | "top20" | "none" | "failed";
export function rankBand(point: Pick<RankPoint, "rank" | "ok">): RankBand {
  if (!point.ok) return "failed";
  if (point.rank === null) return "none";
  return point.rank <= RANK_TOP ? "top3" : point.rank <= RANK_NEAR ? "top10" : "top20";
}

/** Counts behind the rank summary. `top3` counts points in the top RANK_TOP (`top` says how many that is). */
export function rankSummary(points: readonly RankPoint[]): { checked: number; found: number; top3: number; failed: number; top: number } {
  const checked = points.filter((p) => p.ok);
  return {
    checked: checked.length,
    found: checked.filter((p) => p.rank !== null).length,
    top3: checked.filter((p) => p.rank !== null && p.rank <= RANK_TOP).length,
    failed: points.length - checked.length,
    top: RANK_TOP,
  };
}

/** Passed checks out of those the public listing can answer (the "signin" ones are left out). */
export function auditCounts(checks: readonly Check[]): { passed: number; total: number } {
  const data = checks.filter((c) => c.state !== "signin");
  return { passed: data.filter((c) => c.state === "pass").length, total: data.length };
}
