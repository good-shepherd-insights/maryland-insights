import { parseCustom } from "./validate.mjs";

// Turns resolved SEO into head values and a schema.org graph. It maps fields
// only: every value printed comes from Sanity.

const prune = (v) => {
  if (Array.isArray(v)) { const a = v.map(prune).filter((x) => x !== undefined); return a.length ? a : undefined; }
  if (v && typeof v === "object") {
    const o = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, prune(x)]).filter(([, x]) => x !== undefined));
    return Object.keys(o).some((k) => k !== "@type") ? o : undefined;
  }
  return v === "" || v === null ? undefined : v;
};
const areas = (list) => list?.map((a) => ({ "@type": a.type, name: a.name }));

export function buildHead({ seo, route }, site) {
  const base = site.seoUrl;
  const abs = (p) => (p ? new URL(p, `${base}/`).toString() : undefined);
  const own = route ? abs(route) : undefined;
  const url = seo.canonical || own;
  const orgId = `${base}/#organization`, siteId = `${base}/#website`, pageId = `${url}#webpage`;
  const org = site.seo.organization, b = site.business ?? {}, lang = site.seo.website.language;
  const has = (t) => seo.items.some((i) => i._type === t);
  // What the page is about: its service, its tool or its post; the organization on the home and about pages.
  const subject = has("schemaService") ? { "@id": `${url}#service` } : has("schemaWebApplication") ? { "@id": `${url}#app` } : has("schemaArticle") ? { "@id": `${url}#article` } : undefined;
  // A page that is all questions is itself the FAQPage: its questions sit on the page node, not in a second FAQPage.
  const faqItem = seo.items.find((i) => i._type === "schemaFaq");
  const pageIsFaq = seo.items.some((i) => i._type === "schemaWebPage" && i.pageType === "FAQPage");
  const questions = (i) => i.faqs.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } }));
  // A list page's main entity is the list it shows.
  const itemList = seo.list?.length ? {
    "@type": "ItemList", numberOfItems: seo.list.length,
    // Each entry is named and linked by URL: its own page holds its full node, so no @id points outside this graph.
    itemListElement: seo.list.map((x, n) => ({ "@type": "ListItem", position: n + 1, name: x.name, url: x.url })),
  } : undefined;

  // A post's author and publisher name the company in full (and point at its node), so readers that do not follow @id still see who wrote it.
  const orgAuthor = { "@type": org.type, "@id": orgId, name: org.name, url: `${base}/`, sameAs: site.socialLinks };
  const graph = seo.items.length === 0 ? [] : [
    {
      "@type": org.type, "@id": orgId, name: org.name, legalName: org.legalName, url: `${base}/`, description: org.description,
      logo: logoObject(abs(org.logo)), email: org.email, telephone: b.telephone,
      address: { "@type": "PostalAddress", streetAddress: b.streetAddress, addressLocality: b.addressLocality, addressRegion: b.addressRegion, postalCode: b.postalCode, addressCountry: b.addressCountry },
      contactPoint: org.contactPoints?.map((c) => ({ "@type": "ContactPoint", contactType: c.contactType, email: c.email, areaServed: areas(org.areaServed), availableLanguage: "English" })),
      areaServed: areas(org.areaServed), sameAs: site.socialLinks,
    },
    { "@type": "WebSite", "@id": siteId, url: `${base}/`, name: site.seo.website.name, inLanguage: lang, publisher: { "@id": orgId } },
  ];
  const map = {
    schemaWebPage: (i) => ({
      "@type": i.pageType, "@id": pageId, url, name: seo.title, description: seo.description, datePublished: seo.datePublished, dateModified: seo.dateModified,
      inLanguage: lang, isPartOf: { "@id": siteId }, about: route === "/" || i.pageType === "AboutPage" ? { "@id": orgId } : subject,
      mainEntity: subject ?? (i.pageType === "FAQPage" && faqItem ? questions(faqItem) : itemList),
      breadcrumb: has("schemaBreadcrumb") ? { "@id": `${url}#breadcrumb` } : undefined,
    }),
    schemaBreadcrumb: (i) => ({
      "@type": "BreadcrumbList", "@id": `${url}#breadcrumb`,
      itemListElement: i.parents.map((c, n) => ({ "@type": "ListItem", position: n + 1, name: c.name, item: abs(c.path) })),
    }),
    schemaService: (i) => ({
      "@type": "Service", "@id": `${url}#service`, name: i.name, description: seo.description, serviceType: i.serviceType, url,
      provider: { "@id": orgId }, areaServed: areas(i.areaServed), mainEntityOfPage: { "@id": pageId },
      audience: i.audience ? { "@type": "BusinessAudience", audienceType: i.audience } : undefined,
      hasOfferCatalog: i.catalog ? {
        "@type": "OfferCatalog", name: i.catalog.name,
        itemListElement: i.catalog.offers.map((o) => ({
          "@type": "Offer", itemOffered: { "@type": "Service", name: o.name, description: o.description },
          // A lowest price ("Starts at") is only a minPrice, so the Offer itself claims no price.
          ...(o.price && !o.from ? { price: o.price, priceCurrency: "USD" } : {}),
          ...(o.price ? {
            priceSpecification: { "@type": "UnitPriceSpecification", priceCurrency: "USD", ...(o.from ? { minPrice: o.price } : { price: o.price }), ...(o.unit ? { unitCode: o.unit, referenceQuantity: { "@type": "QuantitativeValue", value: 1, unitCode: o.unit } } : {}) },
          } : {}),
        })),
      } : undefined,
    }),
    schemaArticle: (i) => ({
      "@type": "BlogPosting", "@id": `${url}#article`, headline: i.headline, description: seo.description, image: i.image ? articleImages(abs(i.image)) : undefined, url,
      datePublished: seo.datePublished, dateModified: seo.dateModified ?? seo.datePublished, inLanguage: lang,
      author: i.author ? { "@type": "Person", ...i.author } : orgAuthor, publisher: orgAuthor, mainEntityOfPage: { "@id": pageId },
    }),
    schemaWebApplication: (i) => ({
      "@type": "WebApplication", "@id": `${url}#app`, name: i.name, description: seo.description, url, applicationCategory: i.applicationCategory,
      operatingSystem: "Any", browserRequirements: "Requires JavaScript", isAccessibleForFree: true, inLanguage: lang,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      publisher: { "@id": orgId }, provider: { "@id": orgId }, mainEntityOfPage: { "@id": pageId },
    }),
    schemaFaq: (i) => (pageIsFaq ? undefined : {
      "@type": "FAQPage", "@id": `${url}#faq`, isPartOf: { "@id": pageId }, mainEntity: questions(i),
    }),
    schemaCustom: (i) => parseCustom(i.json).value,
  };
  for (const item of seo.items) graph.push(map[item._type](item));

  return {
    title: seo.title, description: seo.description, canonical: url, noindex: seo.noindex, dateModified: seo.dateModified,
    ogTitle: seo.ogTitle ?? seo.title, ogDescription: seo.ogDescription ?? seo.description, ogImage: abs(seo.ogImage),
    graph: graph.map(prune).filter(Boolean),
  };
}

/**
 * Adds the page's share image to its graph: the WebPage's primaryImageOfPage, and the image of the
 * page's Service or WebApplication. The share image is drawn per build, so it is known only where the
 * page renders (Base.astro), not when the graph is built.
 */
export const withPageImage = (graph, image) => {
  if (!image?.url) return graph;
  const object = { "@type": "ImageObject", url: image.url, width: image.width, height: image.height };
  return graph.map((n) => {
    if (typeof n?.["@id"] === "string" && n["@id"].endsWith("#webpage") && !n.primaryImageOfPage) return prune({ ...n, primaryImageOfPage: object });
    if ((n?.["@type"] === "Service" || n?.["@type"] === "WebApplication") && !n.image) return { ...n, image: image.url };
    return n;
  });
};

/** JSON safe inside a <script> tag, without changing any value. */
export const serializeGraph = (graph) => JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");

/** Sitemap entries by URL: which pages to leave out, and when each last changed. */
export const sitemapEntries = (pages, baseUrl) => new Map(pages.filter((p) => p.route).map((p) => [
  new URL(p.route, `${baseUrl}/`).toString().replace(/\/$/, ""),
  // A dated page (a blog post) lists its own update date; a save in Sanity is not an update.
  { exclude: p.seo.noindex || Boolean(p.seo.canonical), lastmod: p.seo.datePublished ? p.seo.dateModified ?? p.seo.datePublished : p.lastmod },
]));

/**
 * A post's image in the three shapes Google's Article docs ask for (16:9, 4:3, 1:1), each as large as the
 * source allows and never upscaled. Sanity CDN images are cropped by URL; others are listed as they are.
 */
export function articleImages(src) {
  const m = /^(https:\/\/cdn\.sanity\.io\/images\/[^?]+-(\d+)x(\d+)\.[a-z]+)(\?.*)?$/i.exec(src ?? "");
  if (!m) return src ? [src] : undefined;
  const [, base, w0, h0] = m; const W = Number(w0), H = Number(h0);
  return [[16, 9], [4, 3], [1, 1]].map(([a, b]) => {
    let w = W, h = Math.round((W * b) / a);
    if (h > H) { h = H; w = Math.round((H * a) / b); }
    return { "@type": "ImageObject", url: `${base}?w=${w}&h=${h}&fit=crop`, width: w, height: h };
  });
}

/** Raster versions of SVG logos, with their sizes (Google's Organization logo guidance: a crawlable image at least 112x112). */
export const LOGO_FILES = { "/images/logo.svg": { url: "/images/logo-wordmark.png", width: 1200, height: 396 } };

/** The Organization logo as an ImageObject with its size. */
export function logoObject(src) {
  if (!src) return undefined;
  const u = new URL(src);
  const r = LOGO_FILES[u.pathname];
  return r ? { "@type": "ImageObject", url: `${u.origin}${r.url}`, width: r.width, height: r.height } : { "@type": "ImageObject", url: src };
}
