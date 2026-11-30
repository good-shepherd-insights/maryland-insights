import { describe, expect, it } from "vitest";
import { copy } from "../../../src/lib/tools/content";
import { industries } from "../../../src/lib/tools/data";
import { DATA_CHECKS, SIGNIN_CHECKS } from "../../../src/lib/tools/scan-query";
import { MAX_ZIPS } from "../../../src/lib/tools/visibility-audit/audit";
import { phraseKey } from "../../../src/lib/tools/visibility-audit/copy";
import { tradeKey } from "../../../src/lib/tools/text";
import { fill } from "../../../src/lib/tools/text";
import { fixture, renderTool, textOf } from "../harness";

const doc = fixture("visibility-audit");
const t = copy(doc, ["formTitle", "listingLabel", "siteLabel", "tradeLabel", "zipsLabel", "zipsHint", "runLabel", "youTitle", "marketTitle", "tableTitle", "sourcesLabel", "ctaLabel", "ctaHref", "colZip", "colFirms"]);

describe("visibility audit page", () => {
  it("renders the form, every result section and the sources from the document's copy", async () => {
    const html = await renderTool("visibility-audit");
    const text = textOf(html);
    for (const k of ["formTitle", "listingLabel", "siteLabel", "tradeLabel", "zipsLabel", "runLabel", "youTitle", "marketTitle", "tableTitle", "sourcesLabel", "colZip", "colFirms"] as const) expect(text, k).toContain(t[k]);
    expect(text).toContain(fill(t.zipsHint, { max: MAX_ZIPS }));
    expect(html).toContain(`href="${t.ctaHref}"`);
    expect(html).toContain('href="https://www.sitemaps.org/protocol.html"');
  });

  it("offers every trade in the data, with its label from copy, HVAC first chosen", async () => {
    const html = await renderTool("visibility-audit");
    for (const naics of Object.keys(industries)) {
      const label = doc.copy.find((c) => c.key === tradeKey(naics))?.value;
      expect(label, naics).toBeTruthy();
      expect(html).toMatch(new RegExp(`<option value="${naics}"[^>]*>${label!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</option>`));
      expect(doc.copy.find((c) => c.key === phraseKey(naics))?.value, `phrase ${naics}`).toBeTruthy();
    }
    expect(html).toMatch(/<option value="238220" selected/);
  });

  it("has an accessible combobox and live status regions, results hidden until a run, and no leftover tokens", async () => {
    const html = await renderTool("visibility-audit");
    expect(html).toMatch(/role="combobox"[^>]*aria-controls="va-listing-list"|aria-controls="va-listing-list"[^>]*role="combobox"/);
    expect(html).toContain('role="listbox"');
    // One live region for the run, one for "finished", and the listing picker's message line; the per-part boxes are not live.
    expect(html.match(/role="status"/g)?.length).toBe(3);
    expect(html).toMatch(/<div class="tl-results" hidden aria-busy="false" data-va-results[ >]/);
    expect(html).toMatch(/<div class="tl-table-wrap" role="region" tabindex="0" aria-labelledby="va-cap">/);
    expect(html).not.toMatch(/<style/);
    expect(html).toContain('aria-busy="false"');
    expect(textOf(html)).not.toMatch(/\{\w+\}/);
  });

  it("embeds the ZIP index, county names and every check's copy for the script", async () => {
    const html = await renderTool("visibility-audit");
    const json = /data-tool-props="va"[^>]*>([^<]*)</.exec(html)?.[1];
    const props = JSON.parse(json!);
    expect(props.max).toBe(MAX_ZIPS);
    expect(props.index["021"]).toContain("21701");
    expect(props.names["021"]).toBe("Frederick County");
    for (const id of [...DATA_CHECKS, ...SIGNIN_CHECKS]) expect(props.copy[`check.${id}`], id).toBeTruthy();
    expect(json!.length).toBeLessThan(20000);
  });

  it("fails the build when a required key is missing or the call to action points off-site over http", async () => {
    const without = { ...doc, copy: doc.copy.filter((c) => c.key !== "rowRank") };
    await expect(renderTool(without)).rejects.toThrow(/missing copy: rowRank/);
    const bad = { ...doc, copy: doc.copy.map((c) => (c.key === "ctaHref" ? { ...c, value: "http://elsewhere.example" } : c)) };
    await expect(renderTool(bad)).rejects.toThrow(/ctaHref/);
    const stray = { ...doc, copy: doc.copy.map((c) => (c.key === "runLabel" ? { ...c, value: "Run {year}" } : c)) };
    await expect(renderTool(stray)).rejects.toThrow(/runLabel/);
  });

  it("drops the call to action when its copy is left out", async () => {
    const none = { ...doc, copy: doc.copy.filter((c) => !c.key.startsWith("cta")) };
    const html = await renderTool(none);
    expect(html).not.toContain(`href="${t.ctaHref}"`);
  });
});
