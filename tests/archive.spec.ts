import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ARCHIVED, pickPages } from "../src/lib/seo/pages.mjs";

// Archived pages (docs/ARCHIVE.md) never get a route, so they are never built, in the sitemap or in SEO.
describe("archived pages", () => {
  it("are refused a route even when the CMS still publishes them", () => {
    const rows = [
      { _id: "toolPage-mbe-goal-calculator", _type: "toolPage", slug: { current: "mbe-goal-calculator" }, _createdAt: "2026-01-01" },
      { _id: "toolPage-beps-covered-buildings", _type: "toolPage", slug: { current: "beps-covered-buildings" }, _createdAt: "2026-01-01" },
    ];
    const { routes, refused } = pickPages(rows);
    expect(routes.has("toolPage-mbe-goal-calculator")).toBe(false);
    expect(routes.get("toolPage-beps-covered-buildings")).toBe("/tools/beps-covered-buildings");
    expect(refused.map((r) => r.message).join(" ")).toMatch(/is archived/);
  });

  it("each names an archive folder that exists and documents how to restore it", () => {
    for (const [path, note] of ARCHIVED) {
      const folder = /^(archive\/[a-z0-9-]+)/.exec(note)?.[1];
      expect(folder, path).toBeTruthy();
      expect(existsSync(`${folder}/README.md`), `${folder}/README.md`).toBe(true);
      expect(readFileSync(`${folder}/README.md`, "utf8")).toMatch(/Restore/);
      expect(readFileSync("docs/ARCHIVE.md", "utf8")).toContain(path);
    }
  });

  it("are dropped from the /tools grid", () => {
    expect(readFileSync("src/pages/tools.astro", "utf8")).toMatch(/!ARCHIVED\.has\(/);
  });
});
