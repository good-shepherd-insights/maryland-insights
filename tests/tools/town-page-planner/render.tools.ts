import { describe, expect, it } from "vitest";
import { copy } from "../../../src/lib/tools/content";
import { countyPayload } from "../../../src/lib/tools/county";
import { counties } from "../../../src/lib/tools/data";
import { formatNumber } from "../../../src/lib/tools/format";
import { countyInputs, rankZips } from "../../../src/lib/tools/town-page-planner/planner";
import { fill } from "../../../src/lib/tools/text";
import { fixture, renderTool, textOf } from "../harness";

const doc = fixture("service-area-page-planner");
const t = copy(doc, ["formTitle", "planTitle", "tierNow", "tierNext", "tierLater", "titlePattern", "metricPre1980", "zipLabel", "runLabel", "rankPre1980", "rankUnits", "rankOwner", "titleTrade238220", "planFor", "trade238220", "adviceTitle", "excludedNoHomes", "excludedMissing"]);

describe("town page planner render", () => {
  it("prerenders the first county's plan from the data, every word from the copy", async () => {
    const html = await renderTool("service-area-page-planner");
    const text = textOf(html);
    const first = counties[0];
    const plan = rankZips(countyInputs(countyPayload(first.fips)), "pre1980");
    expect(plan.ranked.length).toBeGreaterThan(0);
    for (const k of ["formTitle", "planTitle", "tierNow", "tierNext", "tierLater", "runLabel", "rankPre1980", "rankUnits", "rankOwner", "adviceTitle"] as const) expect(text).toContain(t[k]);
    expect(text).toContain(fill(t.planFor, { area: first.name, trade: t.trade238220, measure: t.rankPre1980 }));
    const top = plan.ranked[0];
    expect(text).toContain(fill(t.zipLabel, { zip: top.zip }));
    expect(text).toContain(fill(t.metricPre1980, { count: formatNumber(top.value)! }));
    expect(text).toContain(fill(t.titlePattern, { trade: t.titleTrade238220, zip: top.zip, county: first.name }));
    // Cards appear in rank order, each once.
    const order = [...html.matchAll(/class="pp-card" data-zip="(\d{5})"/g)].map((m) => m[1]);
    expect(order).toEqual(plan.ranked.map((r) => r.zip));
    // Nothing left unfilled, and no copy key leaked.
    expect(text).not.toMatch(/\{\w+\}/);
    // Accessible structure: labelled controls, a radio group with a legend, a live status region.
    expect(html).toMatch(/<legend[^>]*>[^<]*<\/legend>/);
    expect(html).toMatch(/<label[^>]*for="pp-zips"/);
    expect(html).toMatch(/<label[^>]*for="pp-site"/);
    expect(html).toMatch(/id="pp-plan-status"[^>]*role="status"|role="status"[^>]*id="pp-plan-status"/);
    expect(html).toContain('aria-busy="false"');
    expect(html).toContain('data-tool-props="pp"');
  });

  it("lists the ZIP areas it left out of the prerendered plan", async () => {
    const html = await renderTool("service-area-page-planner");
    const plan = rankZips(countyInputs(countyPayload(counties[0].fips)), "pre1980");
    const noHomes = plan.excluded.filter((e) => e.reason === "noHomes").map((e) => e.zip);
    const missing = plan.excluded.filter((e) => e.reason === "missing").map((e) => e.zip);
    const text = textOf(html);
    if (noHomes.length) expect(text).toContain(fill(t.excludedNoHomes, { count: noHomes.length, zips: noHomes.join(", ") }));
    if (missing.length) expect(text).toContain(fill(t.excludedMissing, { count: missing.length, zips: missing.join(", ") }));
    if (!plan.excluded.length) expect(html).toMatch(/<div class="pp-notes" data-pp-notes>\s*<\/div>/);
  });

  it("fails the build when a copy key is missing", async () => {
    const broken = { ...doc, copy: doc.copy.filter((c) => c.key !== "titlePattern") };
    await expect(renderTool(broken)).rejects.toThrow(/titlePattern/);
  });
});
