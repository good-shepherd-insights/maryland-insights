/**
 * Photo addresses for the drawn Google listing in the profile audit (GET /api/place-photos), from
 * Google's Place Photos (New) endpoint with skipHttpRedirect=true, so the API key stays on the server
 * and the browser gets only Google's short-lived image address (photoUri).
 *
 * Per business cache: the answer for a place id is kept in memory for PHOTO_CACHE_MS, so the same
 * business asked again (another phrase, other ZIP Codes, a reload) makes no new Google call, whatever
 * photo names the new scan carries. The route also sends CDN cache headers for the same time.
 * Google's terms limit caching Places content (place ids aside) and say a photo name may not be
 * cached; keep PHOTO_CACHE_MS short and see docs/LOOKUPS.md.
 */
import { upstreamJson } from "./http";

export const PHOTO_MEDIA = (name: string, width: number) => `https://places.googleapis.com/v1/${name}/media?maxWidthPx=${width}&skipHttpRedirect=true`;
/** Card tiles are about 110 px wide; twice that keeps them sharp on high-density screens. */
export const PHOTO_WIDTH = 240;
export const MAX_PHOTOS = 4;
export const PHOTO_CACHE_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 5000;
const PLACE_ID = /^[A-Za-z0-9_-]{10,90}$/;

export type PhotoQuery = { place: string; names: string[] };

/** The request a query string asks for, or null: a place id and 1 to MAX_PHOTOS of that place's photo names. */
export function parsePhotoQuery(params: URLSearchParams): PhotoQuery | null {
  const place = params.get("place") ?? "";
  if (!PLACE_ID.test(place)) return null;
  const names = params.getAll("n");
  const prefix = `places/${place}/photos/`;
  if (names.length === 0 || names.length > MAX_PHOTOS) return null;
  if (names.some((n) => !n.startsWith(prefix) || n.length > 600 || !/^[A-Za-z0-9_/-]+$/.test(n.slice(prefix.length)))) return null;
  return { place, names };
}

/** A googleusercontent image address from Google's answer, or null. */
export function photoUri(body: unknown): string | null {
  const uri = body && typeof body === "object" ? (body as { photoUri?: unknown }).photoUri : null;
  if (typeof uri !== "string") return null;
  try {
    const url = new URL(uri.startsWith("//") ? `https:${uri}` : uri);
    return url.protocol === "https:" && /(^|\.)googleusercontent\.com$/.test(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}

const cache = new Map<string, { at: number; uris: Array<string | null> }>();

/** Forget every cached answer (tests). */
export function clearPhotoCache(): void {
  cache.clear();
}

/**
 * The image addresses for a business's photos, in order (null where Google gave none). From the
 * cache when this place was asked within PHOTO_CACHE_MS; otherwise one Google call per photo.
 */
export async function photosFor(query: PhotoQuery, key: string, now: () => number = Date.now): Promise<{ uris: Array<string | null>; cached: boolean }> {
  const hit = cache.get(query.place);
  if (hit && now() - hit.at < PHOTO_CACHE_MS) return { uris: hit.uris, cached: true };
  const uris = await Promise.all(
    query.names.map(async (name) => {
      const r = await upstreamJson<unknown>("place-photos", PHOTO_MEDIA(name, PHOTO_WIDTH), { headers: { "X-Goog-Api-Key": key } }, TIMEOUT_MS);
      return r.ok ? photoUri(r.data) : null;
    }),
  );
  // Keep only answers with at least one photo, so a failed call is tried again next time.
  if (uris.some((u) => u !== null)) cache.set(query.place, { at: now(), uris });
  if (cache.size > 1000) cache.delete(cache.keys().next().value as string);
  return { uris, cached: false };
}
