// The tool rendered against a data set in which the default county (Allegany) lists no covered
// buildings and another county (Calvert) has no entry at all.
import { describe, expect, it, vi } from "vitest";
import { copy } from "../../../src/lib/tools/content";
import { fill } from "../../../src/lib/tools/text";
import { fixture, renderTool, textOf } from "../harness";

vi.mock("@/lib/tools/data", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../../src/lib/tools/data")>();
  return {
    ...real,
    counties: real.counties.map((c) =>
      c.fips === "001" ? { ...c, beps: { buildings: 0, types: {}, largest: [] } } : c.fips === "009" ? { ...c, beps: null } : c,
    ),
  };
});

describe("a county with zero buildings", () => {
  it("prerenders the empty line, hides the detail, and marks the county without data on the map", async () => {
    const doc = fixture("beps-covered-buildings");
    const t = copy(doc, ["countyEmpty", "legendMissing", "statMissing", "mapTip"]);
    const html = await renderTool(doc);
    const text = textOf(html);
    expect(text).toContain(fill(t.countyEmpty, { county: "Allegany County" }));
    expect(html).toMatch(/<div class="tl-stack" data-beps-detail hidden/);
    expect(html.match(/<tbody[^>]*data-beps-rows[^>]*>([^]*?)<\/tbody>/)![1].trim()).toBe("");
    expect(html).toMatch(/class="beps-c beps-c-none"[^>]*data-fips="009"/);
    expect(text).toContain(t.legendMissing);
    expect(html).toContain(fill(t.mapTip, { county: "Calvert County", count: t.statMissing }));
    expect(html).toMatch(/style="--s:0"[^>]*data-fips="001"/);
  });
});
