import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The brand icon set lives at stable root paths (public/) and Base.astro links every file.
// Google's favicon guidelines: rel="icon", square, a multiple of 48px, crawlable URL.

const base = readFileSync("src/layouts/Base.astro", "utf8");
const pngSize = (path: string) => {
  const b = readFileSync(path);
  expect(b.subarray(1, 4).toString()).toBe("PNG");
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

describe("favicon set", () => {
  it("uses Waypoint's icon files byte for byte", () => {
    // Same files as seo.marylandinsights.com (open-seo src/public): favicon.ico, 16/32 PNGs, apple-touch, android-chrome 192/512.
    const md5 = (f: string) => createHash("md5").update(readFileSync(f)).digest("hex");
    expect(md5("public/favicon.ico")).toBe("656e013138d66b884c7f0d58766dbaa5");
    expect(md5("public/apple-touch-icon.png")).toBe("75fad612e22ecedb4e7c225c80d81dad");
    expect(md5("public/favicon-32x32.png")).toBe("cb28e0aadc04df234c7a231134c37ebc");
    expect(md5("public/favicon-16x16.png")).toBe("a63afa4209552ce7a783d34cd88b8f17");
    expect(md5("public/icon-192.png")).toBe("eaacc2b330f232c906baea48624f5fcd");
    expect(md5("public/icon-512.png")).toBe("5fdb5ade5cc748280dd7e8abe926e932");
  });

  it("is linked from the page head", () => {
    expect(base).toMatch(/rel: "icon", href: "\/favicon\.ico", sizes: "48x48"/);
    expect(base).toMatch(/rel: "icon", href: "\/favicon-32x32\.png", type: "image\/png", sizes: "32x32"/);
    expect(base).toMatch(/rel: "icon", href: "\/favicon-16x16\.png", type: "image\/png", sizes: "16x16"/);
    expect(base).not.toMatch(/favicon\.svg|favicon-96x96/);
    expect(base).toMatch(/rel: "apple-touch-icon", href: "\/apple-touch-icon\.png"/);
    expect(base).toMatch(/rel: "manifest", href: "\/site\.webmanifest"/);
  });

  it("has square PNGs at the stated sizes", () => {
    for (const [file, size] of [["public/favicon-16x16.png", 16], ["public/favicon-32x32.png", 32], ["public/apple-touch-icon.png", 180], ["public/icon-192.png", 192], ["public/icon-512.png", 512]] as const) {
      expect(pngSize(file), file).toEqual([size, size]);
      expect(statSync(file).size, file).toBeLessThan(60_000);
    }
  });

  it("has a favicon.ico holding 16, 32 and 48px images", () => {
    const b = readFileSync("public/favicon.ico");
    expect(b.readUInt16LE(2)).toBe(1);
    const sizes = Array.from({ length: b.readUInt16LE(4) }, (_, i) => b.readUInt8(6 + i * 16) || 256);
    expect(sizes).toEqual([16, 32, 48]);
  });

  it("has a manifest that points at real files", () => {
    const m = JSON.parse(readFileSync("public/site.webmanifest", "utf8"));
    expect(m.name).toBe("Maryland Insights");
    for (const icon of m.icons) expect(existsSync(`public${icon.src}`), icon.src).toBe(true);
  });

  it("keeps the old /images/favicon.ico and is not blocked by robots.txt", () => {
    expect(existsSync("public/images/favicon.ico")).toBe(true);
    const robots = readFileSync("public/robots.txt", "utf8");
    expect(robots).not.toMatch(/Disallow: \/(favicon|apple-touch|icon-|site\.webmanifest)/);
  });
});
