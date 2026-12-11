import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ROUTES, isRepeatable } from "../src/lib/seo/contract.mjs";
import { imageExists } from "../src/lib/seo/files.mjs";
import { articleImages, buildHead, withPageImage } from "../src/lib/seo/graph.mjs";
import { cardPicture } from "../src/lib/seo/openGraphImagePath";
import { resolveAll } from "../src/lib/seo/resolve.mjs";
import { SHARE_IMAGES, SHARE_IMAGE_SIZE, shareImageAlt } from "../src/lib/seo/shareImages.mjs";
import { plainify } from "../src/lib/utils/plainify.mjs";

// The hand-made share cards (canvas boards Card4B-*): the six tool pages use theirs as og:image,
// twitter:image and JSON-LD image; /tools shows the two outside sites' cards in its More section.
const dir = "src/data/tools/cms";
const tools = readdirSync(dir).filter((f) => f.endsWith(".card.json")).map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")))
  .filter((c) => typeof c.link === "string" && c.link.startsWith("/tools/")).map((c) => c.link.replace("/tools/", ""));
const overrides = JSON.parse(readFileSync(`${dir}/seo-overrides.json`, "utf8")).documents;
const file = (path: string) => readFileSync(`public${path}`);
// Width and height from a PNG's IHDR chunk.
const pngSize = (b: Buffer) => ({ signature: b.subarray(1, 4).toString("latin1"), width: b.readUInt32BE(16), height: b.readUInt32BE(20) });

describe("share card files", () => {
  it.each(Object.entries(SHARE_IMAGES))("%s: a 1200x630 PNG of at most 300 KB, named by its own hash", (slug, img) => {
    expect(img.path).toMatch(new RegExp(`^/images/tools/share/${slug}\\.([0-9a-f]{10})\\.png$`));
    const bytes = file(img.path);
    expect(pngSize(bytes)).toEqual({ signature: "PNG", width: SHARE_IMAGE_SIZE.width, height: SHARE_IMAGE_SIZE.height });
    expect(bytes.length).toBeLessThanOrEqual(300 * 1024);
    expect(createHash("sha256").update(bytes).digest("hex").slice(0, 10)).toBe(img.path.split(".").at(-2));
    expect(imageExists(img.path)).toBe(true);
  });

  it.each(Object.entries(SHARE_IMAGES))("%s: alt words that describe the card, short enough for X (420)", (slug, img) => {
    expect(img.alt.length).toBeGreaterThan(60);
    expect(img.alt.length).toBeLessThanOrEqual(420);
    expect(img.alt).not.toMatch(/\bimage of\b|\bpicture of\b/i);
  });

  it("has a card for every tool page and the two outside sites, and nothing else", () => {
    expect(Object.keys(SHARE_IMAGES).sort()).toEqual([...tools, "maryland-business-online", "seo-fundamentals"].sort());
  });
});

describe("tool pages use their cards", () => {
  it.each(tools)("%s: its pageSeo ogImage is its card", (slug) => {
    const o = overrides.find((d: any) => d.page?._ref === `toolPage-${slug}`);
    expect(o?.ogImage).toBe(SHARE_IMAGES[slug as keyof typeof SHARE_IMAGES].path);
  });

  it("the alt follows the card by path or full URL, and leaves other images alone", () => {
    const img = SHARE_IMAGES["local-news-planner"];
    expect(shareImageAlt(img.path)).toBe(img.alt);
    expect(shareImageAlt(`https://marylandinsights.com${img.path}`)).toBe(img.alt);
    expect(shareImageAlt("https://marylandinsights.com/open-graph/tools/local-news-planner.png?v=1")).toBeUndefined();
    expect(shareImageAlt(undefined)).toBeUndefined();
  });

  // The same content the build reads, resolved with the real file check: the share image reaches the
  // head, the WebPage's primaryImageOfPage and the WebApplication's image, all the same URL.
  const entry = JSON.parse(readFileSync(`${dir}/seo-site-default.json`, "utf8")).entry;
  const pages = readdirSync(dir).filter((f) => f.endsWith(".json") && !f.endsWith(".card.json") && !f.startsWith("seo-"))
    .map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8"))).filter((d) => d._type === "toolPage");
  const simple = (docType: string) => ({ _key: docType, docType, title: "{title} | Maryland Insights", description: "{description}", jsonLd: [{ _type: "schemaWebPage", _key: "w", pageType: "WebPage" }] });
  const site = {
    seoUrl: "https://marylandinsights.com", socialLinks: [],
    business: { streetAddress: "1 Main St", addressLocality: "Lanham", addressRegion: "MD", postalCode: "20706", addressCountry: "US", telephone: "+1 (240) 555-0100" },
    seo: {
      _id: "seo-site", robotsTxt: "User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: https://marylandinsights.com/sitemap-index.xml\n",
      notFoundTitle: "Page not found", notFoundDescription: "That page is not here. Head back to the home page to find what you need.",
      organization: { type: "Organization", name: "Maryland Insights", description: "Maryland Insights helps Maryland businesses get found and win local customers.", logo: "/images/logo.svg" },
      website: { name: "Maryland Insights", language: "en-US" },
      defaults: Object.keys(ROUTES).map((t) => (t === "toolPage" ? entry : simple(t))),
    },
  };
  const others = Object.keys(ROUTES).filter((t) => t !== "toolPage").map((t) => ({
    _id: t, _type: t, title: `The ${t} page`, description: `The ${t} page of the site, with a description long enough to be usable.`,
    ...(isRepeatable(t) ? { slug: { current: `${t.toLowerCase()}-one` } } : {}),
  }));
  const r = resolveAll({ site, pages: [...others, ...pages], overrides, faqDocs: [], parts: [] }, { toText: plainify, fileExists: imageExists });

  it.each(tools)("%s: og image, primaryImageOfPage and WebApplication image match", (slug) => {
    const p = r.pages.find((x: any) => x.doc.slug?.current === slug);
    expect(p.problems.filter((x: any) => /ogImage/.test(x.path))).toEqual([]);
    const head = buildHead(p, site);
    const url = `https://marylandinsights.com${SHARE_IMAGES[slug as keyof typeof SHARE_IMAGES].path}`;
    expect(head.ogImage).toBe(url);
    const g = withPageImage(head.graph, { url: head.ogImage, ...SHARE_IMAGE_SIZE });
    expect(g.find((n: any) => String(n["@id"]).endsWith("#webpage")).primaryImageOfPage).toEqual({ "@type": "ImageObject", url, width: 1200, height: 630 });
    expect(g.find((n: any) => n["@type"] === "WebApplication").image).toBe(url);
  });
});

describe("/tools More section", () => {
  const src = readFileSync("src/pages/tools.astro", "utf8");
  it("shows each outside site's card with its alt words at 1200x630", () => {
    expect(src).toContain(`"marylandbusiness.online": SHARE_IMAGES["maryland-business-online"]`);
    expect(src).toContain(`"seo-fundamentals.marylandinsights.com": SHARE_IMAGES["seo-fundamentals"]`);
    expect(src).toMatch(/<img src=\{SHOTS\[hostOf\(t\)\]\.path\} alt=\{SHOTS\[hostOf\(t\)\]\.alt\} width=\{SHARE_IMAGE_SIZE\.width\} height=\{SHARE_IMAGE_SIZE\.height\}/);
    expect(src).not.toMatch(/tp-site-shot[^>]*aria-hidden/);
  });
});

describe("a blog post's generated card", () => {
  it("draws the post's cover from its 16:9 article image address", () => {
    const image = articleImages("https://cdn.sanity.io/images/p/d/abc-1740x1320.webp");
    expect(typeof cardPicture({ graph: [{ "@type": "BlogPosting", image }] })).toBe("string");
    expect(cardPicture({ graph: [{ "@type": "BlogPosting", image }] })).toBe(image[0].url);
    expect(cardPicture({ graph: [{ "@type": "BlogPosting", image: "https://site.test/p.png" }] })).toBe("https://site.test/p.png");
    expect(cardPicture({ graph: [{ "@type": "WebPage" }] })).toBeUndefined();
  });
});
