// Guardrails for the analytics module (docs/ANALYTICS.md): only the adapters and the snippet component
// touch PostHog; every data-track value is a catalog event; the snippet loads only with a key in
// production (or locally), with the documented privacy options.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BROWSER_EVENTS, CTA_TARGETS } from "../../../src/lib/analytics/events";
import PostHogTracker from "../../../src/components/tracking/PostHogTracker.astro";
import { renderComponent } from "../harness";

const SRC = fileURLToPath(new URL("../../../src/", import.meta.url));
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(astro|ts|tsx|js|mjs)$/.test(f) ? [p] : [];
  });
const rel = (p: string) => path.relative(SRC, p).split(path.sep).join("/");
const ALLOWED = new Set(["lib/analytics/adapters/posthog.client.ts", "lib/analytics/adapters/posthog.server.ts", "components/tracking/PostHogTracker.astro"]);

describe("only the adapters talk to PostHog", () => {
  it("no other file imports posthog-js or posthog-node, or uses window.posthog", () => {
    const offenders = files(SRC)
      .filter((p) => !ALLOWED.has(rel(p)))
      .filter((p) => /from\s+["']posthog-(?:js|node)(?:\/[^"']*)?["']|import\(\s*["']posthog-|window\.posthog\b|\bposthog\.(?:init|capture)\(/.test(readFileSync(p, "utf8")))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it("every data-track and data-track-view value in the markup is a catalog event, every cta target a catalog value", () => {
    const bad: string[] = [];
    for (const p of files(SRC).filter((f) => f.endsWith(".astro"))) {
      const s = readFileSync(p, "utf8");
      for (const [, name] of s.matchAll(/data-track(?:-view)?="([^"]+)"/g)) if (!(BROWSER_EVENTS as readonly string[]).includes(name)) bad.push(`${rel(p)}: ${name}`);
      for (const [, t] of s.matchAll(/data-track-cta-target="([^"]+)"/g)) if (!(CTA_TARGETS as readonly string[]).includes(t)) bad.push(`${rel(p)}: target ${t}`);
    }
    expect(bad).toEqual([]);
  });
});

describe("PostHog snippet", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("renders nothing without a project key", async () => {
    vi.stubEnv("PUBLIC_POSTHOG_KEY", "");
    vi.stubEnv("PUBLIC_POSTHOG_API_KEY", "");
    expect(await renderComponent(PostHogTracker)).not.toContain("posthog");
  });

  it("renders nothing on a Vercel preview, even with a key", async () => {
    vi.stubEnv("PUBLIC_POSTHOG_KEY", "phc_test");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(await renderComponent(PostHogTracker)).not.toContain("posthog.init");
  });

  it("in production loads through the proxy with the documented privacy options", async () => {
    vi.stubEnv("PUBLIC_POSTHOG_KEY", "phc_test");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "production");
    const html = await renderComponent(PostHogTracker);
    for (const s of [
      "window.__posthog_initialized",
      'api_host: apiHost',
      'defaults: "2026-08-30"',
      'capture_pageview: "history_change"',
      'cookieless_mode: "on_reject"',
      'opt_out_capturing_persistence_type: "cookie"',
      "disable_session_recording: true",
      'maskTextSelector: "*"',
      "recordBody: false",
      "recordHeaders: false",
      "capture_exceptions: true",
    ]) expect(html).toContain(s);
    expect(html).toContain("https://server.marylandinsights.com");
    expect(html).toContain("https://us.posthog.com");
  });
});
