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
  it("is linked from the page head", () => {
    expect(base).toMatch(/rel: "icon", href: "\/favicon\.ico", sizes: "48x48"/);
    expect(base).toMatch(/rel: "icon", href: "\/favicon\.svg", type: "image\/svg\+xml"/);
    expect(base).toMatch(/rel: "icon", href: "\/favicon-96x96\.png", type: "image\/png", sizes: "96x96"/);
    expect(base).toMatch(/rel: "apple-touch-icon", href: "\/apple-touch-icon\.png"/);
    expect(base).toMatch(/rel: "manifest", href: "\/site\.webmanifest"/);
  });

  it("has square PNGs at the stated sizes", () => {
    for (const [file, size] of [["public/favicon-96x96.png", 96], ["public/apple-touch-icon.png", 180], ["public/icon-192.png", 192], ["public/icon-512.png", 512]] as const) {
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

  it("has a square SVG icon and a manifest that points at real files", () => {
    const svg = readFileSync("public/favicon.svg", "utf8");
    const [, , w, h] = /viewBox="([^"]+)"/.exec(svg)![1].split(" ").map(Number);
    expect(w).toBe(h);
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
