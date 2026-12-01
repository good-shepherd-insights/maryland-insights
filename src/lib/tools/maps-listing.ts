/**
 * Posts and replies to reviews on a Google Maps listing, for the profile audit. Google's Places API
 * leaves both out, but they are public on the listing; Olostep's Google Maps reader returns them
 * (docs.olostep.com/examples/google-maps.md: `ownerUpdates`, and `reviews[].responseFromOwnerText`).
 *
 * Server only (it reads OLOSTEP_API_KEY). The parsing is pure and exported for tests. When the read
 * fails, has no key, or comes back without the listing's reviews (the reader sometimes returns the
 * listing before its review panel has loaded), the answer is null and the scan leaves the two checks
 * out: a half-read page must not pass or fail anyone.
 *
 * Cost: one Olostep scrape (2 credits with the Google Maps parser) per listing, kept in memory for
 * CACHE_MS so repeat scans of one listing (other phrases, other ZIP Codes) do not read it again.
 */
import { upstreamJson } from "./http";
import { POST_RECENT_DAYS, type Check } from "./scan-query";

export const OLOSTEP_URL = "https://api.olostep.com/v1/scrapes";
/** The reader takes 10 to 30 seconds; the scan runs it beside the rank searches. */
export const LISTING_TIMEOUT_MS = 19000;
const CACHE_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ListingRead = {
  /** Posts on the listing and the newest one's date (ISO), when it gives one. */
  posts: { count: number; latest: string | null };
  /** Of the reviews the reader returned, how many have a reply from the owner. */
  replies: { replied: number; read: number };
};

/** The listing page the reader opens for a place id. */
export const listingUrl = (placeId: string) => `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}&hl=en`;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** An ISO date from the first date-like field of a post, or null. */
function postDate(post: Record<string, unknown>): string | null {
  for (const k of ["publishedAtDate", "postedAtDate", "date", "postDate", "publishedAt", "postedAt", "createdAt"]) {
    const v = post[k];
    if (typeof v !== "string" || !v.trim()) continue;
    const t = Date.parse(v);
    if (Number.isFinite(t)) return new Date(t).toISOString();
  }
  return null;
}

/**
 * The parts of a reader answer the audit uses, or null when the answer cannot be trusted: not the
 * expected shape, or no reviews read although the listing has some.
 */
export function parseListing(body: unknown): ListingRead | null {
  if (!isObj(body) || !isObj(body.result)) return null;
  const raw = body.result.json_content;
  let page: unknown;
  try {
    page = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
  if (Array.isArray(page)) page = page[0];
  if (!isObj(page)) return null;
  const reviews = Array.isArray(page.reviews) ? page.reviews.filter(isObj) : [];
  const total = typeof page.reviewsCount === "number" ? page.reviewsCount : 0;
  // The review panel did not load: the posts list from the same read is not trustworthy either.
  if (total > 0 && reviews.length === 0) return null;
  if (!Array.isArray(page.ownerUpdates)) return null;
  const posts = page.ownerUpdates.filter(isObj);
  const dates = posts.map(postDate).filter((d): d is string => d !== null).sort();
  const replied = reviews.filter((r) => typeof r.responseFromOwnerText === "string" && r.responseFromOwnerText.trim() !== "").length;
  return { posts: { count: posts.length, latest: dates.at(-1) ?? null }, replies: { replied, read: reviews.length } };
}

/** The two checks from a read. Replies pass when the owner answered every review read. */
export function listingChecks(read: ListingRead | null, now: number = Date.now()): Check[] {
  if (!read) return [];
  const { posts, replies } = read;
  const recent = posts.latest !== null && now - Date.parse(posts.latest) <= POST_RECENT_DAYS * DAY_MS;
  const out: Check[] = [{ id: "posts", state: recent ? "pass" : "fail", latest: posts.latest, count: posts.count }];
  // No reviews means nothing to reply to: the reviews check already says so, so no replies row.
  if (replies.read > 0) out.push({ id: "replies", state: replies.replied === replies.read ? "pass" : "fail", replied: replies.replied, read: replies.read });
  return out;
}

const cache = new Map<string, { at: number; read: ListingRead | null }>();

/** Read a listing through Olostep, or null (no key, failure, untrustworthy answer). */
export async function readListing(placeId: string, key: string | undefined, now: () => number = Date.now): Promise<ListingRead | null> {
  if (!key) return null;
  const hit = cache.get(placeId);
  if (hit && now() - hit.at < CACHE_MS) return hit.read;
  const answer = await upstreamJson<unknown>(
    "tool-scan listing",
    OLOSTEP_URL,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ url_to_scrape: listingUrl(placeId), formats: ["json"], parser: { id: "@olostep/google-maps" }, remove_css_selectors: "none", wait_before_scraping: 6000 }),
    },
    LISTING_TIMEOUT_MS,
  );
  const read = answer.ok ? parseListing(answer.data) : null;
  // Failures are not kept, so the next scan tries again; answers (even untrusted ones) are.
  if (answer.ok) cache.set(placeId, { at: now(), read });
  if (cache.size > 500) cache.delete(cache.keys().next().value as string);
  return read;
}
