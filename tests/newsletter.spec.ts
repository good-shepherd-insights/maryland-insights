import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "../src/pages/api/newsletter";

const json = (body: unknown) =>
  new Request("https://marylandinsights.com/api/newsletter", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.set(k, v);
  return new Request("https://marylandinsights.com/api/newsletter", { method: "POST", body: data });
};

describe("newsletter API: consent is required", () => {
  beforeEach(() => vi.stubEnv("TWENTY_API_KEY", "test-key"));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("refuses a signup without consent and never calls the CRM", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect((await POST({ request: json({ email: "owner@example.com" }) })).status).toBe(400);
    expect((await POST({ request: json({ email: "owner@example.com", consent: false }) })).status).toBe(400);
    expect((await POST({ request: form({ email: "owner@example.com" }) })).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepts a signup with consent (JSON from the form script, or the ticked box on a plain form post)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await POST({ request: json({ email: "owner@example.com", consent: true }) })).status).toBe(200);
    expect((await POST({ request: form({ email: "owner@example.com", checkbox: "on" }) })).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("still refuses a bad email even with consent", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect((await POST({ request: json({ email: "nope", consent: true }) })).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("newsletter form: the button is off until the box is ticked", () => {
  const script = readFileSync("src/layouts/components/NewsletterScript.astro", "utf8");
  const footer = readFileSync("src/layouts/partials/Footer.astro", "utf8");

  it("renders the footer button disabled", () => {
    expect(footer).toMatch(/<button type="submit"[^>]*\bdisabled\b[^>]*aria-disabled="true"/);
  });

  it("enables and disables the button from the checkbox, and sends consent", () => {
    expect(script).toMatch(/submit\.disabled = !enabled/);
    expect(script).toMatch(/aria-disabled/);
    expect(script).toMatch(/consent\?\.addEventListener\("change", updateNewsletterState\)/);
    expect(script).toMatch(/consent: consent \? consent\.checked : false/);
  });
});

describe("footer", () => {
  const footer = readFileSync("src/layouts/partials/Footer.astro", "utf8");
  const css = readFileSync("src/styles/footer.css", "utf8");

  it("has no Tools column and no per-tool links; one Tools link joins the Company column", () => {
    expect(footer).not.toMatch(/All tools/);
    expect(footer).not.toMatch(/\["Tools", tools\]/);
    expect(footer).toMatch(/href === "\/tools"/);
  });

  it("uses the footer logo with no white box behind it", () => {
    expect(footer).toMatch(/logo-footer\.svg/);
    expect(css).not.toMatch(/\.hp-footer-logo > a \{[^}]*background:#fff/);
    const svg = readFileSync("public/images/logo-footer.svg", "utf8");
    expect(svg).not.toMatch(/#FFC20E/i);
  });
});
