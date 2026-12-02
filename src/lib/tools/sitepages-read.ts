/**
 * Server side of GET /api/tool-sitepages: reads a site's robots.txt and sitemaps directly (no paid
 * site reader) and matches their entries to the areas served. Every address, including each
 * redirect and each child sitemap, passes the site checks' SSRF guard first: homepage() from
 * src/lib/schemaCheck.ts for the address's shape, and isPrivate() from src/lib/serverFacts.ts for
 * every address its host resolves to.
 */
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpRequest, type IncomingMessage, type RequestOptions } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { Readable } from "node:stream";
import { gunzipSync } from "node:zlib";
import { homepage } from "@/lib/schemaCheck";
import { isPrivate } from "@/lib/serverFacts";
import { countyByFips, zipByCode, zipsInCounty, type Zip } from "./data";
import { pool } from "./scan";
import zipNamesFile from "@/data/tools/zip-names.json";
import {
  SITEPAGES_LIMITS as L,
  matchPages,
  matchTowns,
  parseSitePagesQuery,
  parseSitemap,
  robotsSitemaps,
  sitemapOrder,
  townName,
  words,
  type PlaceArea,
  type TownArea,
  type SitePagesQuery,
  type SitePagesResult,
  type SitemapEntry,
  type ZipArea,
} from "./sitepages";

export type Lookup = (host: string) => Promise<Array<{ address: string; family?: number }>>;
/** `now` (tests) is the clock for the time budget. */
export type ReadDeps = { fetch?: typeof fetch; lookup?: Lookup; now?: () => number };

const UA = "Mozilla/5.0 (compatible; MarylandInsightsCheck/1.0; +https://marylandinsights.com)";
const defaultLookup: Lookup = (host) => dnsLookup(host, { all: true });

const v4 = (ip: string) => ip.split(".").map(Number);
const inV4 = (ip: string, base: string, bits: number) => {
  const a = v4(ip);
  const b = v4(base);
  let left = bits;
  for (let i = 0; i < 4 && left > 0; i++, left -= 8) {
    const mask = left >= 8 ? 255 : (255 << (8 - left)) & 255;
    if ((a[i] & mask) !== (b[i] & mask)) return false;
  }
  return true;
};
/** The IPv4 address an IPv6 one carries (NAT64 64:ff9b::/96, IPv4-compatible ::/96, 6to4 2002::/16), if any. */
function embeddedV4(ip: string): string | null {
  const v = ip.toLowerCase();
  const dotted = /^(?:64:ff9b::|::)(\d+\.\d+\.\d+\.\d+)$/.exec(v);
  if (dotted) return dotted[1];
  const hex = /^(?:64:ff9b::|::|2002:)([0-9a-f]{1,4}):([0-9a-f]{1,4})(?:$|:)/.exec(v);
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    if (v.startsWith("2002:") || v.startsWith("64:ff9b::") || /^::[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(v)) return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return null;
}

/**
 * isPrivate() from serverFacts.ts plus the special ranges it does not list: benchmarking 198.18/15,
 * IETF 192.0.0/24, IPv6 multicast and site-local, and IPv4 addresses carried inside IPv6 (NAT64,
 * IPv4-compatible, 6to4), which are judged by the IPv4 address they carry.
 */
export function isBlockedAddress(ip: string): boolean {
  if (isPrivate(ip)) return true;
  const v = ip.toLowerCase().replace(/^::ffff:/, "");
  if (isIP(v) === 4) return inV4(v, "198.18.0.0", 15) || inV4(v, "192.0.0.0", 24) || inV4(v, "224.0.0.0", 3);
  if (isIP(v) === 6) {
    if (/^ff/.test(v) || /^fe[c-f]/.test(v)) return true;
    const carried = embeddedV4(v);
    if (carried) return isBlockedAddress(carried);
  }
  return false;
}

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
  return all.every((a) => !isBlockedAddress(a.address)) ? "ok" : "blocked";
}

/**
 * A DNS lookup for the connection itself that refuses any private or special address, so the
 * address checked is the address connected to: a host that answers the guard with a public address
 * and the connection with 127.0.0.1 (DNS rebinding) gets no connection.
 */
export function pinnedLookup(lookup: Lookup = defaultLookup): LookupFunction {
  return ((hostname: string, options: { all?: boolean } | number | undefined, callback: (...args: unknown[]) => void) => {
    const all = typeof options === "object" && options !== null && options.all === true;
    lookup(hostname).then(
      (list) => {
        if (list.length === 0 || list.some((a) => isBlockedAddress(a.address))) {
          callback(Object.assign(new Error(`blocked address for ${hostname}`), { code: "EBLOCKED" }));
          return;
        }
        const out = list.map((a) => ({ address: a.address, family: a.family ?? (isIP(a.address) === 6 ? 6 : 4) }));
        if (all) callback(null, out);
        else callback(null, out[0].address, out[0].family);
      },
      (error: unknown) => callback(error),
    );
  }) as unknown as LookupFunction;
}

/** fetch() for GET requests whose connections resolve through pinnedLookup(); no redirects are followed. */
export function pinnedFetch(lookup: Lookup = defaultLookup): typeof fetch {
  const guardedLookup = pinnedLookup(lookup);
  return ((input: string | URL, init: RequestInit = {}) =>
    new Promise<Response>((resolve, reject) => {
      const url = new URL(String(input));
      const send = url.protocol === "https:" ? httpsRequest : httpRequest;
      // agent: false: a fresh connection per request, so every connection goes through the vetted lookup
      // (a pooled keep-alive socket would skip it).
      const options: RequestOptions = { method: "GET", headers: init.headers as Record<string, string>, lookup: guardedLookup, signal: init.signal ?? undefined, agent: false };
      const req = send(url, options, (res: IncomingMessage) => {
        const headers = new Headers();
        for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
        const status = res.statusCode ?? 502;
        const empty = status === 204 || status === 205 || status === 304 || (status >= 100 && status < 200);
        if (empty) res.resume();
        resolve(new Response(empty ? null : (Readable.toWeb(res) as ReadableStream), { status, headers }));
      });
      req.on("error", reject);
      req.end();
    })) as typeof fetch;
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

/**
 * The fetch used when a caller passes none: pinnedFetch() over the default lookup. Tests that drive
 * the route (which passes no deps) set `readerDefaults.fetch` to a fake.
 */
export const readerDefaults: { fetch: typeof fetch | null } = { fetch: null };

/** GET one address, following redirects by hand so each hop passes the guard. */
export async function guardedGet(start: string, deps: ReadDeps = {}): Promise<Fetched> {
  const doFetch = deps.fetch ?? readerDefaults.fetch ?? pinnedFetch(deps.lookup);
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
  | { ok: true; sitemaps: string[]; entries: SitemapEntry[]; truncated: boolean; complete?: boolean }
  | { ok: false; error: "blocked" | "unreachable" | "no-sitemap" };

/**
 * Every page a site's sitemaps list: robots.txt `Sitemap:` lines and /sitemap.xml, then the
 * sitemaps any index names, breadth first, within the caps. A sitemap that is missing, gzipped
 * and unreadable, or not a sitemap at all is skipped.
 */
export async function readSitemaps(host: string, deps: ReadDeps = {}): Promise<ReadOutcome> {
  const now = deps.now ?? Date.now;
  const deadline = now() + L.budgetMs - L.timeoutMs;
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
  let partial = false;

  const finals = new Set<string>();
  const take = (url: string, file: Extract<Fetched, { ok: true }>, queue: string[]) => {
    if (file.status !== 200) return;
    // A file over the size cap (a big .gz unpacks to nothing) still means the reading was cut short.
    if (file.truncated) truncated = true;
    // Two addresses that redirect to one file (/sitemap.xml and the robots.txt line naming its target) are read once.
    if (finals.has(file.url)) return;
    finals.add(file.url);
    seen.add(file.url);
    const parsed = parseSitemap(file.body);
    if (parsed.kind === "unknown") return;
    read.push(url);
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
    if (now() >= deadline) {
      // Out of time: say the reading was cut short rather than run past the function's limit.
      truncated = true;
      break;
    }
    let skipped = false;
    const files = await pool(batch, L.concurrency, (url) => guardedGet(url, deps), {
      deadline,
      skip: (): Fetched => ((skipped = true), { ok: false, reason: "network" }),
      now,
    });
    // Files the time budget left unread mean the answer may be missing pages: say so in `truncated`.
    if (skipped) truncated = true;
    files.forEach((file, i) => {
      if (file.ok) take(batch[i], file, queue);
      // A named sitemap that failed (timeout, 5xx, blocked) means pages may be missing.
      else partial = true;
      if (file.ok && file.status >= 500) partial = true;
    });
    if (read.length >= L.maxFiles && queue.some((u) => !seen.has(u))) {
      truncated = true;
      break;
    }
  }

  if (read.length === 0) return { ok: false, error: "no-sitemap" };
  return { ok: true, sitemaps: read, entries, truncated, complete: !partial && !truncated };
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

const zipNames = (zipNamesFile as { data: Record<string, string | null> }).data;

/** The postal towns of the ZIPs, in their order: ZIPs sharing a town name (and county) are grouped. */
export function townsFor(zips: readonly Zip[]): TownArea[] {
  const out: TownArea[] = [];
  for (const z of zips) {
    const name = zipNames[z.zip];
    if (!name) continue;
    const same = out.find((t) => t.county === z.county && words(t.name).join(" ") === words(name).join(" "));
    if (same) same.zips.push(z.zip);
    else out.push({ name, county: z.county, zips: [z.zip] });
  }
  return out;
}

/** `complete` is false when a cap, the time budget or a failing sitemap may have left pages out (cache it briefly). */
export type SitePagesOutcome = { ok: true; result: SitePagesResult; complete: boolean } | { ok: false; error: "bad-request" | "not-found" | "upstream-failed" };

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
  const towns = matchTowns(read.entries, townsFor(zips), areas.places.map((p) => p.name));
  return {
    ok: true,
    complete: read.complete !== false,
    result: { site: query.site, sitemaps: read.sitemaps, pages: read.entries.length, truncated: read.truncated, zips: matched.zips, places: matched.places, towns },
  };
}
