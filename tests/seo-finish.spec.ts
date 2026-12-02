import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { articleImages, LOGO_FILES, logoObject } from "../src/lib/seo/graph.mjs";

describe("article images in Google's three shapes", () => {
  const src = "https://cdn.sanity.io/images/089yj83f/production/7c13ad1ba9b1ee5448c5ac01cdce95dc74251a7c-1740x1320.webp";
  const imgs = articleImages(src) as any[];
  it("gives 16:9, 4:3 and 1:1 with sizes, never larger than the source", () => {
    expect(imgs.map((i) => [i.width, i.height])).toEqual([[1740, 979], [1740, 1305], [1320, 1320]]);
    for (const i of imgs) {
      expect(i["@type"]).toBe("ImageObject");
      expect(i.width).toBeLessThanOrEqual(1740);
      expect(i.height).toBeLessThanOrEqual(1320);
      expect(i.url).toBe(`${src}?w=${i.width}&h=${i.height}&fit=crop`);
    }
    expect(imgs.filter((i) => i.width >= 1200)).toHaveLength(3);
  });
  it("leaves a non-Sanity image as it is", () => expect(articleImages("https://example.com/a.jpg")).toEqual(["https://example.com/a.jpg"]));
});

describe("Organization logo", () => {
  it("is a sized raster image at least 112x112 for the site's SVG logo", () => {
    const l = logoObject("https://marylandinsights.com/images/logo.svg") as any;
    expect(l).toEqual({ "@type": "ImageObject", url: "https://marylandinsights.com/images/logo-wordmark.png", width: 1200, height: 396 });
    for (const f of Object.values(LOGO_FILES)) {
      expect(existsSync(`public${f.url}`)).toBe(true);
      const png = readFileSync(`public${f.url}`);
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([f.width, f.height]);
      expect(Math.min(f.width, f.height)).toBeGreaterThanOrEqual(112);
    }
  });
});

describe("robots meta", () => {
  it("lets indexable pages show large image previews and full snippets, and keeps noindex pages plain", () => {
    const base = readFileSync("src/layouts/Base.astro", "utf8");
    expect(base).toContain('const ROBOTS_EXTRAS = "max-image-preview:large, max-snippet:-1, max-video-preview:-1"');
    expect(base).toContain("robotsExtras={seo.noindex ? undefined : ROBOTS_EXTRAS}");
  });
});
