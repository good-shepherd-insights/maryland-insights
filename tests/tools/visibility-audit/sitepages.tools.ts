import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  hasRun,
  matchPages,
  pagesSummary,
  parseSitePagesQuery,
  parseSitemap,
  robotsSitemaps,
  siteHost,
  sitePagesPath,
  sitemapOrder,
  townName,
  words,
  xmlText,
} from "../../../src/lib/tools/sitepages";
import { areasFor, decodeBody, guard, guardedGet, readSitemaps, resolveSitePagesQuery, runSitePages, zipsFor, type Lookup } from "../../../src/lib/tools/sitepages-read";
import { zipByCode } from "../../../src/lib/tools/data";

const urlset = (urls: string[], extra = "") =>
  `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${urls.map((u) => `<url><loc>${u}</loc>${extra}</url>`).join("")}</urlset>`;
const index = (urls: string[]) => `<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<sitemap><loc>${u}</loc></sitemap>`).join("")}</sitemapindex>`;

/** A fake web: address to [status, body, headers]. Anything else is a 404. */
type Page = { status?: number; body?: string | Uint8Array; headers?: Record<string, string> };
function web(pages: Record<string, Page | string>) {
  const calls: string[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    const p = pages[url];
    if (p === undefined) return new Response("not here", { status: 404 });
    const page = typeof p === "string" ? { body: p } : p;
    if (page.status === -1) throw new TypeError("fetch failed");
    return new Response(page.body as BodyInit, { status: page.status ?? 200, headers: page.headers });
  }) as typeof fetch;
  return { fetcher, calls };
}
const publicDns: Lookup = async () => [{ address: "93.184.216.34" }];

describe("sitemap parsing", () => {
  it("reads a urlset with CDATA, entities and image titles", () => {
    const xml = urlset(["https://acme.com/a?x=1&amp;y=2", "<![CDATA[https://acme.com/frederick-21701/]]>"], "<image:title>Frederick HVAC</image:title>");
    const parsed = parseSitemap(xml);
    expect(parsed.kind).toBe("urlset");
    if (parsed.kind !== "urlset") return;
    expect(parsed.pages.map((p) => p.url)).toEqual(["https://acme.com/a?x=1&y=2", "https://acme.com/frederick-21701/"]);
    expect(parsed.pages[0].titles).toEqual(["Frederick HVAC"]);
  });
  it("reads a sitemap index, dropping duplicates and non-web addresses", () => {
    const parsed = parseSitemap(index(["https://acme.com/page-sitemap.xml", "https://acme.com/page-sitemap.xml", "ftp://acme.com/x.xml"]));
    expect(parsed).toEqual({ kind: "index", sitemaps: ["https://acme.com/page-sitemap.xml"] });
  });
  it("reads prefixed tags and a plain-text sitemap, and refuses an HTML page", () => {
    expect(parseSitemap('<ns:urlset xmlns:ns="x"><ns:url><ns:loc>https://a.com/b</ns:loc></ns:url></ns:urlset>')).toMatchObject({ kind: "urlset", pages: [{ url: "https://a.com/b" }] });
    expect(parseSitemap("https://a.com/one\nhttps://a.com/two\n")).toMatchObject({ kind: "text", pages: [{ url: "https://a.com/one" }, { url: "https://a.com/two" }] });
    expect(parseSitemap("<!doctype html><html><body>Not found</body></html>")).toEqual({ kind: "unknown" });
    expect(parseSitemap("")).toEqual({ kind: "unknown" });
  });
  it("decodes numeric entities and leaves unknown ones", () => {
    expect(xmlText(" caf&#233; &#x26; &bogus; ")).toBe("café & &bogus;");
  });
  it("finds robots.txt Sitemap lines in any case, resolving relative ones", () => {
    const robots = "User-agent: *\nDisallow: /wp-admin/\nSITEMAP: https://acme.com/sitemap_index.xml\nsitemap:/extra.xml\nSitemap: https://acme.com/sitemap_index.xml\n";
    expect(robotsSitemaps(robots, "https://acme.com/robots.txt")).toEqual(["https://acme.com/sitemap_index.xml", "https://acme.com/extra.xml"]);
  });
  it("reads page and location sitemaps before posts and images", () => {
    expect(sitemapOrder(["https://a.com/post-sitemap.xml", "https://a.com/image-sitemap.xml", "https://a.com/locations.xml", "https://a.com/page-sitemap.xml"])).toEqual([
      "https://a.com/locations.xml",
      "https://a.com/page-sitemap.xml",
      "https://a.com/post-sitemap.xml",
      "https://a.com/image-sitemap.xml",
    ]);
  });
  it("unpacks gzip by its magic bytes and refuses one over the cap", () => {
    const xml = urlset(["https://a.com/x"]);
    expect(decodeBody(new Uint8Array(gzipSync(xml))).text).toBe(xml);
    expect(decodeBody(new Uint8Array(gzipSync("x".repeat(5000))), 100)).toEqual({ text: "", truncated: true });
    expect(decodeBody(new TextEncoder().encode("plain")).text).toBe("plain");
  });
});

describe("matching", () => {
  it("normalises words so spellings meet", () => {
    expect(words("Prince George's County")).toEqual(words("prince-georges-county"));
    expect(words("St. Mary's")).toEqual(words("saint-marys"));
    expect(words("Mt. Airy")).toEqual(words("mount-airy"));
    expect(words("hvac-md21701")).toEqual(["hvac", "md", "21701"]);
    expect(hasRun(["a", "b", "c"], ["b", "c"])).toBe(true);
    expect(hasRun(["a", "b", "c"], ["c", "b"])).toBe(false);
    expect(hasRun(["a"], [])).toBe(false);
  });
  it("cleans tax-table town names", () => {
    expect(townName("Town of Kensington")).toBe("Kensington");
    expect(townName("Upper Marlboro - Vacant Commercial")).toBe("Upper Marlboro");
    expect(townName("Sec. 3 Village of Chevy Chase")).toBe("Chevy Chase");
    expect(townName("Pocomoke City N")).toBe("Pocomoke City");
    expect(townName("Chevy Chase Village")).toBe("Chevy Chase");
  });
  it("matches ZIPs by code and places by name, shortest page first, never the home page", () => {
    const entries = [
      { url: "https://acme.com/", titles: [] },
      { url: "https://acme.com/blog/why-21701-homes-need-new-furnaces-this-winter/", titles: [] },
      { url: "https://acme.com/hvac-21701/", titles: [] },
      { url: "https://acme.com/service-areas/mount-airy-md/", titles: [] },
      { url: "https://acme.com/p/123", titles: ["Heating in Frederick County"] },
      { url: "https://acme.com/frederick-county-ac", titles: [] },
      { url: "https://acme.com/county-frederick", titles: [] },
    ];
    const out = matchPages(
      entries,
      [{ zip: "21701", county: "021" }, { zip: "21702", county: "021" }],
      [{ name: "Frederick County", kind: "county", county: "021" }, { name: "Mt. Airy", kind: "town", county: "021" }, { name: "Brunswick", kind: "town", county: "021" }],
    );
    expect(out.zips[0].pages).toEqual(["https://acme.com/hvac-21701/", "https://acme.com/blog/why-21701-homes-need-new-furnaces-this-winter/"]);
    expect(out.zips[1].pages).toEqual([]);
    expect(out.places[0].pages).toEqual(["https://acme.com/p/123", "https://acme.com/frederick-county-ac"]);
    expect(out.places[1].pages).toEqual(["https://acme.com/service-areas/mount-airy-md/"]);
    expect(out.places[2].pages).toEqual([]);
    expect(pagesSummary(out)).toEqual({ zips: 2, zipsFound: 1, places: 3, placesFound: 2 });
  });
  it("does not match a ZIP inside a longer number or a title across titles", () => {
    const out = matchPages([{ url: "https://a.com/item/217015", titles: ["Mount", "Airy"] }], [{ zip: "21701", county: "021" }], [{ name: "Mount Airy", kind: "town", county: "013" }]);
    expect(out.zips[0].pages).toEqual([]);
    expect(out.places[0].pages).toEqual([]);
  });
  it("caps pages per area", () => {
    const entries = Array.from({ length: 10 }, (_, i) => ({ url: `https://a.com/21701/${i}`, titles: [] }));
    expect(matchPages(entries, [{ zip: "21701", county: "021" }], [], 3).zips[0].pages).toHaveLength(3);
  });
  it("builds areas from the data: each ZIP, then its county and that county's towns once each", () => {
    const zips = zipsFor({ site: "a.com", zips: ["21701", "21702"], county: null })!;
    const areas = areasFor(zips);
    expect(areas.zips).toEqual([{ zip: "21701", county: "021" }, { zip: "21702", county: "021" }]);
    expect(areas.places[0]).toEqual({ name: "Frederick County", kind: "county", county: "021" });
    const names = areas.places.map((p) => p.name);
    expect(names).toContain("Frederick");
    expect(names.filter((n) => words(n).join(" ") === "mt airy")).toHaveLength(1);
  });
});

describe("query", () => {
  const q = (s: string) => parseSitePagesQuery(new URLSearchParams(s));
  it("takes a site and either ZIPs or a county", () => {
    expect(q("site=https://WWW.Acme.com/about&zips=21702, 21701")).toEqual({ site: "www.acme.com", zips: ["21701", "21702"], county: null });
    expect(q("site=acme.com&county=021")).toEqual({ site: "acme.com", zips: null, county: "021" });
  });
  it.each([
    "zips=21701",
    "site=acme.com",
    "site=acme.com&zips=21701&county=021",
    "site=acme.com&zips=",
    "site=acme.com&zips=2170",
    "site=acme.com&county=21",
    "site=localhost&zips=21701",
    "site=10.0.0.1&zips=21701",
    "site=acme.com:8080&zips=21701",
    "site=user:pw@acme.com&zips=21701",
    "site=ftp://acme.com&zips=21701",
    `site=acme.com&zips=${Array.from({ length: 13 }, (_, i) => 21701 + i).join(",")}`,
  ])("refuses %s", (s) => expect(q(s)).toBeNull());
  it("refuses ZIPs and counties the data does not know", () => {
    expect(resolveSitePagesQuery(new URLSearchParams("site=acme.com&zips=99999"))).toBeNull();
    expect(resolveSitePagesQuery(new URLSearchParams("site=acme.com&county=999"))).toBeNull();
    expect(resolveSitePagesQuery(new URLSearchParams("site=acme.com&county=021"))?.zips.every((z) => z.county === "021")).toBe(true);
  });
  it("builds one canonical address per request", () => {
    expect(sitePagesPath({ site: "acme.com", zips: ["21702", "21701", "21701"], county: null })).toBe("/api/tool-sitepages?site=acme.com&zips=21701%2C21702");
    expect(sitePagesPath({ site: "acme.com", zips: null, county: "021" })).toBe("/api/tool-sitepages?site=acme.com&county=021");
    expect(siteHost("acme.com.")).toBe("acme.com");
  });
});

describe("SSRF guard", () => {
  it("allows public hosts and refuses private, loopback, link-local and unresolvable ones", async () => {
    expect(await guard(new URL("https://acme.com/sitemap.xml"), publicDns)).toBe("ok");
    for (const address of ["127.0.0.1", "10.1.2.3", "192.168.0.4", "169.254.169.254", "::1", "fd00::1", "::ffff:127.0.0.1"]) {
      expect(await guard(new URL("https://acme.com/"), async () => [{ address }]), address).toBe("blocked");
    }
    expect(await guard(new URL("https://acme.com/"), async () => [{ address: "93.184.216.34" }, { address: "10.0.0.1" }])).toBe("blocked");
    expect(await guard(new URL("https://acme.com/"), async () => { throw new Error("ENOTFOUND"); })).toBe("unresolved");
  });
  it("refuses addresses by shape before any lookup", async () => {
    const lookup = vi.fn(publicDns);
    for (const u of ["http://127.0.0.1/", "http://[::1]/", "https://acme.com:8443/", "https://u:p@acme.com/", "https://metadata.internal/", "https://printer.local/", "file:///etc/passwd"]) {
      expect(await guard(new URL(u), lookup), u).toBe("blocked");
    }
    expect(lookup).not.toHaveBeenCalled();
  });
  it("checks every redirect hop and stops at a private one", async () => {
    const { fetcher, calls } = web({ "https://acme.com/sitemap.xml": { status: 301, headers: { location: "https://evil.com/x" } } });
    const lookup: Lookup = async (host) => [{ address: host === "evil.com" ? "127.0.0.1" : "93.184.216.34" }];
    expect(await guardedGet("https://acme.com/sitemap.xml", { fetch: fetcher, lookup })).toEqual({ ok: false, reason: "blocked" });
    expect(calls).toEqual(["https://acme.com/sitemap.xml"]);
  });
  it("follows a few public redirects, then gives up", async () => {
    const { fetcher } = web({
      "https://acme.com/sitemap.xml": { status: 301, headers: { location: "https://www.acme.com/sitemap.xml" } },
      "https://www.acme.com/sitemap.xml": urlset(["https://www.acme.com/a"]),
      "https://loop.com/a": { status: 302, headers: { location: "/a" } },
    });
    const ok = await guardedGet("https://acme.com/sitemap.xml", { fetch: fetcher, lookup: publicDns });
    expect(ok).toMatchObject({ ok: true, status: 200, url: "https://www.acme.com/sitemap.xml" });
    expect(await guardedGet("https://loop.com/a", { fetch: fetcher, lookup: publicDns })).toEqual({ ok: false, reason: "too-many-redirects" });
  });
});

describe("reading a site's sitemaps", () => {
  const deps = (pages: Record<string, Page | string>) => {
    const w = web(pages);
    return { deps: { fetch: w.fetcher, lookup: publicDns }, calls: w.calls };
  };

  it("follows robots.txt to an index, reads its children, skips a missing .gz and a soft 404", async () => {
    const { deps: d, calls } = deps({
      "https://acme.com/robots.txt": "User-agent: *\nSitemap: https://acme.com/sitemap_index.xml\n",
      "https://acme.com/sitemap.xml": "<html><body>Page not found</body></html>",
      "https://acme.com/sitemap_index.xml": index(["https://acme.com/post-sitemap.xml.gz", "https://acme.com/page-sitemap.xml"]),
      "https://acme.com/page-sitemap.xml": urlset(["https://acme.com/hvac-21701/", "https://acme.com/about/"]),
    });
    const out = await readSitemaps("acme.com", d);
    expect(out).toMatchObject({ ok: true, sitemaps: ["https://acme.com/sitemap_index.xml", "https://acme.com/page-sitemap.xml"], truncated: false });
    if (out.ok) expect(out.entries.map((e) => e.url)).toEqual(["https://acme.com/hvac-21701/", "https://acme.com/about/"]);
    expect(calls).toContain("https://acme.com/post-sitemap.xml.gz");
  });

  it("reads a gzipped child sitemap", async () => {
    const { deps: d } = deps({
      "https://acme.com/sitemap.xml": index(["https://acme.com/pages.xml.gz"]),
      "https://acme.com/pages.xml.gz": { body: new Uint8Array(gzipSync(urlset(["https://acme.com/21702-heating"]))), headers: { "content-type": "application/x-gzip" } },
    });
    const out = await readSitemaps("acme.com", d);
    expect(out.ok && out.entries.map((e) => e.url)).toEqual(["https://acme.com/21702-heating"]);
  });

  it("says no-sitemap when neither robots.txt nor /sitemap.xml gives one", async () => {
    const { deps: d } = deps({ "https://acme.com/robots.txt": "User-agent: *\nDisallow:\n" });
    expect(await readSitemaps("acme.com", d)).toEqual({ ok: false, error: "no-sitemap" });
  });

  it("says unreachable when the site does not answer or resolve, and blocked for a private host", async () => {
    const { deps: d } = deps({ "https://acme.com/robots.txt": { status: -1 }, "https://acme.com/sitemap.xml": { status: -1 } });
    expect(await readSitemaps("acme.com", d)).toEqual({ ok: false, error: "unreachable" });
    expect(await readSitemaps("acme.com", { fetch: d.fetch, lookup: async () => { throw new Error("ENOTFOUND"); } })).toEqual({ ok: false, error: "unreachable" });
    const fetcher = vi.fn(d.fetch);
    expect(await readSitemaps("acme.com", { fetch: fetcher, lookup: async () => [{ address: "10.0.0.5" }] })).toEqual({ ok: false, error: "blocked" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("stops at the file cap and marks the answer truncated", async () => {
    const children = Array.from({ length: 20 }, (_, i) => `https://acme.com/s${i}.xml`);
    const pages: Record<string, string> = { "https://acme.com/sitemap.xml": index(children) };
    for (const c of children) pages[c] = urlset([`${c}/page`]);
    const { deps: d, calls } = deps(pages);
    const out = await readSitemaps("acme.com", d);
    expect(out.ok && out.truncated).toBe(true);
    expect(out.ok && out.sitemaps.length).toBeLessThanOrEqual(12);
    expect(calls.length).toBeLessThanOrEqual(14);
  });

  it("does not loop on an index that lists itself", async () => {
    const { deps: d, calls } = deps({ "https://acme.com/sitemap.xml": index(["https://acme.com/sitemap.xml"]) });
    const out = await readSitemaps("acme.com", d);
    expect(out).toMatchObject({ ok: true, sitemaps: ["https://acme.com/sitemap.xml"], entries: [] });
    expect(calls.filter((c) => c.endsWith("/sitemap.xml"))).toHaveLength(1);
  });

  it("matches the pages it read to the areas served", async () => {
    const { deps: d } = deps({ "https://acme.com/sitemap.xml": urlset(["https://acme.com/hvac-21701/", "https://acme.com/frederick-county/"]) });
    const zips = [zipByCode("21701")!, zipByCode("21702")!];
    const out = await runSitePages({ site: "acme.com", zips: ["21701", "21702"], county: null }, zips, d);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.zips.map((z) => z.pages.length)).toEqual([1, 0]);
    expect(out.result.places.find((p) => p.kind === "county")?.pages).toEqual(["https://acme.com/frederick-county/"]);
    expect(out.result).toMatchObject({ site: "acme.com", pages: 2, truncated: false });
  });
});

describe("GET /api/tool-sitepages", () => {
  let ip = 0;
  const call = async (query: string, address = `203.0.113.${++ip}`) => {
    const { GET } = await import("../../../src/pages/api/tool-sitepages");
    return GET({ request: new Request(`https://site.test/api/tool-sitepages?${query}`), clientAddress: address } as any);
  };

  beforeEach(() => {
    vi.resetModules();
    vi.doMock("node:dns/promises", () => ({ lookup: async (host: string) => (host === "inside.com" ? [{ address: "10.0.0.9", family: 4 }] : [{ address: "93.184.216.34", family: 4 }]) }));
    const { fetcher } = web({
      "https://acme.com/robots.txt": "Sitemap: https://acme.com/sitemap_index.xml",
      "https://acme.com/sitemap_index.xml": index(["https://acme.com/page-sitemap.xml"]),
      "https://acme.com/page-sitemap.xml": urlset(["https://acme.com/hvac-21701/"]),
      "https://down.com/robots.txt": { status: -1 },
      "https://down.com/sitemap.xml": { status: -1 },
    });
    vi.stubGlobal("fetch", fetcher);
    // The route passes no deps, so its reads go through the module's default fetch.
    return import("../../../src/lib/tools/sitepages-read").then((m) => {
      m.readerDefaults.fetch = fetcher;
    });
  });
  afterEach(() => {
    vi.doUnmock("node:dns/promises");
    vi.unstubAllGlobals();
  });

  it("answers with the matches and caches them at the CDN", async () => {
    const res = await call("site=acme.com&zips=21701,21702");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toMatch(/s-maxage=\d+/);
    const body = await res.json();
    expect(body.zips).toEqual([
      { zip: "21701", county: "021", pages: ["https://acme.com/hvac-21701/"] },
      { zip: "21702", county: "021", pages: [] },
    ]);
    expect(body.sitemaps).toEqual(["https://acme.com/sitemap_index.xml", "https://acme.com/page-sitemap.xml"]);
  });

  it("maps failures to codes and never caches them", async () => {
    for (const [query, status, error] of [
      ["site=acme.com", 400, "bad-request"],
      ["site=localhost&zips=21701", 400, "bad-request"],
      ["site=inside.com&zips=21701", 400, "bad-request"],
      ["site=down.com&zips=21701", 502, "upstream-failed"],
      ["site=empty.com&zips=21701", 404, "not-found"],
    ] as const) {
      const res = await call(query);
      expect(res.status, query).toBe(status);
      expect(await res.json()).toEqual({ error });
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("limits each address", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await call("site=acme.com&zips=21701", "198.51.100.7")).status);
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe("review fixes (site reader)", () => {
  it("blocks special ranges isPrivate misses, including IPv4 carried in IPv6", async () => {
    const { isBlockedAddress } = await import("../../../src/lib/tools/sitepages-read");
    for (const ip of ["64:ff9b::7f00:1", "64:ff9b::127.0.0.1", "::127.0.0.1", "2002:7f00:1::", "2002:a00:1::", "ff02::1", "fec0::1", "198.18.0.1", "198.19.255.255", "192.0.0.1", "224.0.0.1", "127.0.0.1", "10.1.2.3", "::1", "fd00::1"]) expect(isBlockedAddress(ip), ip).toBe(true);
    for (const ip of ["93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946", "198.20.0.1", "64:ff9b::5db8:d822", "2002:5db8:d822::"]) expect(isBlockedAddress(ip), ip).toBe(false);
  });
  it("the connection's own DNS lookup refuses a rebinding answer", async () => {
    const { pinnedLookup } = await import("../../../src/lib/tools/sitepages-read");
    let n = 0;
    const rebinding: Lookup = async () => (n++ === 0 ? [{ address: "93.184.216.34" }] : [{ address: "127.0.0.1" }]);
    expect(await guard(new URL("https://rebind.com/"), rebinding)).toBe("ok"); // the guard's look
    const look = pinnedLookup(rebinding);
    const err = await new Promise<any>((resolve) => (look as any)("rebind.com", {}, (e: unknown) => resolve(e)));
    expect(err?.code).toBe("EBLOCKED"); // the connection's look gets 127.0.0.1 and is refused
    const ok = await new Promise<any[]>((resolve) => (pinnedLookup(publicDns) as any)("a.test", { all: true }, (_e: unknown, list: any[]) => resolve(list)));
    expect(ok).toEqual([{ address: "93.184.216.34", family: 4 }]);
    const one = await new Promise<any[]>((resolve) => (pinnedLookup(publicDns) as any)("a.test", 0, (...args: any[]) => resolve(args)));
    expect(one).toEqual([null, "93.184.216.34", 4]);
  });
  it("a gzipped sitemap too big to unpack marks the reading truncated", async () => {
    const big = gzipSync(Buffer.from(urlset(["https://acme.com/x-21701/"]) + " ".repeat(10_500_000)));
    const { fetcher } = web({
      "https://acme.com/sitemap.xml": index(["https://acme.com/big.xml.gz", "https://acme.com/small.xml"]),
      "https://acme.com/big.xml.gz": { body: new Uint8Array(big) },
      "https://acme.com/small.xml": urlset(["https://acme.com/a/"]),
    });
    const out = await readSitemaps("acme.com", { fetch: fetcher, lookup: publicDns });
    expect(out).toMatchObject({ ok: true, truncated: true, complete: false });
  });
  it("reads a file once when two addresses redirect to it", async () => {
    const { fetcher } = web({
      "https://acme.com/robots.txt": "Sitemap: https://acme.com/sitemap_index.xml",
      "https://acme.com/sitemap.xml": { status: 301, headers: { location: "https://acme.com/sitemap_index.xml" } },
      "https://acme.com/sitemap_index.xml": urlset(["https://acme.com/a/"]),
    });
    const out = await readSitemaps("acme.com", { fetch: fetcher, lookup: publicDns });
    expect(out.ok && out.sitemaps).toHaveLength(1);
  });
  it("keeps to a time budget and says the answer is incomplete when a sitemap fails", async () => {
    let clock = 0;
    const { fetcher } = web({
      "https://acme.com/sitemap.xml": index(["https://acme.com/a.xml", "https://acme.com/b.xml"]),
      "https://acme.com/a.xml": { status: 503 },
      "https://acme.com/b.xml": urlset(["https://acme.com/b/"]),
    });
    const slow = (async (u: any, i: any) => ((clock += 30_000), fetcher(u, i))) as typeof fetch;
    const late = await readSitemaps("acme.com", { fetch: slow, lookup: publicDns, now: () => clock });
    expect(late).toMatchObject({ ok: true, truncated: true, complete: false });
    const failing = await readSitemaps("acme.com", { fetch: fetcher, lookup: publicDns });
    expect(failing).toMatchObject({ ok: true, truncated: false, complete: false });
  });
  it("takes an entry's own <loc>, not an image's", () => {
    const body = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"><url><image:image><image:loc>https://cdn.test/pic.jpg</image:loc></image:image><loc>https://acme.com/frederick/</loc></url></urlset>`;
    const parsed = parseSitemap(body);
    expect(parsed.kind === "urlset" && parsed.pages.map((p) => p.url)).toEqual(["https://acme.com/frederick/"]);
  });
  it("does not match a town inside a longer place name, before 'county', or after a compass word", () => {
    const e = (url: string) => ({ url, titles: [] as string[] });
    const places = [
      { name: "Queen Anne", kind: "town" as const, county: "035" },
      { name: "Queen Anne's County", kind: "county" as const, county: "035" },
      { name: "Frederick", kind: "town" as const, county: "021" },
      { name: "Chevy Chase", kind: "town" as const, county: "031" },
      { name: "North Chevy Chase", kind: "town" as const, county: "031" },
      { name: "Brentwood", kind: "town" as const, county: "033" },
    ];
    const out = matchPages(
      [e("https://a.test/queen-annes-county-plumber/"), e("https://a.test/frederick-county/"), e("https://a.test/north-chevy-chase/"), e("https://a.test/north-brentwood-hvac/"), e("https://a.test/frederick-md/"), e("https://a.test/queen-anne-md/")],
      [],
      places,
    );
    const pages = Object.fromEntries(out.places.map((p) => [p.name, p.pages]));
    expect(pages["Queen Anne"]).toEqual(["https://a.test/queen-anne-md/"]);
    expect(pages["Queen Anne's County"]).toEqual(["https://a.test/queen-annes-county-plumber/"]);
    expect(pages["Frederick"]).toEqual(["https://a.test/frederick-md/"]);
    expect(pages["Chevy Chase"]).toEqual([]);
    expect(pages["North Chevy Chase"]).toEqual(["https://a.test/north-chevy-chase/"]);
    expect(pages["Brentwood"]).toEqual([]);
  });
});
