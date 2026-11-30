import { describe, expect, it } from "vitest";
import { contactLink, extractSite, httpsUrl, readPage, readSite, siteAddress, telLink, typeLabel } from "../../../src/lib/tools/local-pr-angles/site";
import { fieldsFrom, hostOf, pullSite } from "../../../src/lib/tools/local-pr-angles/pull";

const BASE = "https://smithbakery.com/";

describe("reading a homepage", () => {
  it("takes JSON-LD LocalBusiness details first, with the address as one line", () => {
    const html = `<html><head><title>Home | Smith Bakery</title>
      <meta property="og:image" content="/og.jpg">
      <script type="application/ld+json">{"@context":"https://schema.org","@graph":[
        {"@type":"WebSite","name":"Smith Bakery site"},
        {"@type":["Bakery","LocalBusiness"],"name":"Smith Bakery &amp; Cafe","telephone":"301-555-0100","description":"Family-run bakery.",
         "logo":{"@type":"ImageObject","url":"/logo.png"},
         "address":{"@type":"PostalAddress","streetAddress":"120 N. Market St.","addressLocality":"Frederick","addressRegion":"MD","postalCode":"21701"}}]}</script>
      </head><body><a href="tel:+13015550199">Call</a></body></html>`;
    expect(extractSite(html, BASE)).toEqual({
      name: "Smith Bakery & Cafe", address: "120 N. Market St., Frederick, MD 21701", phone: "301-555-0100", website: "https://smithbakery.com",
      type: "Bakery", description: "Family-run bakery.", image: "https://smithbakery.com/logo.png",
    });
    expect(typeLabel(["AutoRepair"])).toBe("Auto repair");
    expect(typeLabel(["Organization"])).toBeNull();
  });

  it("falls back to og tags, the meta description and the title, and never guesses an address from text", () => {
    const html = `<head><title>Welcome | Trade Whims - Easton</title>
      <meta property="og:site_name" content="Trade Whims">
      <meta name="description" content="A gift and clothing boutique in Downtown Easton.">
      <meta property="og:image" content="https://cdn.example.net/shop.jpg">
      </head><body><p>Visit us at 15 North Harrison Street, Easton, MD 21601</p></body>`;
    const d = extractSite(html, "https://www.tradewhims.com/");
    expect(d).toMatchObject({ name: "Trade Whims", address: null, phone: null, type: null, description: "A gift and clothing boutique in Downtown Easton.", image: "https://cdn.example.net/shop.jpg" });
    expect(extractSite("<title>Welcome | Flying Cloud Booksellers | Easton</title>", BASE).name).toBe("Flying Cloud Booksellers");
  });

  it("reads a phone from a tel: link and microdata addresses", () => {
    expect(telLink('<a class="x" href="tel:410%20822%209610">Call</a>')).toBe("410 822 9610");
    expect(telLink('<a href="tel:911">x</a>')).toBeNull();
    const md = `<div itemscope itemtype="https://schema.org/LocalBusiness"><span itemprop="streetAddress">9 Main St</span>
      <span itemprop="addressLocality">Denton</span><span itemprop="addressRegion">MD</span><meta itemprop="telephone" content="410-555-0123"></div>`;
    expect(extractSite(md, BASE)).toMatchObject({ address: "9 Main St, Denton, MD", phone: "410-555-0123" });
  });

  it("gives nulls (and the site address) when a page has nothing", () => {
    expect(extractSite("<html><body><p>Hello</p></body></html>", BASE)).toEqual({ name: null, address: null, phone: null, website: "https://smithbakery.com", type: null, description: null, image: null });
    expect(extractSite('<script type="application/ld+json">{not json</script>', BASE).name).toBeNull();
  });

  it("only offers https pictures, and finds a same-site contact page", () => {
    expect(httpsUrl("http://smithbakery.com/a.jpg", BASE)).toBeNull();
    expect(httpsUrl("data:image/png;base64,xx", BASE)).toBeNull();
    expect(httpsUrl("/a.jpg", BASE)).toBe("https://smithbakery.com/a.jpg");
    expect(contactLink('<a href="https://other.com/contact">x</a><a href="/contact-us/?x=1">y</a>', BASE)).toBe("https://smithbakery.com/contact-us/");
    expect(contactLink('<a href="/menu">x</a>', BASE)).toBeNull();
  });
});

describe("URL safety", () => {
  it("accepts a plain domain and refuses localhost, IPs, other schemes, credentials and ports", () => {
    expect(siteAddress("smithbakery.com")?.href).toBe("https://smithbakery.com/");
    expect(siteAddress("http://smithbakery.com/menu")?.href).toBe("http://smithbakery.com/");
    for (const bad of ["localhost", "http://localhost/", "127.0.0.1", "http://10.0.0.1/", "http://[::1]/", "file:///etc/passwd", "ftp://smithbakery.com",
      "javascript:alert(1)", "https://user:pass@smithbakery.com/", "https://smithbakery.com:8080/", "https://printer.local/", "", "a b.com"]) {
      expect(siteAddress(bad), bad).toBeNull();
    }
  });

  const publicLookup = async (host: string) => (host === "inside-host.com" ? [{ address: "10.0.0.5", family: 4 }] : host === "mixed-host.com" ? [{ address: "93.184.216.34" }, { address: "127.0.0.1" }] : [{ address: "93.184.216.34", family: 4 }]);
  const html = (body: string, status = 200, headers: Record<string, string> = { "content-type": "text/html; charset=utf-8" }) => new Response(body, { status, headers });

  it("refuses a host that resolves to a private address, or to any private address among several", async () => {
    let called = 0;
    const fetchFake = (async () => { called++; return html("<title>x</title>"); }) as typeof fetch;
    expect(await readPage("https://inside-host.com/", { lookup: publicLookup, fetch: fetchFake })).toEqual({ ok: false, reason: "blocked" });
    expect(await readPage("https://mixed-host.com/", { lookup: publicLookup, fetch: fetchFake })).toEqual({ ok: false, reason: "blocked" });
    expect(called).toBe(0);
  });

  it("re-checks every redirect: a redirect to a private host is refused, and more than 3 hops stop", async () => {
    const toPrivate = (async () => html("", 302, { location: "https://inside-host.com/" })) as typeof fetch;
    expect(await readPage("https://shop-site.com/", { lookup: publicLookup, fetch: toPrivate })).toEqual({ ok: false, reason: "blocked" });
    const toIp = (async () => html("", 301, { location: "http://169.254.169.254/latest/meta-data" })) as typeof fetch;
    expect((await readPage("https://shop-site.com/", { lookup: publicLookup, fetch: toIp })).ok).toBe(false);
    let hops = 0;
    const loop = (async () => html("", 302, { location: `https://shop-site.com/${++hops}` })) as typeof fetch;
    expect(await readPage("https://shop-site.com/", { lookup: publicLookup, fetch: loop })).toEqual({ ok: false, reason: "too-many-redirects" });
    expect(hops).toBe(4);
  });

  it("reads only HTML, follows one contact page when the homepage lacks an address or phone", async () => {
    const pdf = (async () => html("%PDF", 200, { "content-type": "application/pdf" })) as typeof fetch;
    expect(await readPage("https://shop-site.com/", { lookup: publicLookup, fetch: pdf })).toEqual({ ok: false, reason: "not-html" });
    const pages: Record<string, string> = {
      "https://shop-site.com/": '<title>Shop Site</title><a href="/contact">Contact</a>',
      "https://shop-site.com/contact": '<script type="application/ld+json">{"@type":"Store","telephone":"410-555-0100","address":"1 Main St, Easton, MD 21601"}</script>',
    };
    const seen: string[] = [];
    const site = (async (u: string) => { seen.push(String(u)); return html(pages[String(u)] ?? ""); }) as typeof fetch;
    const out = await readSite(new URL("https://shop-site.com/"), { lookup: publicLookup, fetch: site });
    expect(out).toEqual({ ok: true, details: { name: "Shop Site", address: "1 Main St, Easton, MD 21601", phone: "410-555-0100", website: "https://shop-site.com", type: null, description: null, image: null } });
    expect(seen).toEqual(["https://shop-site.com/", "https://shop-site.com/contact"]);
  });

  it("the endpoint refuses bad addresses before reading anything, and calls no paid service", async () => {
    const { POST } = await import("../../../src/pages/api/business-site");
    const call = (body: unknown) => POST({ request: new Request("https://site.test/api/business-site", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), clientAddress: "10.1.1.1" } as any);
    for (const url of ["localhost", "http://10.0.0.1", "file:///etc/passwd", "https://a:b@smithbakery.com"]) {
      const res = await call({ url });
      expect(res.status, url).toBe(400);
      expect(await res.json()).toEqual({ error: "bad-address" });
    }
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../../../src/lib/tools/local-pr-angles/site.ts", import.meta.url), "utf8") + readFileSync(new URL("../../../src/pages/api/business-site.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/googleapis|business-lookup|context\.dev|API_KEY/i);
  });
});

describe("the form's pull", () => {
  it("fills the card fields from the answer, leaving missing ones empty, and keeps only an https picture", () => {
    expect(fieldsFrom({ name: " Smith Bakery ", address: null, phone: "301-555-0100", website: "https://smithbakery.com", type: null, description: "x", image: "http://a.com/b.jpg" }))
      .toEqual({ name: "Smith Bakery", address: "", phone: "301-555-0100", website: "https://smithbakery.com", type: "", description: "x", image: "" });
    expect(fieldsFrom(null).name).toBe("");
    expect(hostOf("https://www.smithbakery.com", "x")).toBe("smithbakery.com");
    expect(hostOf("", "tradewhims.com")).toBe("tradewhims.com");
  });

  it("posts the typed address to the site endpoint and names each failure", async () => {
    let sent: RequestInit | undefined;
    const ok = (async (_u: unknown, init?: RequestInit) => { sent = init; return new Response(JSON.stringify({ name: "Trade Whims", phone: "4108229610", address: null }), { status: 200 }); }) as typeof fetch;
    const r = await pullSite(" tradewhims.com ", ok);
    expect(JSON.parse(String(sent!.body))).toEqual({ url: "tradewhims.com" });
    expect(r).toMatchObject({ ok: true, found: 2, fields: { name: "Trade Whims", address: "" } });
    const fail = (status: number, error: string) => (async () => new Response(JSON.stringify({ error }), { status })) as typeof fetch;
    expect(await pullSite("x", fail(400, "bad-address"))).toEqual({ ok: false, error: "badAddress" });
    expect(await pullSite("x", fail(502, "unreadable"))).toEqual({ ok: false, error: "unreadable" });
    expect(await pullSite("x", fail(429, "rate-limited"))).toEqual({ ok: false, error: "rateLimited" });
    expect(await pullSite("x", (async () => { throw new Error("offline"); }) as typeof fetch)).toEqual({ ok: false, error: "failed" });
  });
});
