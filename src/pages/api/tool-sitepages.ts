/**
 * GET /api/tool-sitepages: which of the ZIPs (and their counties' towns) a business serves have a
 * page on its website, read from the site's own robots.txt and sitemaps. Shared by any tool; the
 * logic and the answer's shape are in src/lib/tools/sitepages.ts and sitepages-read.ts. Build the
 * address with sitePagesPath() so equal requests share one CDN cache entry.
 */
import type { APIContext } from "astro";
import { clientIp, fail, json, limiter } from "@/lib/tools/http";
import { resolveSitePagesQuery, runSitePages } from "@/lib/tools/sitepages-read";

export const prerender = false;

const CACHE_SECONDS = 6 * 60 * 60;
/** An answer that may be missing pages (a sitemap failed or a cap was hit) is cached only briefly. */
const RETRY_SOON = 5 * 60;
// One request reads robots.txt and up to a dozen sitemap files from someone else's server.
const reads = limiter({ max: 10, windowMs: 10 * 60 * 1000 });

export async function GET(context: APIContext): Promise<Response> {
  const resolved = resolveSitePagesQuery(new URL(context.request.url).searchParams);
  if (!resolved) return fail("bad-request");
  if (!reads.take(clientIp(context))) return fail("rate-limited");

  const outcome = await runSitePages(resolved.query, resolved.zips);
  if (!outcome.ok) return fail(outcome.error);
  return json(200, outcome.result, { cache: outcome.complete ? CACHE_SECONDS : RETRY_SOON });
}

