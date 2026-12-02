import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ROUTES, TITLE_LIMIT, isRepeatable, overrideId } from "../src/lib/seo/contract.mjs";
import { buildHead } from "../src/lib/seo/graph.mjs";
import { resolveAll } from "../src/lib/seo/resolve.mjs";
import { plainify } from "../src/lib/utils/plainify.mjs";

// The free tool pages' search titles, descriptions, headings and structured data, from the content
// that goes into Sanity (src/data/tools/cms): the tool pages, their seo-site default and title overrides.
const dir = "src/data/tools/cms";
const pages = readdirSync(dir).filter((f) => f.endsWith(".json") && !f.endsWith(".card.json") && !f.startsWith("seo-"))
  .map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8"))).filter((d) => d._type === "toolPage");
const entry = JSON.parse(readFileSync(`${dir}/seo-site-default.json`, "utf8")).entry;
const overrides = JSON.parse(readFileSync(`${dir}/seo-overrides.json`, "utf8")).documents;
const simple = (docType: string) => ({ _key: docType, docType, title: "{title} | Maryland Insights", description: "{description}", jsonLd: [{ _type: "schemaWebPage", _key: "w", pageType: "WebPage" }] });
const site = {
  seoUrl: "https://marylandinsights.com", socialLinks: [],
  business: { streetAddress: "1 Main St", addressLocality: "Lanham", addressRegion: "MD", postalCode: "20706", addressCountry: "US", telephone: "+1 (240) 555-0100" },
  seo: {
    _id: "seo-site", robotsTxt: "User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: https://marylandinsights.com/sitemap-index.xml\n",
    notFoundTitle: "Page not found", notFoundDescription: "That page is not here. Head back to the home page to find what you need.",
    organization: { type: "Organization", name: "Maryland Insights", description: "Maryland Insights helps Maryland businesses get found and win local customers.", logo: "/logo.svg" },
    website: { name: "Maryland Insights", language: "en-US" },
    defaults: Object.keys(ROUTES).map((t) => (t === "toolPage" ? entry : simple(t))),
  },
};
const others = Object.keys(ROUTES).filter((t) => t !== "toolPage").map((t) => ({
  _id: t, _type: t, title: `The ${t} page`, description: `The ${t} page of the site, with a description long enough to be usable.`,
  ...(isRepeatable(t) ? { slug: { current: `${t.toLowerCase()}-one` } } : {}),
}));
const r = resolveAll({ site, pages: [...others, ...pages], overrides, faqDocs: [], parts: [] }, { toText: plainify, fileExists: () => true });
const NAMES: Record<string, string> = {
  "local-seo-gbp-audit": "Local SEO / GBP Audit", "service-area-page-planner": "Service Area Page Planner", "google-post-generator": "Google Post Generator",
  "beps-covered-buildings": "BEPS Covered Building Check", "annual-report-deadlines": "Annual Report Deadlines", "local-news-planner": "Local News Planner",
};

describe("tool page SEO", () => {
  it("covers every tool page, each with a search-title override", () => {
    expect(pages.map((p) => p.slug.current).sort()).toEqual(Object.keys(NAMES).sort());
    for (const p of pages) expect(overrides.some((o: any) => o._id === overrideId(p._id)), p._id).toBe(true);
    expect(r.stop.map((s: any) => s.path + " " + s.message)).toEqual([]);
  });
  it.each(Object.keys(NAMES))("%s: title fits, description fits, page title is the tool name", (slug) => {
    const p = r.pages.find((x: any) => x.doc.slug?.current === slug);
    expect(p.doc.title).toBe(NAMES[slug]);
    expect(p.seo.title.length, p.seo.title).toBeLessThanOrEqual(TITLE_LIMIT);
    expect(p.seo.description.length).toBeLessThanOrEqual(155);
    expect(p.seo.description.length).toBeGreaterThanOrEqual(70);
    expect(r.report.filter((x: any) => x.path.includes(slug))).toEqual([]);
  });
  it("titles and descriptions are unique", () => {
    const tp = r.pages.filter((x: any) => x.doc._type === "toolPage");
    expect(new Set(tp.map((x: any) => x.seo.title)).size).toBe(tp.length);
    expect(new Set(tp.map((x: any) => x.seo.description)).size).toBe(tp.length);
  });
  it.each(Object.keys(NAMES))("%s: emits a free WebApplication tied to the organization and page", (slug) => {
    const p = r.pages.find((x: any) => x.doc.slug?.current === slug);
    const g = buildHead(p, site).graph;
    const url = `https://marylandinsights.com/tools/${slug}`;
    const app = g.find((n: any) => n["@type"] === "WebApplication");
    expect(app).toMatchObject({
      "@id": `${url}#app`, name: NAMES[slug], url, applicationCategory: "BusinessApplication", operatingSystem: "Any", isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }, publisher: { "@id": "https://marylandinsights.com/#organization" }, mainEntityOfPage: { "@id": `${url}#webpage` },
    });
    expect(app.description).toBe(p.seo.description);
    expect(Object.keys(app)).not.toContain("aggregateRating");
    expect(Object.keys(app)).not.toContain("review");
    const ids = new Set(g.map((n: any) => n["@id"]).filter(Boolean));
    for (const ref of JSON.stringify(g).match(/"@id":"[^"]+"/g) ?? []) expect(ids.has(ref.slice(7, -1)), ref).toBe(true);
  });
  it("every tool heading (h1) names its tool, with the highlight on its name", () => {
    const H1: Record<string, [string, string]> = { "annual-report-deadlines": ["toolTitle", "toolMark"], "local-news-planner": ["heroTitle", "heroMark"] };
    for (const p of pages) {
      const slug = p.slug.current as string;
      const [tk, mk] = H1[slug] ?? ["formTitle", "formMark"];
      const get = (k: string) => p.copy.find((c: any) => c.key === k)?.value as string | undefined;
      expect(get(tk), slug).toContain(NAMES[slug]);
      // The highlight is the tool's name or part of it (the approved Post Generator board marks "Post Generator").
      const mark = get(mk) ?? "";
      expect(mark.length > 0 && (mark.includes(NAMES[slug]) || NAMES[slug].includes(mark.replace(/[:,.]$/, ""))), `${slug}: ${mark}`).toBe(true);
    }
  });
});
