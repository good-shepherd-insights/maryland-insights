/**
 * GET /api/tool-scan: one listing scan (audit, review link and rank by ZIP) for the free tools.
 * Shared infrastructure: the logic and the answer's shape are in src/lib/tools/scan.ts and
 * src/lib/tools/scan-query.ts. Answers are Google Places content, which Google's Places API policies
 * say not to cache or store, so every answer is sent with Cache-Control: no-store and every scan asks
 * Google again.
 */
import type { APIContext } from "astro";
import { clientIp, fail, json, limiter } from "@/lib/tools/http";
import { resolveQuery, runScan } from "@/lib/tools/scan";

export const prerender = false;

// One scan makes one Place Details call, up to a county's worth of free IDs Only searches and one
const scans = limiter({ max: 6, windowMs: 10 * 60 * 1000 });

export async function GET(context: APIContext): Promise<Response> {
  const query = resolveQuery(new URL(context.request.url).searchParams);
  if (!query) return fail("bad-request");

  const key = import.meta.env.GOOGLE_PLACES_API_KEY;
  if (typeof key !== "string" || key === "") return fail("not-configured");

  if (!scans.take(clientIp(context))) return fail("rate-limited");

  const outcome = await runScan(query, key);
  if (!outcome.ok) return fail(outcome.error);
  return json(200, outcome.result);
}
