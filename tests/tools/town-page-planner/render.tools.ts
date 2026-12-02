import { industries } from "../../../src/lib/tools/data";
import { describe, expect, it } from "vitest";
import { copy } from "../../../src/lib/tools/content";
import { countyPayload } from "../../../src/lib/tools/county";
import { formatNumber } from "../../../src/lib/tools/format";
import { countyInputs, rankZips } from "../../../src/lib/tools/town-page-planner/planner";
import { fill } from "../../../src/lib/tools/text";
import zipNames from "../../../src/data/tools/zip-names.json";
import { fixture, renderTool, textOf } from "../harness";

const doc = fixture("service-area-page-planner");
const t = copy(doc, ["formTitle", "formMark", "wygTitle", "pagesTitle", "adviceTitle", "titlePattern", "runLabel", "rankBtnPre1980", "rankBtnUnits", "rankBtnOwner", "titleTrade238220", "planTitleN", "planLead", "rankPre1980", "excludedNoHomes", "excludedMissing", "excludedNoHomesOne", "excludedMissingOne", "tierNow", "tierNext", "tierLater"]);
const towns = (zipNames as { data: Record<string, string> }).data;

describe("Service Area Page Planner render (boards SAP-01 to SAP-05, A)", () => {
  it("names the tool in the h1 and prerenders Frederick County's plan, every word from the copy", async () => {
    const html = await renderTool("service-area-page-planner");
    const text = textOf(html);
    expect(html).toMatch(/<h1[^>]*id="pp-form-h"[^>]*><mark>Service Area Page Planner:<\/mark>/);
    const payload = countyPayload("021");
    const plan = rankZips(countyInputs(payload), "pre1980");
    const now = plan.ranked.filter((z) => z.tier === "now");
    expect(now.length).toBeGreaterThan(0);
    for (const k of ["wygTitle", "pagesTitle", "adviceTitle", "runLabel", "rankBtnPre1980", "rankBtnUnits", "rankBtnOwner", "tierNow", "tierNext", "tierLater"] as const) expect(text, k).toContain(t[k]);
    expect(text).toContain(fill(t.planTitleN, { count: formatNumber(now.length)! }));
    expect(text).toContain(fill(t.planLead, { total: formatNumber(plan.ranked.length)!, area: payload.county.name, measure: t.rankPre1980 }));
    const top = now[0];
    expect(text).toContain(fill(t.titlePattern, { trade: t.titleTrade238220, zip: top.zip, county: payload.county.name, town: towns[top.zip] ?? payload.county.name }));
    // The pages list holds the Build now ZIP Codes in rank order, each once.
    const order = [...html.matchAll(/class="pp-card" data-zip="(\d{5})"/g)].map((m) => m[1]);
    expect(order).toEqual(now.map((r) => r.zip));
    expect(text).not.toMatch(/\{\w+\}/);
  });

  it("draws real Census ZIP Code maps, offers every trade in a dropdown and the ranking as pressed buttons", async () => {
    const html = await renderTool("service-area-page-planner");
    expect(html.match(/<svg class="zmap"/g)?.length).toBeGreaterThanOrEqual(3);
    expect(html).toMatch(/<label for="pp-trade"/);
    expect(html.match(/<select id="pp-trade"[\s\S]*?<\/select>/)?.[0].match(/<option /g)?.length).toBe(Object.keys(industries).length);
    expect(html).toMatch(/<option value="238220" selected/);
    expect(html).toMatch(/aria-pressed="true"[^>]*data-value="pre1980"/);
    expect(html).toMatch(/<label[^>]*for="pp-site"/);
    expect(html).toMatch(/id="pp-plan-status"[^>]*role="status"|role="status"[^>]*id="pp-plan-status"/);
    expect(html).toContain('data-tool-props="pp"');
  });

  it("lists the ZIP areas it left out of the prerendered plan", async () => {
    const html = await renderTool("service-area-page-planner");
    const plan = rankZips(countyInputs(countyPayload("021")), "pre1980");
    const noHomes = plan.excluded.filter((e) => e.reason === "noHomes").map((e) => e.zip);
    const missing = plan.excluded.filter((e) => e.reason === "missing").map((e) => e.zip);
    const text = textOf(html);
    if (noHomes.length) expect(text).toContain(noHomes.length === 1 ? fill(t.excludedNoHomesOne, { zips: noHomes[0] }) : fill(t.excludedNoHomes, { count: noHomes.length, zips: noHomes.join(", ") }));
    if (missing.length) expect(text).toContain(missing.length === 1 ? fill(t.excludedMissingOne, { zips: missing[0] }) : fill(t.excludedMissing, { count: missing.length, zips: missing.join(", ") }));
  });

  it("fails the build when a copy key is missing or a mark is not in its title", async () => {
    const broken = { ...doc, copy: doc.copy.filter((c) => c.key !== "titlePattern") };
    await expect(renderTool(broken)).rejects.toThrow(/titlePattern/);
    const badMark = { ...doc, copy: doc.copy.map((c) => (c.key === "formMark" ? { ...c, value: "Nope" } : c)) };
    await expect(renderTool(badMark)).rejects.toThrow(/formMark/);
  });
});

describe("local pages sections", () => {
  it("renders the four sections after What you get, with Google's wording and the live Thurmont example", async () => {
    const html = await renderTool("service-area-page-planner");
    const text = textOf(html);
    const at = (s: string) => text.indexOf(s);
    expect(at("What you get")).toBeLessThan(at("What a real local page does for you") === -1 ? Infinity : at("What a real local page does for you"));
    const order = ["What a real local page does for you", "What gets a local page ignored", "A real local page, and a copy Google ignores", "Build local pages the right way"].map(at);
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(text).toContain("Having multiple domain names or pages targeted at specific regions or cities that funnel users to one page");
    expect(text).toContain("Creating substantially similar pages that are closer to search results than a clearly defined, browseable hierarchy");
    expect(text).toContain("That is expert experience, not a measured test.");
    expect(text).toMatch(/\d+% of Thurmont homes were built before 1980, more than the \d+% across Frederick County/);
    expect(html).toMatch(/<mark[^>]*>real local page,<\/mark>/);
  });

  it("never says town page anywhere on the planner", async () => {
    const html = await renderTool("service-area-page-planner");
    expect(textOf(html)).not.toMatch(/town pages?\b/i);
  });

  it("fails the build when a local pages mark is not part of its title", async () => {
    const doc = fixture("service-area-page-planner");
    const bad = { ...doc, copy: doc.copy.map((c) => (c.key === "lpRiskMark" ? { ...c, value: "Nope" } : c)) };
    await expect(renderTool(bad)).rejects.toThrow(/lpRiskMark/);
  });
});
