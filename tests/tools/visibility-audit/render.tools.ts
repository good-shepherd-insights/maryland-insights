import { describe, expect, it } from "vitest";
import { copy } from "../../../src/lib/tools/content";
import { industries } from "../../../src/lib/tools/data";
import { MAX_ZIPS, phraseKey, tradeKey } from "../../../src/lib/tools/visibility-audit/audit";
import { fixture, renderTool, textOf } from "../harness";

const doc = fixture("local-seo-audit");
const t = copy(doc, ["formTitle", "formMark", "listingLabel", "listingPlaceholder", "siteLabel", "tradeLabel", "zipsLabel", "runLabel", "wygTitle", "tableTitle", "marketTitle", "ctaTitle", "ctaLabel", "ctaHref", "sourcesLabel", "colZip", "colFirms", "exampleTag"]);

describe("Local SEO Audit page (boards LSA-01 to LSA-05, A)", () => {
  it("names the tool in the h1 and renders every approved section from the document's copy", async () => {
    const html = await renderTool("local-seo-audit");
    const text = textOf(html);
    expect(html).toMatch(/<h1[^>]*id="va-form-h"[^>]*>Local SEO Audit|<h1[^>]*id="va-form-h"[^>]*><mark>Local SEO Audit:<\/mark>/);
    for (const k of ["listingLabel", "siteLabel", "tradeLabel", "zipsLabel", "runLabel", "tableTitle", "marketTitle", "ctaTitle", "ctaLabel", "sourcesLabel", "colZip", "colFirms", "exampleTag"] as const) expect(text, k).toContain(t[k]);
    expect(text).toContain(t.wygTitle);
    expect(html).toContain(`placeholder="${t.listingPlaceholder}"`);
    expect(html).toContain(`href="${t.ctaHref}"`);
  });

  it("uses the Local SEO page's lookup: only the business field shows until a listing is picked", async () => {
    const html = await renderTool("local-seo-audit");
    expect(html).toMatch(/role="combobox"[^>]*aria-controls="va-listing-list"|aria-controls="va-listing-list"[^>]*role="combobox"/);
    expect(html).toMatch(/<div class="rd-after" hidden data-va-after>/);
    expect(html).toContain('alt="Google Maps"');
    expect(html).toMatch(/<div hidden aria-busy="false" data-va-results>/);
  });

  it("draws the example from real Census ZIP Code shapes, tagged as an example", async () => {
    const html = await renderTool("local-seo-audit");
    expect(html.match(/<svg class="zmap"/g)?.length).toBeGreaterThanOrEqual(2);
    expect(html.match(/Example results/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("offers every trade in the data, with its label from copy, HVAC first chosen", async () => {
    const html = await renderTool("local-seo-audit");
    for (const naics of Object.keys(industries)) {
      const label = doc.copy.find((c) => c.key === tradeKey(naics))?.value;
      expect(label, naics).toBeTruthy();
      expect(html).toMatch(new RegExp(`<option value="${naics}"[^>]*>${label!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</option>`));
      expect(doc.copy.find((c) => c.key === phraseKey(naics))?.value, `phrase ${naics}`).toBeTruthy();
    }
    expect(html).toMatch(/<option value="238220" selected/);
    expect(textOf(html)).not.toMatch(/\{\w+\}/);
  });

  it("embeds the ZIP index and county names for the script, and stays small", async () => {
    const html = await renderTool("local-seo-audit");
    const json = /data-tool-props="va"[^>]*>([^<]*)</.exec(html)?.[1];
    const props = JSON.parse(json!);
    expect(props.max).toBe(MAX_ZIPS);
    expect(props.index["021"]).toContain("21701");
    expect(props.countyNames["021"]).toBe("Frederick County");
    expect(json!.length).toBeLessThan(20000);
  });

  it("fails the build when a required key is missing, a mark is not in its title, or the call to action points off-site", async () => {
    const without = { ...doc, copy: doc.copy.filter((c) => c.key !== "gapsLead") };
    await expect(renderTool(without)).rejects.toThrow(/missing copy: gapsLead/);
    const badMark = { ...doc, copy: doc.copy.map((c) => (c.key === "formMark" ? { ...c, value: "Nope" } : c)) };
    await expect(renderTool(badMark)).rejects.toThrow(/formMark/);
    const bad = { ...doc, copy: doc.copy.map((c) => (c.key === "ctaHref" ? { ...c, value: "http://elsewhere.example" } : c)) };
    await expect(renderTool(bad)).rejects.toThrow(/ctaHref/);
    const stray = { ...doc, copy: doc.copy.map((c) => (c.key === "runLabel" ? { ...c, value: "Run {year}" } : c)) };
    await expect(renderTool(stray)).rejects.toThrow(/runLabel/);
  });
});
