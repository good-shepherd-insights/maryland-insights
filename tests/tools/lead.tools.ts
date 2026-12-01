import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { auditServiceFromSlug } from "../../src/lib/crm/auditService";
import { isEmail, saveLead } from "../../src/lib/tools/lead";
import { fixture, renderTool, textOf } from "./harness";

const ok = () => vi.fn().mockResolvedValue(new Response(null, { status: 200 }));

describe("tool email capture (saveLead)", () => {
  it("posts the email and the tool's id to /api/lead, which knows the tool's readable name", async () => {
    const post = ok();
    expect(await saveLead("local-news-planner", " Owner@Example.com ", " Trade Whims ", post)).toBe("saved");
    const [url, init] = post.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/lead");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ email: "owner@example.com", service: "local-news-planner", business: "Trade Whims" });
    expect(auditServiceFromSlug("local-news-planner")).toBe("Local News Planner");
    expect(auditServiceFromSlug("google-post-generator")).toBe("Google Post Generator");
  });

  it("sends the same email for the same tool once, even when asked twice at once", async () => {
    const post = ok();
    const [a, b] = await Promise.all([saveLead("google-post-generator", "once@example.com", "", post), saveLead("google-post-generator", "ONCE@example.com", "", post)]);
    expect([a, b]).toEqual(["saved", "saved"]);
    expect(post).toHaveBeenCalledOnce();
  });

  it("reports a failure and lets a later try go through", async () => {
    const post = vi.fn().mockResolvedValueOnce(new Response(null, { status: 502 })).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(new Response(null, { status: 200 }));
    expect(await saveLead("google-post-generator", "retry@example.com", "", post)).toBe("failed");
    await Promise.resolve();
    expect(await saveLead("google-post-generator", "retry@example.com", "", post)).toBe("failed");
    await Promise.resolve();
    expect(await saveLead("google-post-generator", "retry@example.com", "", post)).toBe("saved");
    expect(post).toHaveBeenCalledTimes(3);
  });

  it("checks email shape", () => {
    expect(isEmail("a@b.co")).toBe(true);
    expect(isEmail("nope")).toBe(false);
  });
});

describe("the tools' email forms say the email is saved and link the privacy policy", () => {
  it("Local News Planner", async () => {
    const html = await renderTool(fixture("local-news-planner"));
    const text = textOf(html);
    expect(text).toContain("We save your email so Maryland Insights can follow up about your release.");
    expect(text).not.toContain("Nothing is sent from this page");
    expect(html).toMatch(/id="lpa-email-hint"[^>]*>[^]*?<a href="\/privacy-policy"[^>]*>Privacy policy<\/a>/);
    expect(html).toMatch(/data-lpa-lead[^>]*hidden/);
    const src = readFileSync("src/layouts/components/tools/local-pr-angles/Tool.astro", "utf8");
    expect(src).toContain('saveLead("local-news-planner"');
  });

  it("Google Post Generator", async () => {
    const html = await renderTool("google-post-generator");
    const text = textOf(html);
    expect(text).toContain("We save your email so Maryland Insights can follow up");
    expect(text).not.toContain("Nothing is sent from this site");
    expect(html).toMatch(/id="lpd-email-note"[^>]*>[^]*?<a href="\/privacy-policy"[^>]*>Privacy policy<\/a>/);
    expect(html).toMatch(/data-lpd-lead[^>]*hidden/);
    const src = readFileSync("src/layouts/components/tools/local-post-drafts/Tool.astro", "utf8");
    expect(src).toContain('saveLead("google-post-generator"');
    expect(src).toContain("submit.disabled = true");
  });
});
