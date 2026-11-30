// The tool rendered against data in which the first county's ZIP areas have no estimates at all.
import { describe, expect, it, vi } from "vitest";
import { copy } from "../../../src/lib/tools/content";
import { countyPayload } from "../../../src/lib/tools/county";
import { counties } from "../../../src/lib/tools/data";
import { fill } from "../../../src/lib/tools/text";
import { fixture, renderTool, textOf } from "../harness";

vi.mock("@/lib/tools/county", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../../src/lib/tools/county")>();
  return {
    ...real,
    countyPayload: (fips: string) => {
      const p = real.countyPayload(fips);
      return { ...p, zips: p.zips.map((z) => ({ ...z, homes: null })) };
    },
  };
});

describe("a county with no estimates", () => {
  it("shows the empty state, an empty note in each tier and the left-out ZIPs", async () => {
    const doc = fixture("service-area-page-planner");
    const t = copy(doc, ["planEmpty", "tierEmpty", "excludedMissing"]);
    const html = await renderTool(doc);
    const text = textOf(html);
    expect(html).toMatch(/data-state="empty"[^>]*>|data-state="empty"/);
    expect(text).toContain(t.planEmpty);
    expect(html.match(/class="pp-empty tl-none"/g)?.length).toBe(3);
    expect(html).not.toContain('class="pp-card"');
    const own = countyPayload(counties[0].fips).zips.filter((z) => !z.partial).map((z) => z.zip);
    expect(text).toContain(fill(t.excludedMissing, { count: own.length, zips: own.join(", ") }));
  });
});
