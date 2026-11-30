/**
 * Server side of GET /api/tool-sitepages: reads a site's robots.txt and sitemaps directly (no paid
 * site reader) and matches their entries to the areas served. Every address, including each
 * redirect and each child sitemap, passes the site checks' SSRF guard first: homepage() from
 * src/lib/schemaCheck.ts for the address's shape, and isPrivate() from src/lib/serverFacts.ts for
 * every address its host resolves to.
 */
import { lookup as dnsLookup } from "node:dns/promises";
import { gunzipSync } from "node:zlib";
import { homepage } from "@/lib/schemaCheck";
import { isPrivate } from "@/lib/serverFacts";
import { countyByFips, zipByCode, zipsInCounty, type Zip } from "./data";
import { pool } from "./scan";
import {
  SITEPAGES_LIMITS as L,
  matchPages,
  parseSitePagesQuery,
  parseSitemap,
  robotsSitemaps,
  sitemapOrder,
  townName,
  words,
  type PlaceArea,
  type SitePagesQuery,
  type SitePagesResult,
  type SitemapEntry,
  type ZipArea,
} from "./sitepages";

export type Lookup = (host: string) => Promise<Array<{ address: string }>>;
export type ReadDeps = { fetch?: typeof fetch; lookup?: Lookup };

const UA = "Mozilla/5.0 (compatible; MarylandInsightsCheck/1.0; +https://marylandinsights.com)";
const defaultLookup: Lookup = (host) => dnsLookup(host, { all: true });

/** Why an address may not be read: its shape (blocked), its host's addresses (blocked), or no answer from DNS. */
export type Guard = "ok" | "blocked" | "unresolved";

/** The SSRF guard for one address: http(s), a public-looking host name, no port or credentials, public addresses only. */
export async function guard(url: URL, lookup: Lookup = defaultLookup): Promise<Guard> {
  if (url.protocol !== "https:" && url.protocol !== "http:") return "blocked";
  if (url.username || url.password || url.port) return "blocked";
  const home = homepage(`${url.protocol}//${url.hostname}/`);
  if (!home || home.hostname !== url.hostname) return "blocked";
  let all: Array<{ address: string }>;
  try {
    all = await lookup(url.hostname);
  } catch {
    return "unresolved";
  }
  if (all.length === 0) return "unresolved";
  return all.every((a) => !isPrivate(a.address)) ? "ok" : "blocked";
}

export type Fetched =
  | { ok: true; status: number; url: string; body: string; truncated: boolean }
  | { ok: false; reason: "blocked" | "unresolved" | "network" | "too-many-redirects" };

/** Read at most `max` bytes of a body; true when there was more. */
async function readCapped(res: Response, max: number): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  if (!res.body) return { bytes: new Uint8Array(await res.arrayBuffer()).slice(0, max), truncated: false };
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.length > max) {
      parts.push(value.slice(0, max - size));
      size = max;
      truncated = true;
      await reader.cancel().catch(() => {});
      break;
    }
    parts.push(value);
    size += value.length;
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    bytes.set(p, at);
    at += p.length;
  }
  return { bytes, truncated };
}

/** A gzip file (by its magic bytes, whatever the name or headers say) unpacked, else the bytes as text. */
export function decodeBody(bytes: Uint8Array, max: number = L.maxBytes): { text: string; truncated: boolean } {
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    try {
      const out = gunzipSync(bytes, { maxOutputLength: max });
      return { text: new TextDecoder().decode(out), truncated: false };
    } catch (error) {
      // A file over the cap or cut short: say so and read nothing from it.
      return { text: "", truncated: (error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" };
    }
  }
  return { text: new TextDecoder().decode(bytes), truncated: false };
}

/** GET one address, following redirects by hand so each hop passes the guard. */
export async function guardedGet(start: string, deps: ReadDeps = {}): Promise<Fetched> {
  const doFetch = deps.fetch ?? fetch;
  let url: URL;
  try {
    url = new URL(start);
  } catch {
    return { ok: false, reason: "blocked" };
  }
  for (let hop = 0; hop <= L.maxRedirects; hop++) {
    const checked = await guard(url, deps.lookup);
    if (checked !== "ok") return { ok: false, reason: checked };
    let res: Response;
    try {
      res = await doFetch(url.href, {
        redirect: "manual",
        headers: { "User-Agent": UA, Accept: "application/xml, text/xml, text/plain;q=0.9, */*;q=0.5" },
        signal: AbortSignal.timeout(L.timeoutMs),
      });
    } catch {
      return { ok: false, reason: "network" };
    }
    const to = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (to) {
      await res.body?.cancel().catch(() => {});
      try {
        url = new URL(to, url);
      } catch {
        return { ok: false, reason: "blocked" };
      }
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return { ok: true, status: res.status, url: url.href, body: "", truncated: false };
    }
    try {
      const raw = await readCapped(res, L.maxBytes);
      const decoded = decodeBody(raw.bytes);
      return { ok: true, status: res.status, url: url.href, body: decoded.text, truncated: raw.truncated || decoded.truncated };
    } catch {
      return { ok: false, reason: "network" };
    }
  }
  return { ok: false, reason: "too-many-redirects" };
}

export type ReadOutcome =
  | { ok: true; sitemaps: string[]; entries: SitemapEntry[]; truncated: boolean }
  | { ok: false; error: "blocked" | "unreachable" | "no-sitemap" };

/**
 * Every page a site's sitemaps list: robots.txt `Sitemap:` lines and /sitemap.xml, then the
 * sitemaps any index names, breadth first, within the caps. A sitemap that is missing, gzipped
 * and unreadable, or not a sitemap at all is skipped.
 */
export async function readSitemaps(host: string, deps: ReadDeps = {}): Promise<ReadOutcome> {
  const origin = `https://${host}`;
  const first = await guard(new URL(`${origin}/`), deps.lookup);
  if (first === "blocked") return { ok: false, error: "blocked" };
  if (first === "unresolved") return { ok: false, error: "unreachable" };

  const [robots, root] = await Promise.all([guardedGet(`${origin}/robots.txt`, deps), guardedGet(`${origin}/sitemap.xml`, deps)]);
  if (!robots.ok && !root.ok) return { ok: false, error: robots.reason === "blocked" && root.reason === "blocked" ? "blocked" : "unreachable" };

  const named = robots.ok && robots.status === 200 ? robotsSitemaps(robots.body, robots.url).slice(0, L.maxRobotsSitemaps) : [];
  const seen = new Set<string>();
  const read: string[] = [];
  const entries: SitemapEntry[] = [];
  const pageSeen = new Set<string>();
  let truncated = false;

  const take = (url: string, file: Extract<Fetched, { ok: true }>, queue: string[]) => {
    if (file.status !== 200) return;
    const parsed = parseSitemap(file.body);
    if (parsed.kind === "unknown") return;
    read.push(url);
    if (file.truncated) truncated = true;
    if (parsed.kind === "index") {
      for (const child of sitemapOrder(parsed.sitemaps)) if (!seen.has(child)) queue.push(child);
      return;
    }
    for (const page of parsed.pages) {
      if (pageSeen.has(page.url)) continue;
      if (entries.length >= L.maxPages) {
        truncated = true;
        return;
      }
      pageSeen.add(page.url);
      entries.push(page);
    }
  };

  let queue: string[] = [];
  const rootUrl = `${origin}/sitemap.xml`;
  for (const url of named) if (!seen.has(url) && url !== rootUrl) queue.push(url);
  seen.add(rootUrl);
  if (root.ok) take(rootUrl, root, queue);

  while (queue.length > 0) {
    const batch: string[] = [];
    for (const url of queue) {
      if (seen.has(url)) continue;
      seen.add(url);
      if (read.length + batch.length >= L.maxFiles) {
        truncated = true;
        break;
      }
      batch.push(url);
    }
    queue = [];
    if (batch.length === 0) break;
    const files = await pool(batch, L.concurrency, (url) => guardedGet(url, deps));
    files.forEach((file, i) => {
      if (file.ok) take(batch[i], file, queue);
    });
    if (read.length >= L.maxFiles && queue.some((u) => !seen.has(u))) {
      truncated = true;
      break;
    }
  }

  if (read.length === 0) return { ok: false, error: "no-sitemap" };
  return { ok: true, sitemaps: read, entries, truncated };
}

/** The ZIPs a query names, or a county's (mostly-in) ZIPs; null when one is unknown. */
export function zipsFor(query: SitePagesQuery): Zip[] | null {
  if (query.zips) {
    const out: Zip[] = [];
    for (const code of query.zips) {
      const z = zipByCode(code);
      if (!z) return null;
      out.push(z);
    }
    return out;
  }
  if (!query.county || !countyByFips(query.county)) return null;
  return zipsInCounty(query.county).sort((a, b) => a.zip.localeCompare(b.zip));
}

/** The areas to match: each ZIP, then each of their counties and its incorporated towns (deduplicated by words). */
export function areasFor(zips: readonly Zip[]): { zips: ZipArea[]; places: PlaceArea[] } {
  const counties = [...new Set(zips.map((z) => z.county))];
  const places: PlaceArea[] = [];
  const seen = new Set<string>();
  for (const fips of counties) {
    const county = countyByFips(fips);
    if (!county) continue;
    const add = (name: string, kind: PlaceArea["kind"]) => {
      const key = `${fips}:${words(name).join(" ")}`;
      if (!name || seen.has(key) || words(name).length === 0) return;
      seen.add(key);
      places.push({ name, kind, county: fips });
    };
    add(county.name, "county");
    for (const town of county.towns) add(townName(town.jurisdiction), "town");
  }
  return { zips: zips.map((z) => ({ zip: z.zip, county: z.county })), places };
}

export type SitePagesOutcome = { ok: true; result: SitePagesResult } | { ok: false; error: "bad-request" | "not-found" | "upstream-failed" };

/** Resolve a query string against the data, or null when it is malformed or names an unknown ZIP or county. */
export function resolveSitePagesQuery(params: URLSearchParams): { query: SitePagesQuery; zips: Zip[] } | null {
  const query = parseSitePagesQuery(params);
  if (!query) return null;
  const zips = zipsFor(query);
  return zips && zips.length > 0 ? { query, zips } : null;
}

/** Read the site and match its pages to the areas. */
export async function runSitePages(query: SitePagesQuery, zips: readonly Zip[], deps: ReadDeps = {}): Promise<SitePagesOutcome> {
  const read = await readSitemaps(query.site, deps);
  if (!read.ok) return { ok: false, error: read.error === "blocked" ? "bad-request" : read.error === "no-sitemap" ? "not-found" : "upstream-failed" };
  const areas = areasFor(zips);
  const matched = matchPages(read.entries, areas.zips, areas.places);
  return {
    ok: true,
    result: { site: query.site, sitemaps: read.sitemaps, pages: read.entries.length, truncated: read.truncated, zips: matched.zips, places: matched.places },
  };
}
