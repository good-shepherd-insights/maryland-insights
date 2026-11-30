import { describe, expect, it } from "vitest";
import { copy, type ToolPage } from "../../../src/lib/tools/content";
import { ALL_CHECKS, COPY_KEYS, COPY_TOKENS, auditCounts, checkView, errorReason, rankAreaText, rankText, type ScanCopy } from "../../../src/lib/tools/local-seo-checks/view";
import { RANK_TOP, type Check, type ScanError } from "../../../src/lib/tools/scan-query";
import { fill } from "../../../src/lib/tools/text";
import { getJson } from "../../../src/lib/tools/client";
import { fixture, renderTool, textOf } from "../harness";

const SLUG = "google-business-profile-audit";
const doc = () => fixture(SLUG);
const t = (): ScanCopy => copy(doc(), COPY_KEYS, { tokens: COPY_TOKENS }) as ScanCopy;
const without = (key: string): ToolPage => ({ ...doc(), copy: doc().copy.filter((c) => c.key !== key) });
const withValue = (key: string, value: string): ToolPage => ({ ...doc(), copy: doc().copy.map((c) => (c.key === key ? { ...c, value } : c)) });

describe("local SEO checks page", () => {
  it("renders the form, results scaffold and sources from the document", async () => {
    const html = await renderTool(SLUG);
    const text = textOf(html);
    const c = t();
    for (const k of ["formTitle", "businessLabel", "phraseLabel", "zipsLabel", "runButton", "auditTitle", "rankTitle", "reviewTitle", "copyButton", "table.zip", "table.rank", "sourcesLabel"] as const) expect(text).toContain(c[k]);
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-controls="lsc-business-list"');
    expect(html).toContain('role="listbox"');
    expect(html).toMatch(/<div class="lsc-results tl-results"[^>]*hidden/);
    expect(html).toContain('data-tool-props="lsc"');
    for (const s of doc().sources ?? []) expect(html).toContain(s.url);
    // Every visible token was filled.
    expect(text).not.toMatch(/\{\w+\}/);
  });

  it("fails the build when copy is missing or uses a token the code does not fill", async () => {
    await expect(renderTool(without("rankTitle"))).rejects.toThrow(/missing copy: rankTitle/);
    await expect(renderTool(withValue("check.photos.pass", "{count} photos in {year}"))).rejects.toThrow(/\{year\}/);
    await expect(renderTool(withValue("runButton", "Run {now}"))).rejects.toThrow(/no tokens/);
  });

  it("has words for every check, state and error", () => {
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
      { id: "hours", state: "pass" },
      { id: "hours", state: "fail" },
      { id: "photos", state: "pass", count: 4, capped: false },
      { id: "photos", state: "pass", count: 10, capped: true },
      { id: "photos", state: "fail", count: 0, capped: false },
      { id: "website", state: "pass", host: "example.com" },
      { id: "website", state: "fail", host: null },
      { id: "reviews", state: "pass", count: 1234, rating: 4.25 },
      { id: "reviews", state: "pass", count: 2, rating: null },
      { id: "reviews", state: "fail", count: 0, rating: null },
      { id: "reviewLink", state: "pass" },
      { id: "reviewLink", state: "fail" },
      { id: "serviceArea", state: "signin" },
      { id: "posts", state: "signin" },
      { id: "replies", state: "signin" },
    ];
    expect(new Set(samples.map((s) => s.id))).toEqual(new Set(ALL_CHECKS));
    for (const s of samples) {
      const v = checkView(s, c);
      for (const part of [v.title, v.rule, v.result, v.stateLabel]) {
        expect(part.trim()).not.toBe("");
        expect(part).not.toMatch(/\{\w+\}/);
      }
    }
    expect(checkView(samples[15], c).result).toContain("1,234");
    expect(checkView(samples[15], c).result).toContain("4.3");
    expect(checkView(samples[5], c).result).toContain("Roofing contractor");
    const codes: ScanError[] = ["bad-request", "not-found", "rate-limited", "upstream-failed", "not-configured"];
    for (const code of [...codes, "network", 42, null]) expect(errorReason(code, c).trim()).not.toBe("");
    expect(errorReason("rate-limited", c)).toBe(c["error.rateLimited"]);
    expect(errorReason("anything", c)).toBe(c["error.network"]);
  });

  it("words each rank cell", () => {
    const c = t();
    expect(rankText({ ok: true, rank: 2 }, 20, c)).toBe("2");
    expect(rankText({ ok: true, rank: null }, 20, c)).toContain("20");
    expect(rankText({ ok: false, rank: null }, 20, c)).toBe(c["rank.failed"]);
  });

  it("counts only public checks in the audit summary", () => {
    expect(auditCounts([{ id: "hours", state: "pass" }, { id: "website", state: "fail", host: null }, { id: "posts", state: "signin" }])).toEqual({ passed: 1, total: 2 });
  });
});

describe("review fixes (tool 05)", () => {
  it("says singular counts in the singular", () => {
    const c = t();
    expect(checkView({ id: "photos", state: "pass", count: 1, capped: false }, c).result).toBe(c["check.photos.passOne"]);
    expect(checkView({ id: "reviews", state: "pass", count: 1, rating: 5 }, c).result).toBe(fill(c["check.reviews.passOne"], { rating: "5.0" }));
    expect(checkView({ id: "reviews", state: "pass", count: 1, rating: null }, c).result).toBe(c["check.reviews.passNoRatingOne"]);
    expect(rankAreaText({ area: "zips", points: [1], countyName: null }, c)).toBe(c["rankArea.zipsOne"]);
    expect(rankAreaText({ area: "zips", points: [1, 2], countyName: null }, c)).toContain("2");
    for (const s of ["check.photos.passOne", "check.reviews.passNoRatingOne", "rankArea.zipsOne", "rankSummary", "rankSummaryOne"] as const) expect(c[s]).not.toMatch(/\b1 (photos|reviews|ZIP areas)\b/);
  });
  it("names the top band with {top}, filled from RANK_TOP, and shows a legend for it", async () => {
    const html = await renderTool(SLUG);
    expect(textOf(html)).toContain(fill(t().rankLegend, { top: RANK_TOP }));
    expect(html).toContain('class="lsc-swatch"');
    await expect(renderTool(withValue("rankSummary", "For “{phrase}”: found in {found} of {checked}, top three in {top3}."))).rejects.toThrow(/must name the top band with \{top\}/);
    for (const k of ["rankSummary", "rankSummaryOne", "rankLegend"] as const) expect(t()[k]).not.toMatch(/\bthree\b/i);
  });
  it("maps a non-JSON error page (a 504 timeout) to Google failing, not to the visitor's connection", async () => {
    const answer = (status: number, body: string) => (async () => new Response(body, { status })) as unknown as typeof fetch;
    const r = await getJson("/api/tool-scan?x", { fetch: answer(504, "<html>FUNCTION_INVOCATION_TIMEOUT</html>") });
    expect(r).toMatchObject({ ok: false, code: "upstream-failed" });
    expect(errorReason(r.ok ? null : r.code, t())).toBe(t()["error.upstreamFailed"]);
  });
  it("words the sign-in checks as public on Google but missing from the Places API", () => {
    const c = t();
    for (const k of ["check.serviceArea.signin", "check.replies.signin"] as const) {
      expect(c[k]).toMatch(/Places API/);
      expect(c[k]).toMatch(/Business Profile APIs/);
      expect(c[k]).not.toMatch(/does not share .* publicly|only with the owner/);
    }
    expect(doc().faqs?.find((f) => f._key === "f1")?.answer).toMatch(/public listing.*Places API/);
  });
  it("shows the scan's loading state, dims old results, tells about the new tab, and has no raw hex", async () => {
    const html = await renderTool(SLUG);
    expect(html).toMatch(/class="tl-status tl-status-show"[^>]*id="lsc-status"|id="lsc-status"[^>]*class="tl-status tl-status-show"/);
    expect(html).toContain('class="lsc-results tl-results"');
    expect(html).toMatch(/<div class="tl-table-wrap" role="region" tabindex="0" aria-labelledby="lsc-caption">/);
    expect(t().reviewOpen).toMatch(/new tab/);
    expect(t().runBusy.trim()).not.toBe("");
    expect(html).not.toMatch(/<style/);
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../../../src/layouts/components/tools/local-seo-checks/Tool.astro", import.meta.url), "utf8");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
  });
});
