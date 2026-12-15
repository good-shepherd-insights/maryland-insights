import { describe, expect, it } from "vitest";
import { ROUTES, isRepeatable } from "../src/lib/seo/contract.mjs";
import { resolveAll } from "../src/lib/seo/resolve.mjs";
import { plainify } from "../src/lib/utils/plainify.mjs";
import update from "../src/data/seo/seo-site-graph-update.json";

// The rest of the site's structured data: the FAQs page is an FAQPage carrying its own questions, every
// page node has dateModified (its content's last change), list pages name what they list in an ItemList,
// and feature pages' Service carries its audience and the items the page says are included.
const web = (pageType = "WebPage") => ({ _type: "schemaWebPage", _key: "w", pageType });
const crumbs = { _type: "schemaBreadcrumb", _key: "b", parents: [{ _key: "h", name: "Home", path: "/" }] };
const def = (docType: string, jsonLd: any[]) => ({ _key: docType, docType, title: "{title} | Maryland Insights", description: "{description}", jsonLd });
const faq = { _type: "schemaFaq", _key: "f" };
const defaults: Record<string, any> = {
  home: def("home", [web(), faq]),
  faqsPage: def("faqsPage", [web(update["faqsPage.schemaWebPage.pageType"]), crumbs, faq]),
  servicesPage: def("servicesPage", [web("CollectionPage"), crumbs, faq]),
  toolsPage: def("toolsPage", [web("CollectionPage"), crumbs, faq]),
  integrationsPage: def("integrationsPage", [web("CollectionPage"), crumbs, faq]),
  blogPage: def("blogPage", [web("CollectionPage"), crumbs, faq]),
  blogPost: def("blogPost", [web("ItemPage"), crumbs, { _type: "schemaArticle", _key: "a" }, faq]),
  servicePage: def("servicePage", [web(), crumbs, { _type: "schemaService", _key: "s", serviceType: "{title}", audience: "Agencies serving Maryland businesses" }, faq]),
  featurePage: def("featurePage", [web(), crumbs, { _type: "schemaService", _key: "s", serviceType: "{title}", audience: update["featurePage.schemaService.audience"] }, faq]),
};
const site = {
  seoUrl: "https://marylandinsights.com", socialLinks: [],
  business: { streetAddress: "555 Quince Orchard Rd", addressLocality: "Gaithersburg", addressRegion: "MD", postalCode: "20878", addressCountry: "US", telephone: "+1-240-441-5259" },
  seo: {
    _id: "seo-site", robotsTxt: "User-agent: *\nAllow: /\n\nSitemap: https://marylandinsights.com/sitemap-index.xml\n",
    notFoundTitle: "Page not found", notFoundDescription: "That page is not here. Head back to the home page to find what you need.",
    organization: { type: "Organization", name: "Maryland Insights", description: "The platform Maryland agencies use to win more calls for Maryland businesses.", logo: "/images/logo.svg", email: "support@marylandinsights.com", areaServed: [{ _key: "md", type: "State", name: "Maryland" }] },
    website: { name: "Maryland Insights", language: "en-US" },
    defaults: Object.keys(ROUTES).map((t) => defaults[t] ?? def(t, [web(), crumbs])),
  },
};
const desc = (t: string) => `The ${t} page of the site, with a description long enough to be usable in search.`;
const at = "2026-11-20T10:00:00Z";
const base = (id: string, type: string, extra: any = {}) => ({ _id: id, _type: type, _updatedAt: at, title: extra.title ?? `The ${type} page`, description: desc(type), ...extra });
const pages = [
  ...Object.keys(ROUTES).filter((t) => !["faqsPage", "servicesPage", "toolsPage", "integrationsPage", "blogPage", "blogPost", "servicePage", "featurePage"].includes(t))
    .map((t) => base(t, t, isRepeatable(t) ? { slug: { current: `${t.toLowerCase()}-one` } } : {})),
  base("faqsPage", "faqsPage", { title: "FAQs", list: { _type: "reference", _ref: "generalFaq" } }),
  base("servicesPage", "servicesPage", { title: "Services", grid: { _ref: "servicesGrid" } }),
  base("toolsPage", "toolsPage", { title: "Tools", grid: { _ref: "toolsGrid" } }),
  base("integrationsPage", "integrationsPage", { title: "Integrations", grid: { _ref: "integrationsGrid" } }),
  base("blogPage", "blogPage", { title: "Blog" }),
  base("post-old", "blogPost", { title: "Older post", slug: { current: "older-post" }, date: "2026-10-01" }),
  base("post-new", "blogPost", { title: "Newer post", slug: { current: "newer-post" }, date: "2026-11-01" }),
  base("servicePage-a", "servicePage", { title: "Local SEO", slug: { current: "local-seo" } }),
  base("servicePage-b", "servicePage", { title: "Website Hosting", slug: { current: "website-hosting" } }),
  base("featurePage-x", "featurePage", {
    title: "Total Search Visibility", slug: { current: "total-search-visibility" },
    sections: [
      { _type: "featureMonthlyGrid", heading: "Run every month, not cleaned up once", rows: ["Business Profiles", "Review requests"], months: ["Jan", "Feb"] },
      { _type: "featureNumberGrid", heading: "What every Maryland business gets", rows: [{ title: "1 page", detail: "rebuilt per edit" }, { title: "County pages", detail: "one per county served" }] },
      { _type: "featureBarChart", heading: "Most local SEO sells the sixth signal", items: ["Not an offer"] },
    ],
  }),
];
const parts = [
  { _id: "generalFaq", items: [{ _type: "faqItem", question: "Is it built for Maryland agencies?", answer: "Yes." }, { _type: "faqItem", question: "Do we need to code?", answer: "No." }] },
  { _id: "servicesGrid", services: [{ _ref: "servicePage-b" }, { _ref: "servicePage-a" }, { _ref: "servicePage-missing" }] },
  { _id: "toolsGrid", tools: [{ _ref: "int-ext" }, { _ref: "int-tool" }, { _ref: "int-archived" }] },
  { _id: "integrationsGrid", integrations: [{ _ref: "int-ext" }, { _ref: "int-nolink" }] },
  { _id: "int-ext", title: "Maryland Business Online", link: "https://marylandbusiness.online" },
  { _id: "int-tool", title: "Annual Report Deadlines", link: "/tools/annual-report-deadlines" },
  { _id: "int-archived", title: "MBE Goal Calculator", link: "/tools/mbe-goal-calculator" },
  { _id: "int-nolink", title: "HubSpot" },
];
// Blog posts need their own SEO record; both sample posts have one.
const postSeo = (id: string, title: string) => ({ _id: `seo-${id}`, _type: "pageSeo", page: { _ref: id }, title, description: `${title}: a description written for search results, long enough to use.` });
const overrides = [postSeo("post-old", "The older post's search title"), postSeo("post-new", "The newer post's search title")];
const r = resolveAll({ site, pages, overrides, faqDocs: parts.filter((p) => p._id === "generalFaq"), parts }, { toText: plainify, fileExists: () => true });
const graphOf = (route: string) => r.pages.find((p: any) => p.route === route).head.graph;
const pageNode = (route: string) => graphOf(route).find((n: any) => String(n["@id"]).endsWith("#webpage"));
const names = (route: string) => pageNode(route).mainEntity.itemListElement.map((x: any) => x.name);

describe("site structured data", () => {
  it("has no site-wide problems", () => expect(r.stop.map((s: any) => `${s.path} ${s.message}`)).toEqual([]));

  it("makes the FAQs page an FAQPage carrying its own questions, once", () => {
    const g = graphOf("/faqs");
    const node = pageNode("/faqs");
    expect(node["@type"]).toBe("FAQPage");
    expect(node.mainEntity.map((q: any) => q.name)).toEqual(["Is it built for Maryland agencies?", "Do we need to code?"]);
    expect(node.mainEntity[0].acceptedAnswer).toEqual({ "@type": "Answer", text: "Yes." });
    expect(g.filter((n: any) => n["@type"] === "FAQPage")).toHaveLength(1);
  });

  it("dates every page node from its content's last change, and a post from its own dates", () => {
    const posts: Record<string, string> = { "/blog/older-post": "2026-10-01", "/blog/newer-post": "2026-11-01" };
    for (const p of r.pages) expect(pageNode(p.route).dateModified, p.route).toBe(posts[p.route] ?? "2026-11-20");
  });

  it("lists what each list page shows, in its order", () => {
    expect(names("/services")).toEqual(["Website Hosting", "Local SEO"]);
    expect(pageNode("/services").mainEntity.itemListElement[0].url).toBe("https://marylandinsights.com/services/website-hosting");
    expect(names("/tools")).toEqual(["Maryland Business Online", "Annual Report Deadlines"]);
    expect(pageNode("/tools").mainEntity.itemListElement[1].url).toBe("https://marylandinsights.com/tools/annual-report-deadlines");
    expect(names("/integrations")).toEqual(["Maryland Business Online", "HubSpot"]);
    expect(names("/blog")).toEqual(["Newer post", "Older post"]);
    expect(pageNode("/blog").mainEntity.numberOfItems).toBe(2);
  });

  it("points a post's page at its post", () => {
    expect(pageNode("/blog/newer-post").mainEntity).toEqual({ "@id": "https://marylandinsights.com/blog/newer-post#article" });
  });

  it("gives feature pages' Service its audience and the items the page includes, not stats or chart labels", () => {
    const svc = graphOf("/features/total-search-visibility").find((n: any) => n["@type"] === "Service");
    expect(svc.audience).toEqual({ "@type": "BusinessAudience", audienceType: "Agencies serving Maryland businesses" });
    expect(svc.hasOfferCatalog.itemListElement.map((o: any) => o.itemOffered.name)).toEqual(["Business Profiles", "Review requests", "County pages"]);
  });

  it("resolves every @id it references, on every page", () => {
    for (const p of r.pages) {
      const g = p.head.graph;
      const ids = new Set(g.map((n: any) => n["@id"]).filter(Boolean));
      const refs = [...JSON.stringify(g).matchAll(/\{"@id":"([^"]+)"\}/g)].map((m) => m[1]);
      for (const ref of refs) {
        expect(ids.has(ref), `${p.route} → ${ref}`).toBe(true);
      }
    }
  });
});
