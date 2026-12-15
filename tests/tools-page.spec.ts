import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import copy from "../src/data/tools/tools-page.json";
import sites from "../src/data/tools/beps-sites.json";

// The /tools page (boards TLS-01, TLS-02, TLS-03): every live tool has its section words, and the
// pictures' real data is still there.
const cards = readdirSync("src/data/tools/cms").filter((f) => f.endsWith(".card.json"))
  .map((f) => JSON.parse(readFileSync(`src/data/tools/cms/${f}`, "utf8")))
  .filter((c) => typeof c.link === "string" && c.link.startsWith("/tools/"));
const items = copy.items as Record<string, { what: string; why: string[] }>;

describe("/tools page copy", () => {
  it("has a section for every live tool card, with what it does and two reasons", () => {
    for (const c of cards) {
      const slug = c.link.replace("/tools/", "");
      expect(items[slug], slug).toBeTruthy();
      expect(items[slug].what.length, slug).toBeGreaterThan(40);
      expect(items[slug].why, slug).toHaveLength(2);
    }
  });

  it("names no section that has no live tool card", () => {
    const live = new Set(cards.map((c) => c.link.replace("/tools/", "")));
    for (const slug of Object.keys(items)) expect(live.has(slug), slug).toBe(true);
  });

  it("states no date that goes out of date", () => {
    expect(JSON.stringify(copy)).not.toMatch(/\b(Dec|Jan|Nov) \d{1,2}, 20\d\d\b|\b202[6-9]\b/);
  });

  it("keeps the BEPS example building on the state's list", () => {
    const ubid = (copy.items as any)["beps-covered-buildings"].ubid;
    expect((sites as any).data.rows.some((r: unknown[]) => r[0] === ubid)).toBe(true);
  });

  it("marks the page's headings with words that are in them", () => {
    for (const k of ["hero", "tools", "more"] as const) expect((copy as any)[k].title).toContain((copy as any)[k].mark);
  });
});

describe("/tools page markup", () => {
  const src = readFileSync("src/pages/tools.astro", "utf8");
  const graphic = readFileSync("src/layouts/components/pages/ToolGraphic.astro", "utf8");
  it("draws each tool from the site's own data, not share images", () => {
    expect(src).not.toMatch(/\/images\/tools\/\$\{slug\}\.png|onSiteShot/);
    expect(graphic).toMatch(/ZipMap/);
    expect(graphic).toMatch(/rankZips\(countyInputs\(countyPayload/);
    expect(graphic).toMatch(/verified-all\.json/);
  });
  it("keeps the hero below the fixed header and the h1 line height at 1.3", () => {
    const css = readFileSync("src/styles/tools-page.css", "utf8");
    expect(css).toMatch(/\.tp-hero \{ padding-top:calc\(76 \* var\(--s\)\); \}/);
    expect(css).toMatch(/\.tp \.tp-h1 \{[^}]*line-height:1\.3/);
  });
});
