/**
 * Photo addresses for the drawn Google listing in the profile audit (GET /api/place-photos), from
 * Google's Place Photos (New) endpoint with skipHttpRedirect=true, so the API key stays on the server
 * and the browser gets only Google's short-lived image address (photoUri).
 *
 * Nothing is cached: Google's Places API policies say not to cache or store Places API content
 * (place ids aside) and that a photo name may not be cached, so each request asks Google again and
 * the route answers with Cache-Control: no-store.
 */
import { upstreamJson } from "./http";

export const PHOTO_MEDIA = (name: string, width: number) => `https://places.googleapis.com/v1/${name}/media?maxWidthPx=${width}&skipHttpRedirect=true`;
/** Card tiles are about 110 px wide; twice that keeps them sharp on high-density screens. */
export const PHOTO_WIDTH = 240;
export const MAX_PHOTOS = 4;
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

/**
 * The image addresses for a business's photos, in order (null where Google gave none): one Google
 * call per photo, every time.
 */
export async function photosFor(query: PhotoQuery, key: string): Promise<Array<string | null>> {
  return Promise.all(
    query.names.map(async (name) => {
      const r = await upstreamJson<unknown>("place-photos", PHOTO_MEDIA(name, PHOTO_WIDTH), { headers: { "X-Goog-Api-Key": key } }, TIMEOUT_MS);
      return r.ok ? photoUri(r.data) : null;
    }),
  );
}
