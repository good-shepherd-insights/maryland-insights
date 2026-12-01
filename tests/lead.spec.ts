import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUDIT_SERVICES, auditServiceFromSlug } from "../src/lib/crm/auditService";
import { POST } from "../src/pages/api/lead";

const request = (body: unknown) =>
  new Request("https://marylandinsights.com/api/lead", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

describe("lead API", () => {
  beforeEach(() => {
    vi.stubEnv("TWENTY_API_KEY", "test-key");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("rejects a JSON null body without calling the CRM", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    expect((await POST({ request: request(null) })).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a missing or unknown service without calling the CRM", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    expect((await POST({ request: request({ email: "owner@example.com" }) })).status).toBe(400);
    expect((await POST({ request: request({ email: "owner@example.com", service: "constructor" }) })).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not require a business name", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    expect((await POST({ request: request({ email: "owner@example.com", service: "local-seo" }) })).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("posts only the email and the readable service name to the audits endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST({
      request: request({
        email: " Owner@Example.com ",
        service: "local-seo",
        business: " Tehrani Law, LLC ",
        googlePlaceId: "ChIJ1234567890",
      }),
    });

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://crm.marylandinsights.com/rest/audits");
    expect(options.method).toBe("POST");
    expect((options.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    expect(JSON.parse(options.body as string)).toEqual({ email: ["owner@example.com"], service: "Local SEO" });
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it.each(Object.entries(AUDIT_SERVICES))("sends %s as the service %s", async (id, name) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    expect((await POST({ request: request({ email: "owner@example.com", service: id }) })).status).toBe(200);
    expect(JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string)).toEqual({ email: ["owner@example.com"], service: name });
  });

  it("names every service page and every free tool", () => {
    expect(AUDIT_SERVICES).toEqual({
      "local-seo": "Local SEO",
      "aeo-optimization": "AEO Optimization",
      "marketing-automation": "Marketing Automation",
      "geo-optimization": "GEO Optimization",
      "website-hosting": "Website Hosting",
      "analytics-reporting": "Analytics and Reporting",
      "ai-powered-content": "AI-Powered Content",
      "google-profile-audit": "Google Profile Audit",
      "local-seo-audit": "Local SEO Audit",
      "local-news-planner": "Local News Planner",
      "google-post-generator": "Google Post Generator",
      "service-area-page-planner": "Service Area Page Planner",
      "zip-code-housing-data": "ZIP Code Housing Data",
      "beps-covered-buildings": "BEPS Covered Building Check",
      "mbe-goal-calculator": "MBE Goal Calculator",
      "annual-report-deadlines": "Annual Report Deadlines",
    });
    expect(auditServiceFromSlug("toString")).toBeUndefined();
  });

  it("accepts a honeypot submission without calling the CRM", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    expect((await POST({ request: request({ email: "owner@example.com", service: "local-seo", website: "spam.example" }) })).status).toBe(204);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a bad email without calling the CRM", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    expect((await POST({ request: request({ email: "not-an-email", service: "local-seo" }) })).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 502 when the CRM rejects or cannot complete the request", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 })).mockRejectedValueOnce(new Error("offline"));
    vi.stubGlobal("fetch", fetchMock);
    const lead = { email: "owner@example.com", service: "local-seo" };

    expect((await POST({ request: request(lead) })).status).toBe(502);
    expect((await POST({ request: request(lead) })).status).toBe(502);
  });
});
