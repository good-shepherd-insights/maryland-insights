import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { APIContext } from "astro";
import { POST } from "../src/pages/api/business-lookup";

const SESSION = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
let calls: { url: string; body: Record<string, unknown> | null }[] = [];
let ip = 0;

const call = (body: Record<string, unknown>) =>
  POST({
    request: new Request("https://site.test/api/business-lookup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    clientAddress: `10.0.0.${++ip}`,
  } as APIContext);

beforeEach(() => {
  calls = [];
  vi.stubEnv("GOOGLE_PLACES_API_KEY", "test-key");
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify(url.includes("autocomplete") ? { suggestions: [] } : { types: ["establishment"] }), { status: 200 });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("business lookup billing sessions", () => {
  it("sends the search's session token with every autocomplete call", async () => {
    expect((await call({ mode: "autocomplete", query: "Ames HVAC", session: SESSION })).status).toBe(200);
    expect(calls[0].body?.sessionToken).toBe(SESSION);
  });
  it("ends the session with the details call", async () => {
    expect((await call({ mode: "details", placeId: "ChIJifIePKtZwokRVZ", session: SESSION })).status).toBe(200);
    expect(new URL(calls[0].url).searchParams.get("sessionToken")).toBe(SESSION);
  });
  it("works as before without a session", async () => {
    await call({ mode: "autocomplete", query: "Ames HVAC" });
    await call({ mode: "details", placeId: "ChIJifIePKtZwokRVZ" });
    expect(calls[0].body).not.toHaveProperty("sessionToken");
    expect(new URL(calls[1].url).search).toBe("");
  });
  it("refuses a malformed session token without calling Google", async () => {
    expect((await call({ mode: "autocomplete", query: "Ames HVAC", session: "bad token!" })).status).toBe(400);
    expect((await call({ mode: "details", placeId: "ChIJifIePKtZwokRVZ", session: 42 })).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
});
