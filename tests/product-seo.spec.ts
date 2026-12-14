import { describe, expect, it } from "vitest";
import { ROUTES, isRepeatable } from "../src/lib/seo/contract.mjs";
import { RESERVED } from "../src/lib/seo/pages.mjs";
import { resolveAll } from "../src/lib/seo/resolve.mjs";
import { validateSite } from "../src/lib/seo/validate.mjs";
import { plainify } from "../src/lib/utils/plainify.mjs";
import { encodeSection } from "../src/lib/products/shape.mjs";

// Product pages (/products/<slug>): their route, the release order (code before the CMS default),
// and the structured data built from the page's own sections: plans as priced offers, FAQ from its questions.
const productPage = {
  _key: "productPage", docType: "productPage", title: "{title} | Maryland Insights", description: "{description}",
  jsonLd: [
    { _type: "schemaWebPage", _key: "w", pageType: "WebPage" },
    { _type: "schemaBreadcrumb", _key: "b", parents: [{ _key: "h", name: "Home", path: "/" }] },
    { _type: "schemaService", _key: "s", serviceType: "{title}", audience: "Maryland businesses and the agencies that run their sites" },
    { _type: "schemaFaq", _key: "f" },
  ],
};
const simple = (docType: string) => ({ _key: docType, docType, title: "{title} | Maryland Insights", description: "{description}", jsonLd: [{ _type: "schemaWebPage", _key: "w", pageType: "WebPage" }] });
const siteWith = (defaults: any[]) => ({
  seoUrl: "https://marylandinsights.com",
  business: { streetAddress: "555 Quince Orchard Rd", addressLocality: "Gaithersburg", addressRegion: "MD", postalCode: "20878", addressCountry: "US", telephone: "+1-240-441-5259" },
  seo: {
    _id: "seo-site", robotsTxt: "User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: https://marylandinsights.com/sitemap-index.xml\n",
    notFoundTitle: "Page not found", notFoundDescription: "That page is not here. Head back to the home page to find what you need.",
    organization: { type: "Organization", name: "Maryland Insights", description: "The platform Maryland agencies use to win more calls for Maryland businesses.", logo: "/images/logo.svg", areaServed: [{ _key: "md", type: "State", name: "Maryland" }] },
    website: { name: "Maryland Insights", language: "en-US" },
    defaults,
  },
});
const allDefaults = Object.keys(ROUTES).map((t) => (t === "productPage" ? productPage : simple(t)));
const withoutProduct = allDefaults.filter((d) => d.docType !== "productPage");

const plan = (key: string, name: string, extra: object) => ({ _type: "productPlan", _key: key, name, summary: `${name} plan summary.`, ...extra });
// Sections as Sanity stores them: in the shared shape (shape.mjs).
const stored = (doc: any) => ({ ...doc, sections: doc.sections.map((x: any) => encodeSection(x)) });
const beaconFields = {
  _id: "productPage-beacon", _type: "productPage", slug: { current: "beacon" }, title: "Beacon",
  description: "Beacon makes a Maryland business's site fast and readable for ChatGPT, Claude, Perplexity and Google, with nothing installed on the site.",
  sections: [
    { _type: "productHero", _key: "s01", heading: "Get recommended by AI with Beacon." },
    { _type: "productPricing", _key: "s13", heading: "AEO and GEO for one price per site.", plans: [
      plan("local", "Local", { price: "39", pricePeriod: "/month" }),
      plan("business", "Business", { price: "89", pricePeriod: "/month" }),
      plan("agency", "Agency", { pricePrefix: "Starts at", price: "299", pricePeriod: "/month" }),
      plan("custom", "Custom", { priceText: "Talk to us" }),
    ] },
    { _type: "productFaq", _key: "s14", items: [
      { _type: "faqItem", _key: "q1", question: "Is anything installed on my site?", answer: "No. Your site stays exactly as it is." },
    ] },
  ],
};
const beacon = stored(beaconFields);
const others = Object.keys(ROUTES).filter((t) => t !== "productPage").map((t) => ({
  _id: t, _type: t, title: `The ${t} page`, description: `The ${t} page of the site, with a description long enough to be usable.`,
  ...(isRepeatable(t) ? { slug: { current: `${t.toLowerCase()}-one` } } : {}),
}));
const options = { toText: plainify, fileExists: () => true };

describe("product pages: route and release order", () => {
  it("live at /products/<slug>, and /products is reserved", () => {
    expect(ROUTES.productPage).toBe("/products/{slug}");
    expect(RESERVED.has("products")).toBe(true);
  });

  it("a page type with no pages yet needs no default, so the code can ship before the CMS entry", () => {
    const r = resolveAll({ site: siteWith(withoutProduct), pages: others, overrides: [], faqDocs: [], parts: [] }, options);
    expect(r.stop).toEqual([]);
  });

  it("once a product page exists, its default is required", () => {
    const r = resolveAll({ site: siteWith(withoutProduct), pages: [...others, beacon], overrides: [], faqDocs: [], parts: [] }, options);
    expect(r.stop.map((p: any) => p.message)).toContain("has no entry for productPage");
  });

  it("without the list of page types, every type still needs a default", () => {
    expect(validateSite(siteWith(withoutProduct)).map((p: any) => p.message)).toContain("has no entry for productPage");
  });
});

describe("product page structured data", () => {
  const r = resolveAll({ site: siteWith(allDefaults), pages: [...others, beacon], overrides: [], faqDocs: [], parts: [] }, options);
  const page: any = r.pages.find((p: any) => p.doc._id === "productPage-beacon");
  const node = (type: string) => page.head.graph.find((n: any) => n["@type"] === type);

  it("builds at /products/beacon with no problems", () => {
    expect(r.stop).toEqual([]);
    expect(page.route).toBe("/products/beacon");
    expect(page.problems).toEqual([]);
  });

  it("each plan is an offer at the price the page shows", () => {
    const catalog = node("Service").hasOfferCatalog;
    expect(catalog.name).toBe("Beacon plans");
    const [local, business, agency, custom] = catalog.itemListElement;
    expect(local).toMatchObject({ "@type": "Offer", price: "39", priceCurrency: "USD", itemOffered: { "@type": "Service", name: "Local", description: "Local plan summary." } });
    expect(local.priceSpecification).toEqual({ "@type": "UnitPriceSpecification", priceCurrency: "USD", price: "39", unitCode: "MON", referenceQuantity: { "@type": "QuantitativeValue", value: 1, unitCode: "MON" } });
    expect(business.price).toBe("89");
    // "Starts at $299": a lowest price, not a price.
    expect(agency.price).toBeUndefined();
    expect(agency.priceCurrency).toBeUndefined();
    expect(agency.priceSpecification.minPrice).toBe("299");
    // "Talk to us": no price is invented.
    expect(custom.price).toBeUndefined();
    expect(custom.priceSpecification).toBeUndefined();
    expect(custom.itemOffered.name).toBe("Custom");
  });

  it("a price that is not a plain number is reported, not guessed; a yearly period is per year", () => {
    const odd: any = structuredClone(beaconFields);
    odd.sections[1].plans[0].price = "$39";
    odd.sections[1].plans[1].pricePeriod = "/year";
    const r2 = resolveAll({ site: siteWith(allDefaults), pages: [...others, stored(odd)], overrides: [], faqDocs: [], parts: [] }, options);
    const p2: any = r2.pages.find((p: any) => p.doc._id === "productPage-beacon");
    const offers = p2.head.graph.find((n: any) => n["@type"] === "Service").hasOfferCatalog.itemListElement;
    expect(offers[0].price).toBeUndefined();
    expect(offers[0].priceSpecification).toBeUndefined();
    expect(p2.problems.map((x: any) => x.message)).toContain('"$39" is not a plain number; the plan is marked up with no price');
    expect(offers[1].priceSpecification.unitCode).toBe("ANN");
  });

  it("FAQ markup comes from the page's own questions", () => {
    const faq = node("FAQPage");
    expect(faq.mainEntity.map((q: any) => q.name)).toEqual(["Is anything installed on my site?"]);
  });

  it("breadcrumb runs Home → Beacon", () => {
    const crumbs = node("BreadcrumbList").itemListElement.map((c: any) => [c.name, c.item]);
    expect(crumbs).toEqual([["Home", "https://marylandinsights.com/"], ["Beacon", "https://marylandinsights.com/products/beacon"]]);
  });
});

describe("a product page whose plans are in a productPlans section (Waypoint)", () => {
  const waypoint = stored({
    _id: "productPage-waypoint", _type: "productPage", slug: { current: "waypoint" }, title: "Waypoint",
    description: "Waypoint shows where a Maryland business ranks on Google and in AI answers, and what to fix first.",
    sections: [
      { _type: "productDashHero", _key: "s01", heading: "Rank higher on Google with Waypoint." },
      { _type: "productPlans", _key: "s16", heading: "SEO tool pricing for your business, starting free.", plans: [
        plan("free", "Free", { price: "0" }),
        plan("plan", "Plan", { price: "199.99", pricePeriod: "/ month" }),
      ] },
    ],
  });
  const r = resolveAll({ site: siteWith(allDefaults), pages: [...others, beacon, waypoint], overrides: [], faqDocs: [], parts: [] }, options);
  const page: any = r.pages.find((p: any) => p.doc._id === "productPage-waypoint");

  it("builds at /products/waypoint with no problems", () => {
    expect(r.stop).toEqual([]);
    expect(page.route).toBe("/products/waypoint");
    expect(page.problems).toEqual([]);
  });

  it("each plan is an offer: Free at $0, the Plan at $199.99 a month", () => {
    const catalog = page.head.graph.find((n: any) => n["@type"] === "Service").hasOfferCatalog;
    expect(catalog.name).toBe("Waypoint plans");
    const [free, paid] = catalog.itemListElement;
    expect(free).toMatchObject({ "@type": "Offer", price: "0", priceCurrency: "USD", itemOffered: { name: "Free" } });
    expect(free.priceSpecification?.unitCode).toBeUndefined();
    expect(paid).toMatchObject({ price: "199.99", priceCurrency: "USD", itemOffered: { name: "Plan" } });
    expect(paid.priceSpecification.unitCode).toBe("MON");
  });
});
