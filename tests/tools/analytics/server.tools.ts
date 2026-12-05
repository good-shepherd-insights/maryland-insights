// Server analytics (src/lib/analytics/api-outcomes.ts): conversions from API answers, personless
// without consent, identify only with consent, errors captured and rethrown.
import { afterEach, describe, expect, it } from "vitest";
import { observeApi } from "../../../src/lib/analytics/api-outcomes";
import { memoryServerAdapter } from "../../../src/lib/analytics/adapters/server-types";
import { setServerAdapterForTests, visitorIds } from "../../../src/lib/analytics/server";

const SID = "0190f6d2-7c1e-7b3a-9f5e-1c2d3e4f5a6b";
const req = (path: string, body: unknown, { consent = false, from = "/tools/local-news-planner", method = "POST" } = {}) =>
  new Request(`https://marylandinsights.com${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      referer: `https://marylandinsights.com${from}`,
      ...(consent ? { "x-posthog-distinct-id": "anon-123", "x-posthog-session-id": SID } : {}),
    },
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });

const answer = (status: number) => async () => new Response(null, { status });

afterEach(() => setServerAdapterForTests(undefined));

describe("lead and newsletter conversions", () => {
  it("records lead_create with the visitor's IDs and identifies them by email, only with consent", async () => {
    const m = memoryServerAdapter();
    setServerAdapterForTests(m.adapter);
    await observeApi(req("/api/lead", { email: "Bob@Example.com ", service: "local-news-planner" }, { consent: true }), "/api/lead", answer(200));
    const capture = m.calls.find((c) => c.method === "capture")!;
    expect(capture.args[0]).toBe("lead_create");
    expect(capture.args[1]).toMatchObject({ form_location: "/tools/local-news-planner", service_name: "local-news-planner", has_consent: true });
    expect(JSON.stringify(capture.args[1])).not.toContain("@");
    expect(capture.context).toEqual({ distinctId: "anon-123", sessionId: SID });
    expect(m.calls.find((c) => c.method === "identify")?.args).toEqual(["bob@example.com", "bob@example.com", "anon-123"]);
  });

  it("without consent: a personless lead_create, has_consent false, no identify", async () => {
    const m = memoryServerAdapter();
    setServerAdapterForTests(m.adapter);
    await observeApi(req("/api/lead", { email: "bob@example.com", service: "x" }), "/api/lead", answer(200));
    expect(m.calls.map((c) => c.method)).toEqual(["capture"]);
    expect(m.calls[0].context).toBeUndefined();
    expect(m.calls[0].args[1]).toMatchObject({ has_consent: false });
  });

  it("records lead_fail and newsletter results from the status, contact as its own location", async () => {
    const m = memoryServerAdapter();
    setServerAdapterForTests(m.adapter);
    await observeApi(req("/api/contact", { email: "a@b.co" }, { from: "/contact" }), "/api/contact", answer(500));
    await observeApi(req("/api/newsletter", { email: "a@b.co", consent: true }), "/api/newsletter", answer(200));
    await observeApi(req("/api/newsletter", { email: "nope" }), "/api/newsletter", answer(400));
    expect(m.calls.filter((c) => c.method === "capture").map((c) => [c.args[0], (c.args[1] as any).form_location ?? (c.args[1] as any).http_status ?? "ok"])).toEqual([
      ["lead_fail", "contact"],
      ["newsletter_signup_create", "ok"],
      ["newsletter_signup_fail", 400],
    ]);
  });
});

describe("tool routes and errors", () => {
  it("records tool_report_generate with the tool from the referring page", async () => {
    const m = memoryServerAdapter();
    setServerAdapterForTests(m.adapter);
    await observeApi(req("/api/geo-check", {}, { from: "/tools/local-seo-gbp-audit" }), "/api/geo-check", answer(502));
    expect(m.calls.find((c) => c.method === "capture")!.args).toEqual(["tool_report_generate", expect.objectContaining({ api_route: "geo-check", tool_slug: "local-seo-gbp-audit", is_success: false, http_status: 502 })]);
  });

  it("reports a 5xx answer once as an ApiError, grouped by route and status, without bodies", async () => {
    const m = memoryServerAdapter();
    setServerAdapterForTests(m.adapter);
    await observeApi(req("/api/lead", { email: "bob@example.com", service: "x" }), "/api/lead", answer(502));
    const errors = m.calls.filter((c) => c.method === "captureException");
    expect(errors).toHaveLength(1);
    const [err, props] = errors[0].args as [Error, Record<string, unknown>];
    expect(err.name).toBe("ApiError");
    expect(err.message).toBe("POST /api/lead returned 502");
    expect(props).toEqual({ route: "/api/lead", method: "POST", status: 502, has_consent: false, $exception_fingerprint: "api-error:/api/lead:502", $issue_name: "/api/lead returned 502" });
    expect(JSON.stringify(props)).not.toContain("@");
    expect(m.calls.filter((c) => c.method === "capture").map((c) => c.args[0])).toEqual(["lead_fail"]);
  });

  it("does not report 4xx answers as errors", async () => {
    const m = memoryServerAdapter();
    setServerAdapterForTests(m.adapter);
    await observeApi(req("/api/newsletter", { email: "nope" }), "/api/newsletter", answer(400));
    await observeApi(req("/api/geo-check", {}), "/api/geo-check", answer(404));
    expect(m.calls.some((c) => c.method === "captureException")).toBe(false);
  });

  it("captures a thrown error and rethrows it unchanged", async () => {
    const m = memoryServerAdapter();
    setServerAdapterForTests(m.adapter);
    const boom = new Error("CRM down");
    await expect(observeApi(req("/api/lead", {}), "/api/lead", async () => { throw boom; })).rejects.toBe(boom);
    expect(m.calls[0]).toMatchObject({ method: "captureException", args: [boom, { route: "/api/lead", method: "POST", has_consent: false }] });
  });

  it("with no PostHog key, passes every answer through and sends nothing", async () => {
    setServerAdapterForTests(null);
    const res = await observeApi(req("/api/lead", { email: "a@b.co" }, { consent: true }), "/api/lead", answer(201));
    expect(res.status).toBe(201);
    expect((await observeApi(req("/api/lead", {}), "/api/lead", answer(503))).status).toBe(503);
  });

  it("with no PostHog key, the real server adapter is off (no client is created)", async () => {
    const { posthogServerAdapter } = await import("../../../src/lib/analytics/adapters/posthog.server");
    expect(posthogServerAdapter()).toBeNull();
  });

  it("accepts only well-formed tracing headers", () => {
    expect(visitorIds(new Headers({ "x-posthog-distinct-id": "abc", "x-posthog-session-id": "not-a-uuid" }))).toEqual({ distinctId: "abc" });
    expect(visitorIds(new Headers({ "x-posthog-distinct-id": "x".repeat(201) }))).toBeNull();
    expect(visitorIds(new Headers())).toBeNull();
  });
});
