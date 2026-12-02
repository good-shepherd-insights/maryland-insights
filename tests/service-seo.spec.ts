import { describe, expect, it } from "vitest";
import { ROUTES, isRepeatable } from "../src/lib/seo/contract.mjs";
import { withPageImage } from "../src/lib/seo/graph.mjs";
import { resolveAll } from "../src/lib/seo/resolve.mjs";
import { plainify } from "../src/lib/utils/plainify.mjs";
import update from "../src/data/seo/seo-site-service-update.json";

// Service pages' structured data: WebPage points at its Service and image, the Service carries its
// audience, offer catalog (the page's own feature list), counties (the page's own service-area list)
// and image, and the Organization has a sales contact. Built from a service page shaped like the live ones.
const servicePage = {
  _key: "servicePage", docType: "servicePage", title: "{title} | Maryland Insights", description: "{description}",
  jsonLd: [
    { _type: "schemaWebPage", _key: "w", pageType: "WebPage" },
    { _type: "schemaBreadcrumb", _key: "b", parents: [{ _key: "h", name: "Home", path: "/" }, { _key: "s", name: "Services", path: "/services" }] },
    { _type: "schemaService", _key: "s", serviceType: "Local search engine optimization", audience: update["servicePage.schemaService.audience"] },
    { _type: "schemaFaq", _key: "f" },
  ],
};
const simple = (docType: string) => ({ _key: docType, docType, title: "{title} | Maryland Insights", description: "{description}", jsonLd: [{ _type: "schemaWebPage", _key: "w", pageType: "WebPage" }] });
const site = {
  seoUrl: "https://marylandinsights.com", socialLinks: ["https://x.com/marylandinsight"],
  business: { streetAddress: "555 Quince Orchard Rd", addressLocality: "Gaithersburg", addressRegion: "MD", postalCode: "20878", addressCountry: "US", telephone: "+1-240-441-5259" },
  seo: {
    _id: "seo-site", robotsTxt: "User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: https://marylandinsights.com/sitemap-index.xml\n",
    notFoundTitle: "Page not found", notFoundDescription: "That page is not here. Head back to the home page to find what you need.",
    organization: {
      type: "Organization", name: "Maryland Insights", description: "The platform Maryland agencies use to win more calls for Maryland businesses.", logo: "/images/logo.svg",
      email: "support@marylandinsights.com", areaServed: [{ _key: "md", type: "State", name: "Maryland" }], contactPoints: update["organization.contactPoints"],
    },
    website: { name: "Maryland Insights", language: "en-US" },
    defaults: Object.keys(ROUTES).map((t) => (t === "servicePage" ? servicePage : simple(t))),
  },
};
const local = {
  _id: "servicePage-local-seo", _type: "servicePage", slug: { current: "local-seo" }, title: "Local SEO",
  metaTitle: "Local SEO Services for Agencies Serving Maryland Businesses",
  description: "Maryland agencies use our local SEO to get Maryland businesses found, county by county: Google Business Profile, hours, reviews, listings and on-page work.",
  faqs: [{ _type: "faqItem", question: "Can a business rank where it has no address?", answer: "Within limits." }],
  blocks: [
    { _type: "featureGrid", title: "Map pack presence in each Maryland business's county", items: [
      { title: "Business Profile configuration", description: "Claimed, verified and configured." },
      { title: "Hours treated as a signal", description: "Regular, seasonal and holiday hours kept current." },
    ] },
    { _type: "serviceArea", counties: [{ name: "Baltimore City" }, { name: "Montgomery County" }] },
  ],
};
const services = { _id: "servicesPage", _type: "servicesPage", title: "Services", description: "Every service Maryland Insights runs for agencies serving Maryland businesses." };
const others = Object.keys(ROUTES).filter((t) => t !== "servicePage" && t !== "servicesPage").map((t) => ({
  _id: t, _type: t, title: `The ${t} page`, description: `The ${t} page of the site, with a description long enough to be usable.`,
  ...(isRepeatable(t) ? { slug: { current: `${t.toLowerCase()}-one` } } : {}),
}));
const r = resolveAll({ site, pages: [...others, services, local], overrides: [], faqDocs: [], parts: [] }, { toText: plainify, fileExists: () => true });
const page = r.pages.find((p: any) => p.doc._id === "servicePage-local-seo");
const image = { url: "https://marylandinsights.com/open-graph/services/local-seo.png?v=abc", width: 1200, height: 630 };
const graph = withPageImage(page.head.graph, image);
const node = (type: string) => graph.find((n: any) => n["@type"] === type);
const url = "https://marylandinsights.com/services/local-seo";

describe("service page structured data", () => {
  it("builds with no site-wide problems", () => expect(r.stop).toEqual([]));

  it("WebPage is about its Service and shows the share image", () => {
    const wp = node("WebPage");
    expect(wp.about).toEqual({ "@id": `${url}#service` });
    expect(wp.mainEntity).toEqual({ "@id": `${url}#service` });
    expect(wp.primaryImageOfPage).toEqual({ "@type": "ImageObject", ...image });
    expect(wp.breadcrumb).toEqual({ "@id": `${url}#breadcrumb` });
  });

  it("Service has its audience, offer catalog from the page, counties from the page, and image", () => {
    const s = node("Service");
    expect(s.audience).toEqual({ "@type": "BusinessAudience", audienceType: "Agencies serving Maryland businesses" });
    expect(s.hasOfferCatalog["@type"]).toBe("OfferCatalog");
    expect(s.hasOfferCatalog.name).toBe("Map pack presence in each Maryland business's county");
    expect(s.hasOfferCatalog.itemListElement.map((o: any) => o.itemOffered.name)).toEqual(["Business Profile configuration", "Hours treated as a signal"]);
    expect(s.hasOfferCatalog.itemListElement.every((o: any) => o["@type"] === "Offer" && o.itemOffered["@type"] === "Service" && o.price === undefined)).toBe(true);
    expect(s.areaServed).toEqual([{ "@type": "State", name: "Maryland" }, { "@type": "City", name: "Baltimore City" }, { "@type": "AdministrativeArea", name: "Montgomery County" }]);
    expect(s.image).toBe(image.url);
    expect(s.provider).toEqual({ "@id": "https://marylandinsights.com/#organization" });
    expect(s.serviceType).toBe("Local search engine optimization");
  });

  it("Organization has sales and support contacts", () => {
    const o = node("Organization");
    expect(o.contactPoint).toEqual([
      { "@type": "ContactPoint", contactType: "sales", email: "sales@marylandinsights.com", areaServed: [{ "@type": "State", name: "Maryland" }], availableLanguage: "English" },
      { "@type": "ContactPoint", contactType: "customer support", email: "support@marylandinsights.com", areaServed: [{ "@type": "State", name: "Maryland" }], availableLanguage: "English" },
    ]);
  });

  it("every @id reference resolves, and nothing is a review or rating", () => {
    const ids = new Set(graph.map((n: any) => n["@id"]).filter(Boolean));
    const refs: string[] = [];
    const walk = (v: any) => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === "object") { if (Object.keys(v).length === 1 && v["@id"]) refs.push(v["@id"]); else Object.values(v).forEach(walk); } };
    walk(graph);
    for (const ref of refs) expect(ids.has(ref), ref).toBe(true);
    expect(JSON.stringify(graph)).not.toMatch(/Review|AggregateRating/);
  });

  it("a page with no feature grid or service-area list gets just Maryland and no catalog", () => {
    const bare = resolveAll({ site, pages: [...others, services, { ...local, blocks: [] }], overrides: [], faqDocs: [], parts: [] }, { toText: plainify, fileExists: () => true })
      .pages.find((p: any) => p.doc._id === "servicePage-local-seo");
    const s = bare.head.graph.find((n: any) => n["@type"] === "Service");
    expect(s.areaServed).toEqual([{ "@type": "State", name: "Maryland" }]);
    expect(s.hasOfferCatalog).toBeUndefined();
  });
});
