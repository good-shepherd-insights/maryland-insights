import { describe, expect, it } from "vitest";
import { copy, type ToolPage } from "../../../src/lib/tools/content";
import { ALL_CHECKS, COPY_KEYS, COPY_TOKENS, auditCounts, checkView, errorReason, rankText, type ScanCopy } from "../../../src/lib/tools/local-seo-checks/view";
import { SCAN_ERRORS, type Check } from "../../../src/lib/tools/scan-query";
import { fixture, renderTool, textOf } from "../harness";

const SLUG = "local-seo-checks";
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
    expect(html).toMatch(/<div class="lsc-results"[^>]*hidden/);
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
    for (const code of [...SCAN_ERRORS, "network", 42, null]) expect(errorReason(code, c).trim()).not.toBe("");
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
