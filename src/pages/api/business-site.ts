/**
 * POST /api/business-site { url }: the business details a site publishes about itself (name, address,
 * phone, website, type, description, a logo or photo address), read from the owner's own homepage for
 * the Local News Planner. Free: no paid service is called. Logic and SSRF guard:
 * src/lib/tools/local-pr-angles/site.ts. Errors are codes only; the tool's copy says what each means.
 */
import type { APIContext } from "astro";
import { clientIp, fail, json, limiter } from "@/lib/tools/http";
import { readSite, siteAddress } from "@/lib/tools/local-pr-angles/site";

export const prerender = false;

// Each request reads up to two pages from someone else's server.
const reads = limiter({ max: 10, windowMs: 10 * 60 * 1000 });

export async function POST(context: APIContext): Promise<Response> {
  if (!(context.request.headers.get("content-type") ?? "").includes("application/json")) return fail("bad-request");
  const text = await context.request.text().catch(() => "");
  if (!text || text.length > 2048) return fail("bad-request");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return fail("bad-request");
  }
  const url = siteAddress(body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>).url : null);
  if (!url) return json(400, { error: "bad-address" });
  if (!reads.take(clientIp(context))) return fail("rate-limited");
  const outcome = await readSite(url);
  if (!outcome.ok) return json(outcome.error === "blocked" ? 400 : 502, { error: outcome.error === "blocked" ? "bad-address" : "unreadable" });
  return json(200, outcome.details);
}
