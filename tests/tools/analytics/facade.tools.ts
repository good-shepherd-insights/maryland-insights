// The browser analytics module (src/lib/analytics): consent gating, GPC, replay pages, server linking,
// data-track clicks and email scrubbing, against the in-memory adapter.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { analyticsActive, captureError, getConsent, identify, initAnalytics, resetAnalyticsForTests, setConsent, track } from "../../../src/lib/analytics";
import { memoryAdapter } from "../../../src/lib/analytics/adapters/memory";
import { ctaTarget } from "../../../src/lib/analytics/cta";
import { replayAllowed, scrubDeep, scrubEmails } from "../../../src/lib/analytics/privacy";

type Handler = (e: any) => void;
let handlers: Record<string, Handler[]>;
let mainForm: boolean;

function fakePage(pathname = "/blog/a-post") {
  handlers = {};
  mainForm = false;
  vi.stubGlobal("location", { hostname: "marylandinsights.com", pathname });
  vi.stubGlobal("document", {
    addEventListener: (type: string, fn: Handler) => void (handlers[type] ??= []).push(fn),
    querySelector: (sel: string) => (sel === "main form" && mainForm ? {} : null),
    querySelectorAll: () => [],
  });
}

const click = (el: { dataset: Record<string, string> }) =>
  handlers.click.forEach((fn) => fn({ target: { closest: (sel: string) => (sel === "[data-track]" ? el : null) } }));

beforeEach(() => fakePage());
afterEach(() => { resetAnalyticsForTests(); vi.unstubAllGlobals(); });

describe("consent gating", () => {
  it("sends nothing before the visitor answers", () => {
    const m = memoryAdapter();
    initAnalytics(m.adapter, {});
    track("cta_click", { cta_location: "header", cta_target: "contact" });
    captureError(new Error("x"));
    identify("a@b.com");
    expect(m.calls.filter((c) => ["capture", "captureException", "identify"].includes(c.method))).toEqual([]);
    expect(getConsent()).toBe("pending");
    expect(analyticsActive()).toBe(true);
  });

  it("Accept opts in, links server requests to this host, starts replay on an allowed page and sends events", () => {
    const m = memoryAdapter();
    initAnalytics(m.adapter, {});
    setConsent("granted");
    track("tool_lookup_submit", { tool_slug: "local-news-planner" });
    expect(m.calls.find((c) => c.method === "optIn")).toBeTruthy();
    expect(m.calls.filter((c) => c.method === "linkServerRequests").slice(-1)[0]?.args).toEqual([["marylandinsights.com"]]);
    expect(m.calls.some((c) => c.method === "startReplay")).toBe(true);
    expect(m.events()).toEqual(["tool_lookup_submit"]);
  });

  it("Decline opts out, stops linking and replay, and still sends anonymous counts", () => {
    const m = memoryAdapter();
    initAnalytics(m.adapter, {});
    setConsent("denied");
    track("cta_click", { cta_location: "header", cta_target: "contact" });
    expect(m.calls.some((c) => c.method === "optOut")).toBe(true);
    expect(m.calls.filter((c) => c.method === "linkServerRequests").slice(-1)[0]?.args).toEqual([[]]);
    expect(m.calls.some((c) => c.method === "startReplay")).toBe(false);
    expect(m.events()).toEqual(["cta_click"]);
  });

  it("identify only after Accept, by the lowercased, trimmed email", () => {
    const m = memoryAdapter();
    initAnalytics(m.adapter, {});
    setConsent("granted");
    identify("  Bob@Example.COM ", { service_name: "local-news-planner" });
    expect(m.calls.find((c) => c.method === "identify")?.args).toEqual(["bob@example.com", { service_name: "local-news-planner", email: "bob@example.com" }]);
  });

  it("treats Global Privacy Control as Decline when there is no stored answer", () => {
    const m = memoryAdapter();
    initAnalytics(m.adapter, { globalPrivacyControl: true });
    expect(getConsent()).toBe("denied");
    expect(m.calls.some((c) => c.method === "optOut")).toBe(true);
  });

  it("keeps a stored Accept even with Global Privacy Control (the visitor chose it later)", () => {
    const m = memoryAdapter("granted");
    initAnalytics(m.adapter, { globalPrivacyControl: true });
    expect(getConsent()).toBe("granted");
    expect(m.calls.some((c) => c.method === "optOut")).toBe(false);
  });

  it("with no adapter (no key, or a preview) does nothing and stays inactive", () => {
    initAnalytics(null, {});
    expect(analyticsActive()).toBe(false);
    expect(() => track("cta_click", { cta_location: "x", cta_target: "other" })).not.toThrow();
  });
});

describe("session replay pages", () => {
  it("never records the contact page, tool pages or pages with a form in the main content", () => {
    expect(replayAllowed("/contact", false)).toBe(false);
    expect(replayAllowed("/tools/local-news-planner", false)).toBe(false);
    expect(replayAllowed("/blog/a-post", true)).toBe(false);
    expect(replayAllowed("/blog/a-post", false)).toBe(true);
    expect(replayAllowed("/tools", false)).toBe(true);
  });

  it("stops replay after Accept on a tool page", () => {
    fakePage("/tools/local-seo-gbp-audit");
    const m = memoryAdapter();
    initAnalytics(m.adapter, {});
    setConsent("granted");
    expect(m.calls.some((c) => c.method === "startReplay")).toBe(false);
    expect(m.calls.some((c) => c.method === "stopReplay")).toBe(true);
  });
});

describe("data-track markup", () => {
  it("sends the catalog event named by data-track, with data-track-* properties in snake_case", () => {
    const m = memoryAdapter("granted");
    initAnalytics(m.adapter, {});
    click({ dataset: { track: "cta_click", trackCtaLocation: "header", trackCtaTarget: "contact" } });
    expect(m.calls.filter((c) => c.method === "capture").map((c) => c.args)).toEqual([["cta_click", { cta_location: "header", cta_target: "contact" }]]);
  });

  it("ignores names that aren't in the catalog", () => {
    const m = memoryAdapter("granted");
    initAnalytics(m.adapter, {});
    click({ dataset: { track: "made_up_event" } });
    expect(m.events()).toEqual([]);
  });
});

describe("privacy helpers", () => {
  it("scrubs plain and URL-encoded emails, deeply", () => {
    expect(scrubEmails("/x?e=bob@example.com&f=sue%40example.org")).toBe("/x?e=[email]&f=[email]");
    expect(scrubDeep({ a: ["bob@example.com"], b: { c: 1 } })).toEqual({ a: ["[email]"], b: { c: 1 } });
  });

  it("names a link's CTA target from where it points", () => {
    expect(ctaTarget("mailto:sales@marylandinsights.com")).toBe("email_sales");
    expect(ctaTarget("/contact")).toBe("contact");
    expect(ctaTarget("https://marylandinsights.com/tools")).toBe("tools");
    expect(ctaTarget("/tools/local-news-planner")).toBe("tool_open");
    expect(ctaTarget("/services/local-seo")).toBe("service");
    expect(ctaTarget("https://example.com")).toBe("other");
  });
});
