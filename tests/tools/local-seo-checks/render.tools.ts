import { describe, expect, it } from "vitest";
import { copy, type ToolPage } from "../../../src/lib/tools/content";
import { ALL_CHECKS, COPY_KEYS, COPY_TOKENS, MARKS, auditCounts, checkView, errorReason, rankCounts, type ScanCopy } from "../../../src/lib/tools/local-seo-checks/view";
import { type Check, type ScanError } from "../../../src/lib/tools/scan-query";
import { fill } from "../../../src/lib/tools/text";
import { getJson } from "../../../src/lib/tools/client";
import { fixture, renderTool, textOf } from "../harness";

const SLUG = "local-seo-gbp-audit";
const doc = () => fixture(SLUG);
const t = (): ScanCopy => copy(doc(), COPY_KEYS, { tokens: COPY_TOKENS }) as ScanCopy;
const without = (key: string): ToolPage => ({ ...doc(), copy: doc().copy.filter((c) => c.key !== key) });
const withValue = (key: string, value: string): ToolPage => ({ ...doc(), copy: doc().copy.map((c) => (c.key === key ? { ...c, value } : c)) });

describe("Local SEO / GBP Audit page (approved merged boards GPAM-01 to GPAM-12)", () => {
  it("renders the form, the hidden results and the sources from the document", async () => {
    const html = await renderTool(SLUG);
    const text = textOf(html);
    const c = t();
    for (const k of ["formLead", "businessLabel", "phraseLabel", "runButton", "checksTitle", "checksLead", "rankLead", "reviewTitle", "reviewLead", "signTitle", "copyButton", "reviewTest", "overGapLead", "statMissLabel", "statPagesLabel", "tableLead", "firmsNote", "tradeHint"] as const) expect(text, k).toContain(c[k]);
    // The tool's name leads the h1, highlighted.
    expect(html).toMatch(/<h1[^>]*id="gpa-form-h"[^>]*><mark>Local SEO \/ GBP Audit:<\/mark>/);
    // Highlighted words of each fixed heading are in a <mark>.
    expect(html).toContain(`<mark>${c.formMark}:</mark>`);
    expect(html).toContain(`<mark>${c.tableMark}</mark>`);
    expect(html).toContain(`<mark>${c.checksMark}</mark>`);
    expect(html).toContain(`<mark>${c.reviewMark}</mark>`);
    expect(html).toContain('role="combobox"');
    expect(html).toMatch(/<div class="gpa-results tl-results"[^>]*hidden/);
    expect(html).toMatch(/<div class="gpa-zips"[^>]*hidden/);
    expect(html).toContain('data-tool-props="gpa"');
    expect(text).not.toMatch(/\{\w+\}/);
  });

  it("never asks the visitor to check something by hand", async () => {
    const text = textOf(await renderTool(SLUG));
    const all = [text, ...doc().copy.map((x) => x.value), ...(doc().faqs ?? []).map((f) => `${f.question} ${f.answer}`)].join("\n");
    expect(all).not.toMatch(/check (it |them )?yourself|check in your business profile|three to check/i);
  });

  it("fails the build when copy is missing, uses a token the code does not fill, or a mark is not in its title", async () => {
    await expect(renderTool(without("rankLead"))).rejects.toThrow(/missing copy: rankLead/);
    await expect(renderTool(withValue("check.photos.pass", "{count} photos in {year}"))).rejects.toThrow(/\{year\}/);
    await expect(renderTool(withValue("runButton", "Run {now}"))).rejects.toThrow(/no tokens/);
    await expect(renderTool(withValue("formMark", "not in the title"))).rejects.toThrow(/must be words of "formTitle"/);
    for (const [title, mark] of MARKS) expect(t()[title]).toContain(t()[mark]);
  });

  it("has words for every check and state", () => {
    const c = t();
    const samples: Check[] = [
      { id: "status", state: "pass", detail: null },
      { id: "status", state: "fail", detail: "temporary" },
      { id: "status", state: "fail", detail: "permanent" },
      { id: "status", state: "fail", detail: "future" },
      { id: "status", state: "fail", detail: null },
      { id: "category", state: "pass", label: "Roofing contractor" },
      { id: "category", state: "pass", label: null },
      { id: "category", state: "fail", label: null },
      { id: "hours", state: "pass", days: ["Monday: 7:00 AM – 5:00 PM", "Tuesday: 7:00 AM – 5:00 PM", "Wednesday: Closed"] },
      { id: "hours", state: "pass", days: [] },
      { id: "hours", state: "fail", days: [] },
      { id: "photos", state: "pass", count: 4, capped: false },
      { id: "photos", state: "pass", count: 1, capped: false },
      { id: "photos", state: "pass", count: 10, capped: true },
      { id: "photos", state: "fail", count: 0, capped: false },
      { id: "website", state: "pass", host: "example.com" },
      { id: "website", state: "fail", host: null },
      { id: "reviews", state: "pass", count: 1234, rating: 4.25 },
      { id: "reviews", state: "pass", count: 2, rating: null },
      { id: "reviews", state: "pass", count: 1, rating: 5 },
      { id: "reviews", state: "pass", count: 1, rating: null },
      { id: "reviews", state: "fail", count: 0, rating: null },
      { id: "reviewLink", state: "pass" },
      { id: "reviewLink", state: "fail" },
      { id: "serviceArea", state: "pass", kind: "service-area" },
      { id: "serviceArea", state: "pass", kind: "storefront" },
      { id: "posts", state: "pass", latest: "2026-11-20T00:00:00.000Z", count: 2 },
      { id: "posts", state: "fail", latest: "2026-08-01T00:00:00.000Z", count: 2 },
      { id: "posts", state: "fail", latest: null, count: 0 },
      { id: "replies", state: "pass", replied: 5, read: 5 },
      { id: "replies", state: "fail", replied: 2, read: 5 },
    ];
    expect(new Set(samples.map((s) => s.id))).toEqual(new Set(ALL_CHECKS));
    for (const s of samples) {
      const v = checkView(s, c);
      for (const part of [v.title, v.result, v.stateLabel]) {
        expect(part.trim()).not.toBe("");
        expect(part).not.toMatch(/\{\w+\}/);
      }
    }
    expect(checkView(samples[8], c).result).toBe("Mon to Tue, 7:00 AM to 5:00 PM; Wed, Closed");
    expect(checkView(samples[17], c).result).toBe("1,234, rated 4.3");
    expect(checkView(samples[5], c).result).toBe("Roofing contractor");
    expect(checkView(samples[29], c).result).toContain("5");
    expect(checkView(samples[30], c).result).toBe(fill(c["check.replies.fail"], { replied: "2", read: "5" }));
    expect(checkView(samples[27], c).result).toContain("30");
  });

  it("words every error, and counts what the title and bar show", () => {
    const c = t();
    const codes: ScanError[] = ["bad-request", "not-found", "rate-limited", "upstream-failed", "not-configured"];
    for (const code of [...codes, "network", 42, null]) expect(errorReason(code, c).trim()).not.toBe("");
    expect(errorReason("anything", c)).toBe(c["error.network"]);
    expect(auditCounts([{ id: "hours", state: "pass", days: [] }, { id: "website", state: "fail", host: null }])).toEqual({ passed: 1, total: 2 });
    expect(rankCounts([{ ok: true, rank: 1 }, { ok: true, rank: 9 }, { ok: true, rank: null }, { ok: false, rank: null }], 3)).toEqual({ checked: 3, found: 2, top3: 1, failed: 1 });
  });

  it("maps a non-JSON error page (a 504 timeout) to Google failing, not to the visitor's connection", async () => {
    const answer = (status: number, body: string) => (async () => new Response(body, { status })) as unknown as typeof fetch;
    const r = await getJson("/api/tool-scan?x", { fetch: answer(504, "<html>FUNCTION_INVOCATION_TIMEOUT</html>") });
    expect(r).toMatchObject({ ok: false, code: "upstream-failed" });
    expect(errorReason(r.ok ? null : r.code, t())).toBe(t()["error.upstreamFailed"]);
  });

  it("keeps headings clear of the sticky header, uses one mark system and has no raw hex", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../../../src/layouts/components/tools/local-seo-checks/Tool.astro", import.meta.url), "utf8");
    expect(src).toMatch(/scroll-margin-top:\s*\d+px/);
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
    expect(src).not.toMatch(/text-transform:\s*uppercase|border-radius:\s*[1-9]|linear-gradient|letter-spacing:\s*\.\d+em/);
    // The review link opens in a new tab and says so to screen readers.
    expect(src).toMatch(/target="_blank"[^>]*>\{t\.reviewOpen\} <span class="gpa-sr">\{t\.newTab\}<\/span>/);
  });

  it("names no posts-and-replies data source anywhere on the page", () => {
    expect(JSON.stringify(doc())).not.toMatch(/Olostep/);
    expect((doc().faqs ?? []).some((f) => f._key === "f1")).toBe(false);
  });
});

describe("Google Maps attribution (Places API policies)", () => {
  it("shows the official logo, labelled and untranslated, by every block of Google content", async () => {
    const html = await renderTool(SLUG);
    const marks = html.match(/<span class="gmp-attribution[^"]*" translate="no"><img src="\/tools\/google-maps-logo\.svg" width="98" height="18" alt="Google Maps"/g) ?? [];
    // Business search, Maps top 3 stat, rating, listing card, check list, map, ZIP table, review sign, review link.
    expect(marks.length).toBe(9);
    const { readFileSync } = await import("node:fs");
    const logo = readFileSync(new URL("../../../public/tools/google-maps-logo.svg", import.meta.url), "utf8");
    expect(logo).toContain('viewBox="0 0 98 18"');
    expect(logo).not.toMatch(/<script|href=/i);
  });
});

describe("business-first form (the live Local SEO page's lookup)", () => {
  it("shows only the business field until a listing is picked, with the live page's words", async () => {
    const html = await renderTool(SLUG);
    expect(html).toMatch(/<div class="gpa-after"[^>]*hidden/);
    expect(html).toMatch(/<p class="gpa-not-listed"[^>]*hidden/);
    const c = t();
    expect([c.businessLabel, c.businessPlaceholder, c.businessSearching, c.businessNone, c.businessChange, c.notListed, c.notYours]).toEqual([
      "Business name", "Ames HVAC Services", "Searching Maryland Businesses", "No match — keep typing manually", "Change business", "Business not listed?", "Not your business listing?",
    ]);
    expect(fill(c.formTitlePicked, { business: "Acme" })).toContain("Acme");
    expect(fill(c.runButtonPicked, { business: "Acme" })).toBe("Audit Acme");
    expect(c.phraseLabel).toBe("Google search keyword");
    expect(html).toContain('placeholder="Ames HVAC Services"');
  });
});

describe("nothing of the Local SEO Audit is lost (its words under va.)", () => {
  const va = (k: string) => doc().copy.find((x) => x.key === `va.${k}`)?.value as string;

  it("keeps every Local SEO Audit word, and renders its form fields, map key, table, market, call to action and sources", async () => {
    const html = await renderTool(SLUG);
    const text = textOf(html);
    for (const k of ["siteLabel", "siteHint", "tradeLabel", "colZip", "colRank", "colPage", "colHomes", "colPre1980", "colOwner", "statHomes", "statPre1980", "statOwner", "statFirmsNote", "barsTitle", "ctaLine", "ctaLabel"]) expect(text, k).toContain(va(k));
    expect(html).toContain(`<mark>${va("marketMark")}</mark>`);
    expect(html).toContain(`<mark>${va("ctaMark")}</mark>`);
    expect(html).toContain(`href="${va("ctaHref")}"`);
    for (const k of ["legendBoth", "legendMaps", "legendPage", "legendNone"]) expect(text, k).toContain(va(k));
    for (const sel of ["data-gpa-site", "data-gpa-trade", "data-gpa-map", "data-gpa-legend", "data-gpa-rows", "data-gpa-bars", 'data-gpa-mstat="firms"', "data-gpa-towns-sec"]) expect(html, sel).toContain(sel);
    expect(text).toContain("County Business Patterns");
  });

  it("offers every trade in the firm data, labelled from its copy", async () => {
    const html = await renderTool(SLUG);
    const { industries } = await import("../../../src/lib/tools/data");
    for (const naics of Object.keys(industries)) {
      const label = va(`trade${naics}`);
      expect(label, naics).toBeTruthy();
      expect(html).toContain(`<option value="${naics}"`);
    }
    expect(html).toMatch(/<option value="238220" selected/);
  });

  it("draws the example from real Census ZIP Code shapes, shaded by where the business shows up, tagged as an example", async () => {
    const html = await renderTool(SLUG);
    expect(html.match(/<svg class="zmap"/g)?.length).toBeGreaterThanOrEqual(2);
    expect(html.match(/Example results/g)?.length).toBeGreaterThanOrEqual(2);
    expect(textOf(html)).toContain(`${va("legendNone")}: 3`);
  });

  it("hands the script the ZIP index, county names and the Local SEO Audit words, and stays small", async () => {
    const html = await renderTool(SLUG);
    const json = /data-tool-props="gpa"[^>]*>([^<]*)</.exec(html)?.[1];
    const props = JSON.parse(json!.replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
    expect(props.index["021"]).toContain("21701");
    expect(props.countyNames["021"]).toBe("Frederick County");
    expect(props.va.legendNone).toBe(va("legendNone"));
    expect(props.va.ctaLine).toBeUndefined();
  });

  it("fails the build when a kept Local SEO Audit word is missing or its call to action points off-site", async () => {
    await expect(renderTool(without("va.gapsOutside"))).rejects.toThrow(/missing copy: va.gapsOutside/);
    await expect(renderTool(withValue("va.ctaHref", "http://elsewhere.example"))).rejects.toThrow(/va.ctaHref/);
    await expect(renderTool(withValue("va.marketMark", "Nope"))).rejects.toThrow(/va.marketMark/);
  });

  it("merges both tools' FAQs and sources, with no duplicate addresses and no retired question", () => {
    const faqs = doc().faqs ?? [];
    expect(faqs.length).toBe(16);
    expect(faqs.some((f) => /check my Business Profile/i.test(f.question))).toBe(false);
    const urls = (doc().sources ?? []).map((x) => x.url);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls.some((u) => u.includes("sitemaps.org"))).toBe(true);
    expect(urls.some((u) => u.includes("support.google.com/business/answer/7091"))).toBe(true);
  });
});
