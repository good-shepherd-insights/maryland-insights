/**
 * GET /api/place-photos?place=<place id>&n=<photo name>[&n=…]: up to four image addresses for a
 * business's Google photos, for the drawn listing in the profile audit. The Google key never reaches
 * the browser. Logic and the per-business cache: src/lib/tools/place-photos.ts.
 */
import type { APIContext } from "astro";
import { clientIp, fail, json, limiter } from "@/lib/tools/http";
import { PHOTO_CACHE_MS, parsePhotoQuery, photosFor } from "@/lib/tools/place-photos";

export const prerender = false;

// One audit asks once; the limit only stops a script from spending photo calls.
const asks = limiter({ max: 20, windowMs: 10 * 60 * 1000 });

export async function GET(context: APIContext): Promise<Response> {
  const query = parsePhotoQuery(new URL(context.request.url).searchParams);
  if (!query) return fail("bad-request");
  const key = import.meta.env.GOOGLE_PLACES_API_KEY;
  if (typeof key !== "string" || key === "") return fail("not-configured");
  if (!asks.take(clientIp(context))) return fail("rate-limited");
  const { uris } = await photosFor(query, key);
  if (uris.every((u) => u === null)) return fail("upstream-failed");
  return json(200, { uris }, { cache: PHOTO_CACHE_MS / 1000 });
}
