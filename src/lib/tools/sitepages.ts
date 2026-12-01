/**
 * Service-area pages on a business's own website, read from its sitemaps (GET /api/tool-sitepages).
 * This module is pure: query parsing, sitemap and robots.txt parsing, and matching sitemap entries
 * to the ZIPs, towns and counties a business serves. No data files and no network, so tool scripts
 * can import it for the types and the canonical address. The fetching is in ./sitepages-read.ts.
 *
 *   /api/tool-sitepages?site=example.com&zips=21701,21702
 *   /api/tool-sitepages?site=example.com&county=021
 *
 * Shared by any tool that needs it (the visibility audit and the page planner read the same route).
 */
import { SCAN_LIMITS, parseZipList } from "./scan-query";

export const SITEPAGES_LIMITS = {
  /** Most ZIPs one request may list (the same cap as a listing scan). */
  maxZips: SCAN_LIMITS.maxZips,
  /** Sitemap files read per site, robots.txt not counted. */
  maxFiles: 12,
  /** Sitemap entries kept per site. */
  maxPages: 20000,
  /** Bytes read from one file, after gunzip. */
  maxBytes: 10_000_000,
  /** Sitemap URLs taken from robots.txt. */
  maxRobotsSitemaps: 5,
  /** Matching pages returned per area, shortest address first. */
  pagesPerArea: 3,
  /** Redirects followed per request, each one checked again. */
  maxRedirects: 3,
  timeoutMs: 6000,
  /** Sitemap files fetched at once. */
  concurrency: 4,
  /** Total time for reading a site, in ms: no new sitemap file is started after (budget - one timeout). */
  budgetMs: 25000,
} as const;

const FIPS = /^\d{3}$/;

export type SitePagesQuery = {
  /** The site's host name in lower case, exactly as given ("www." kept). */
  site: string;
  /** ZIPs served, sorted and distinct; null when a county is asked for instead. */
  zips: string[] | null;
  /** County FIPS whose ZIP areas to match; null when ZIPs are listed. */
  county: string | null;
};

/** Longest site address a visitor may type. */
export const SITE_MAX_CHARS = 300;

/** The host name a visitor typed ("https://www.Example.com/about" gives "www.example.com"), or null. */
export function siteHost(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw || raw.length > SITE_MAX_CHARS || /\s/.test(raw)) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password || url.port) return null;
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

/**
 * The request a query string asks for, or null when it is malformed: `site` and exactly one of
 * `zips` (1 to 12 five-digit codes) or `county` (a three-digit FIPS). Shape only; the route also
 * checks the ZIPs and county against the data and the host against the SSRF guard.
 */
export function parseSitePagesQuery(params: URLSearchParams): SitePagesQuery | null {
  const site = siteHost(params.get("site"));
  if (!site) return null;
  const hasZips = params.has("zips");
  const hasCounty = params.has("county");
  if (hasZips === hasCounty) return null;
  if (hasZips) {
    const list = parseZipList(params.get("zips"));
    if (!list.ok || list.zips.length === 0) return null;
    return { site, zips: list.zips, county: null };
  }
  const county = params.get("county") ?? "";
  return FIPS.test(county) ? { site, zips: null, county } : null;
}

/** The canonical address of a request, so equal requests share one CDN cache entry. */
export function sitePagesPath(query: SitePagesQuery, base = "/api/tool-sitepages"): string {
  const params = new URLSearchParams({ site: query.site });
  if (query.zips?.length) params.set("zips", [...new Set(query.zips)].sort().join(","));
  else if (query.county) params.set("county", query.county);
  return `${base}?${params.toString()}`;
}

/* ---------- parsing ---------- */

export type SitemapEntry = { url: string; titles: string[] };
export type ParsedSitemap =
  | { kind: "index"; sitemaps: string[] }
  | { kind: "urlset"; pages: SitemapEntry[] }
  | { kind: "text"; pages: SitemapEntry[] }
  | { kind: "unknown" };

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** XML text: CDATA unwrapped, entities decoded, trimmed. */
export function xmlText(raw: string): string {
  const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(raw);
  const text = cdata ? cdata[1] : raw;
  return text
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (all, code: string) => {
      if (code[0] !== "#") return NAMED[code.toLowerCase()] ?? all;
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
    })
    .trim();
}

/** An absolute http(s) address, or null. */
export function webUrl(value: string, base?: string): string | null {
  try {
    const url = base ? new URL(value, base) : new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

const block = (tag: string) => new RegExp(`<(?:[\\w-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}\\s*>`, "gi");
const inner = (tag: string) => new RegExp(`<(?:[\\w-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}\\s*>`, "i");
/** The entry's own <loc> (unprefixed, or with the sitemap namespace's prefix), never an <image:loc> or <video:loc>. */
const OWN_LOC = /<(?:(?!image:|video:|news:|xhtml:)[\w-]+:)?loc\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?loc\s*>/i;
const TITLE = /<(?:image|news|video):title\b[^>]*>([\s\S]*?)<\/(?:image|news|video):title\s*>/gi;

/**
 * A sitemap file: an index of other sitemaps, a list of pages (with any image, news or video
 * titles), a plain-text list of addresses, or something else (a soft 404 page, say).
 */
export function parseSitemap(body: string): ParsedSitemap {
  const text = body.replace(/^﻿/, "").replace(/<!--[\s\S]*?-->/g, "");
  if (/<(?:[\w-]+:)?sitemapindex\b/i.test(text)) {
    const sitemaps: string[] = [];
    for (const m of text.matchAll(block("sitemap"))) {
      const loc = inner("loc").exec(m[1]);
      const url = loc ? webUrl(xmlText(loc[1])) : null;
      if (url && !sitemaps.includes(url)) sitemaps.push(url);
    }
    return { kind: "index", sitemaps };
  }
  if (/<(?:[\w-]+:)?urlset\b/i.test(text)) {
    const pages: SitemapEntry[] = [];
    for (const m of text.matchAll(block("url"))) {
      const loc = OWN_LOC.exec(m[1]);
      const url = loc ? webUrl(xmlText(loc[1])) : null;
      if (!url) continue;
      const titles = Array.from(m[1].matchAll(TITLE), (t) => xmlText(t[1]).slice(0, 200)).filter(Boolean);
      pages.push({ url, titles });
    }
    return { kind: "urlset", pages };
  }
  if (!/<[a-z!?]/i.test(text)) {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const pages = lines.map((l) => webUrl(l)).filter((u): u is string => u !== null);
    if (pages.length > 0 && pages.length === lines.length) return { kind: "text", pages: pages.map((url) => ({ url, titles: [] })) };
  }
  return { kind: "unknown" };
}

/** Sitemap addresses named in a robots.txt (`Sitemap: <url>` lines, any case), relative ones resolved. */
export function robotsSitemaps(body: string, base: string): string[] {
  const out: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    const m = /^\s*sitemap\s*:\s*(\S+)/i.exec(line);
    const url = m ? webUrl(m[1], base) : null;
    if (url && !out.includes(url)) out.push(url);
  }
  return out;
}

/** Child sitemaps worth reading first: pages and locations before posts, products, images and authors. */
export function sitemapOrder(urls: readonly string[]): string[] {
  const score = (u: string) => {
    const s = u.toLowerCase();
    if (/(location|service|area|city|cities|town|zip|page)/.test(s)) return 0;
    if (/(image|video|news|product|tag|author|category|attachment|feed)/.test(s)) return 2;
    return 1;
  };
  return urls.map((u, i) => ({ u, i, s: score(u) })).sort((a, b) => a.s - b.s || a.i - b.i).map((x) => x.u);
}

/* ---------- matching ---------- */

/**
 * Words of a name or an address, normalised so spellings meet: lower case, letters and digits
 * split apart ("md21701" gives "md", "21701"), apostrophes dropped, a plural or possessive "s"
 * dropped ("Prince George's" and "prince-georges" both give "prince george"), and "saint",
 * "mount" and "fort" shortened to "st", "mt" and "ft".
 */
export function words(text: string): string[] {
  const SHORT: Record<string, string> = { saint: "st", mount: "mt", fort: "ft" };
  return (text.toLowerCase().replace(/['’`]|%27|%e2%80%99/g, "").match(/[a-z]+|\d+/g) ?? [])
    .map((w) => SHORT[w] ?? w)
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .filter((w) => w !== "s");
}

/** True when `needle` appears in `hay` as consecutive words. */
export function hasRun(hay: readonly string[], needle: readonly string[]): boolean {
  if (needle.length === 0 || needle.length > hay.length) return false;
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

const DIRECTIONS = new Set(["north", "south", "east", "west"]);

/**
 * True when a place's name appears in `hay` as a run of its own: not as part of a longer place name in
 * `longer` ("Chevy Chase" inside "North Chevy Chase", "Queen Anne" inside "Queen Anne's County"), not
 * followed by "county" for a town (Frederick town against a Frederick County page), and not after a
 * compass word the name does not start with ("Brentwood" in "north-brentwood").
 */
export function placeRun(hay: readonly string[], needle: readonly string[], { kind = "town", longer = [] }: { kind?: PlaceArea["kind"]; longer?: ReadonlyArray<readonly string[]> } = {}): boolean {
  if (needle.length === 0 || needle.length > hay.length) return false;
  const at = (i: number, run: readonly string[]) => i >= 0 && i + run.length <= hay.length && run.every((w, j) => hay[i + j] === w);
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    if (!at(i, needle)) continue;
    const before = hay[i - 1];
    const after = hay[i + needle.length];
    if (kind === "town" && after === "county") continue;
    if (before && DIRECTIONS.has(before) && !DIRECTIONS.has(needle[0])) continue;
    for (const long of longer) {
      // every place `long` could start so that it covers this run
      for (let k = 0; k + needle.length <= long.length; k++) {
        if (needle.every((w, j) => long[k + j] === w) && at(i - k, long)) continue outer;
      }
    }
    return true;
  }
  return false;
}

/** The words a page is matched on: its address's path, and any titles its sitemap gives. */
export function pageWords(entry: SitemapEntry): string[] {
  let path = entry.url;
  try {
    const url = new URL(entry.url);
    path = url.pathname;
    try {
      path = decodeURIComponent(path);
    } catch {
      /* keep the encoded path */
    }
  } catch {
    /* not a URL: match the raw text */
  }
  return [...words(path), ...entry.titles.flatMap((t) => ["|", ...words(t)])];
}

/** A town name as the tax tables write it, cleaned for matching ("Town of Kensington" gives "Kensington"). */
export function townName(jurisdiction: string): string {
  return jurisdiction
    .replace(/\s+-\s+.*$/, "")
    .replace(/^Sec\.\s*\d+\s+/i, "")
    .replace(/^(?:Town|City|Village) of\s+/i, "")
    .replace(/\s+[A-Z]$/, "")
    .replace(/\s+Village$/i, "")
    .trim();
}

export type ZipArea = { zip: string; county: string };
export type PlaceArea = { name: string; kind: "town" | "county"; county: string };

export type ZipMatch = ZipArea & { pages: string[] };
export type PlaceMatch = PlaceArea & { pages: string[] };
/** A postal town (the name the Postal Service gives a ZIP Code) and the ZIP Codes asked about that carry it. */
export type TownArea = { name: string; county: string; zips: string[] };
export type TownMatch = TownArea & { pages: string[] };

export type SitePagesResult = {
  /** The host read. */
  site: string;
  /** Sitemap files read, in order. */
  sitemaps: string[];
  /** Sitemap entries read. */
  pages: number;
  /** True when a cap (files, entries or bytes) cut the reading short. */
  truncated: boolean;
  /** Each ZIP asked about, with the pages whose address or title carries its code. */
  zips: ZipMatch[];
  /** The counties of those ZIPs and their incorporated towns, with the pages naming them. */
  places: PlaceMatch[];
  /**
   * The postal towns of the ZIPs asked about, each with the pages naming the town or carrying one of
   * its ZIP Codes, in the order the ZIPs were asked. Absent from answers built before towns existed.
   */
  towns?: TownMatch[];
};

/** The home page and other pages with no path words never count as an area page. */
const isHome = (url: string) => {
  try {
    return new URL(url).pathname.replace(/\/+$/, "") === "";
  } catch {
    return false;
  }
};

/** Shortest address first (a dedicated area page beats a blog post that mentions it), then alphabetical. */
const byLength = (a: string, b: string) => a.length - b.length || a.localeCompare(b);

/**
 * Which areas have a page: a ZIP when its five digits are a word of the page's path or titles,
 * a town or county when its name's words appear in a row. Up to `pagesPerArea` pages each.
 */
export function matchPages(entries: readonly SitemapEntry[], zips: readonly ZipArea[], places: readonly PlaceArea[], perArea: number = SITEPAGES_LIMITS.pagesPerArea): { zips: ZipMatch[]; places: PlaceMatch[] } {
  const indexed = entries.filter((e) => !isHome(e.url)).map((e) => ({ url: e.url, words: pageWords(e) }));
  const pick = (test: (w: string[]) => boolean) => [...new Set(indexed.filter((p) => test(p.words)).map((p) => p.url))].sort(byLength).slice(0, perArea);
  return {
    zips: zips.map((z) => ({ ...z, pages: pick((w) => w.includes(z.zip)) })),
    places: places.map((p, n) => {
      const name = words(p.name);
      const longer = places
        .filter((_, m) => m !== n)
        .map((o) => words(o.name))
        .filter((o) => o.length > name.length && hasRun(o, name));
      return { ...p, pages: pick((w) => placeRun(w, name, { kind: p.kind, longer })) };
    }),
  };
}

/**
 * Which postal towns have a page: a page naming the town (as a run of its own words, not inside a
 * longer place name from `others`) or carrying one of its ZIP Codes.
 */
export function matchTowns(entries: readonly SitemapEntry[], towns: readonly TownArea[], others: readonly string[] = [], perArea: number = SITEPAGES_LIMITS.pagesPerArea): TownMatch[] {
  const indexed = entries.filter((e) => !isHome(e.url)).map((e) => ({ url: e.url, words: pageWords(e) }));
  const names = [...towns.map((t) => t.name), ...others].map(words);
  return towns.map((t) => {
    const name = words(t.name);
    const longer = names.filter((o) => o.length > name.length && hasRun(o, name));
    const hit = (w: string[]) => t.zips.some((z) => w.includes(z)) || placeRun(w, name, { kind: "town", longer });
    return { ...t, pages: [...new Set(indexed.filter((p) => hit(p.words)).map((p) => p.url))].sort(byLength).slice(0, perArea) };
  });
}

/** Counts for a summary line. */
export function pagesSummary(result: Pick<SitePagesResult, "zips" | "places">): { zips: number; zipsFound: number; places: number; placesFound: number } {
  return {
    zips: result.zips.length,
    zipsFound: result.zips.filter((z) => z.pages.length > 0).length,
    places: result.places.length,
    placesFound: result.places.filter((p) => p.pages.length > 0).length,
  };
}

/** Error codes the route answers with (see src/lib/tools/http.ts): not-found means no sitemap was found. */
export type SitePagesError = "bad-request" | "not-found" | "rate-limited" | "upstream-failed";
