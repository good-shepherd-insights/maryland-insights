/**
 * GET /api/beps-search?q=<address>: buildings on MDE's estimated BEPS covered-buildings list whose
 * address matches, best first (at most 8). The list (src/data/tools/beps-sites.json, about 16,000 rows)
 * stays on the server; the matching is src/lib/tools/beps-buildings/help.ts searchSites. Public State
 * data, so answers are CDN-cached.
 */
import type { APIContext } from "astro";
import sitesFile from "@/data/tools/beps-sites.json";
import { searchSites, type SiteRow } from "@/lib/tools/beps-buildings/help";
import { clientIp, fail, json, limiter } from "@/lib/tools/http";

export const prerender = false;

const rows = sitesFile.data.rows as unknown as SiteRow[];
const searches = limiter({ max: 120, windowMs: 10 * 60 * 1000 });
const MAX_QUERY = 120;

export async function GET(context: APIContext): Promise<Response> {
  const q = new URL(context.request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 3 || q.length > MAX_QUERY) return fail("bad-request");
  if (!searches.take(clientIp(context))) return fail("rate-limited");
  return json(200, { updated: sitesFile.data.updated, matches: searchSites(rows, q) }, { cache: 24 * 60 * 60 });
}
