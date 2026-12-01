/**
 * One listing scan, server side: a Place Details call for the audit and the review link, then a
 * rank check with Places Text Search from the middle of each ZIP area. Shared infrastructure for
 * any tool (served at /api/tool-scan); tools read its answer, never call Google themselves.
 *
 * Billing: the rank check asks Text Search for `places.id` only, which Google bills as
 * "Text Search Essentials (IDs Only)", listed with an unlimited free cap. The details call asks
 * only for the fields the audit uses; opening hours, rating and website already make it a Place
 * Details Enterprise call, so `location` (Essentials), `pureServiceAreaBusiness` and
 * `photos.authorAttributions` (Pro, the same photos field) cost nothing more.
 * Posts and replies to reviews come from the Maps listing itself (./maps-listing.ts), read beside the
 * rank searches.
 */
import { counties, countyByFips, zipByCode, zipsInCounty, type Zip } from "./data";
import { cleanText, upstreamJson } from "./http";
import { SCAN_LIMITS, parseScanQuery, type Check, type RankPoint, type ScanError, type ScanQuery, type ScanResult, type StatusDetail } from "./scan-query";

export const DETAILS_URL = "https://places.googleapis.com/v1/places/";
export const TEXT_SEARCH_URL = "https://places.googleapis.com/v1/places:searchText";

/** Only what the audit, the review link and the county lookup read. */
export const DETAILS_FIELD_MASK = [
  "id",
  "displayName.text",
  "formattedAddress",
  "addressComponents.shortText",
  "addressComponents.longText",
  "addressComponents.types",
  "businessStatus",
  "primaryType",
  "primaryTypeDisplayName.text",
  "googleMapsTypeLabel.text",
  "regularOpeningHours.periods",
  "regularOpeningHours.weekdayDescriptions",
  "rating",
  "userRatingCount",
  "websiteUri",
  "photos.name",
  "photos.authorAttributions",
  "googleMapsUri",
  "googleMapsLinks.placeUri",
  "googleMapsLinks.writeAReviewUri",
  "location",
  "pureServiceAreaBusiness",
].join(",");

/** The only field the rank check reads: keeps each call on the free IDs Only SKU. */
export const RANK_FIELD_MASK = "places.id";

const DETAILS_TIMEOUT_MS = 6000;
/** Place Details returns at most this many photos, so a full list means "this many or more". */
export const PHOTO_CAP = 10;
const SEARCH_TIMEOUT_MS = 6000;

type Place = {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  addressComponents?: Array<{ shortText?: string; longText?: string; types?: string[] }>;
  businessStatus?: string;
  primaryType?: string;
  primaryTypeDisplayName?: { text?: string };
  googleMapsTypeLabel?: { text?: string };
  regularOpeningHours?: { periods?: unknown[]; weekdayDescriptions?: unknown[] };
  rating?: number;
  userRatingCount?: number;
  websiteUri?: string;
  photos?: Array<{ name?: unknown; authorAttributions?: Array<{ displayName?: unknown; uri?: unknown }> }>;
  googleMapsUri?: string;
  googleMapsLinks?: { placeUri?: string; writeAReviewUri?: string };
  location?: { latitude?: number; longitude?: number };
  pureServiceAreaBusiness?: boolean;
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** An https link on a Google host, or null: links from Google are shown and encoded as a QR code. */
export function googleLink(value: unknown): string | null {
  const text = cleanText(value, 500);
  if (!text) return null;
  try {
    const url = new URL(text);
    const host = url.hostname.toLowerCase();
    const google = host === "google.com" || host.endsWith(".google.com") || host === "goo.gl" || host === "g.page" || host === "maps.app.goo.gl";
    return url.protocol === "https:" && google ? url.href : null;
  } catch {
    return null;
  }
}

/** The host of a listing's website, for display; null when it is missing or not a web address. */
export function websiteHost(value: unknown): string | null {
  const text = cleanText(value, 300);
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

const STATUS: Record<string, StatusDetail> = { CLOSED_TEMPORARILY: "temporary", CLOSED_PERMANENTLY: "permanent", FUTURE_OPENING: "future" };

/** The listing's opening hours as Google words them ("Monday: 7:00 AM – 5:00 PM"), at most seven lines. */
export function hoursDays(place: Place): string[] {
  const days = place.regularOpeningHours?.weekdayDescriptions;
  return Array.isArray(days) ? days.map((d) => cleanText(d, 80)).filter((d): d is string => d !== null).slice(0, 7) : [];
}

/**
 * The audit: what the public listing shows, all from Google's Places API.
 */
export function auditOf(place: Place): Check[] {
  const status = cleanText(place.businessStatus, 40);
  const photos = Array.isArray(place.photos) ? Math.min(place.photos.length, PHOTO_CAP) : 0;
  const reviews = num(place.userRatingCount) ?? 0;
  const hours = place.regularOpeningHours;
  const hasHours = (Array.isArray(hours?.periods) && hours.periods.length > 0) || (Array.isArray(hours?.weekdayDescriptions) && hours.weekdayDescriptions.length > 0);
  const host = websiteHost(place.websiteUri);
  // Google gives primaryType only for its own list of types; a listing in another category (a
  // "Lighting Contractor") has just the label Maps shows, which is a category all the same.
  const label = cleanText(place.googleMapsTypeLabel?.text, 80) ?? cleanText(place.primaryTypeDisplayName?.text, 80);
  const type = cleanText(place.primaryType, 80) ?? label;
  return [
    status === "OPERATIONAL" ? { id: "status", state: "pass", detail: null } : { id: "status", state: "fail", detail: (status && STATUS[status]) || "unknown" },
    { id: "category", state: type ? "pass" : "fail", label: type ? (label ?? null) : null },
    { id: "hours", state: hasHours ? "pass" : "fail", days: hoursDays(place) },
    { id: "photos", state: photos > 0 ? "pass" : "fail", count: photos, capped: photos >= PHOTO_CAP },
    { id: "website", state: host ? "pass" : "fail", host },
    { id: "reviews", state: reviews > 0 ? "pass" : "fail", count: reviews, rating: reviews > 0 ? num(place.rating) : null },
    { id: "reviewLink", state: googleLink(place.googleMapsLinks?.writeAReviewUri) ? "pass" : "fail" },
    // Google sets pureServiceAreaBusiness only for a listing with no storefront: its address is hidden
    // and it shows the areas it serves. Either set-up is allowed; the check says which one customers see.
    { id: "serviceArea", state: "pass", kind: place.pureServiceAreaBusiness === true ? "service-area" : "storefront" },
  ];
}

/** Photos shown on the drawn listing, at most this many. */
export const CARD_PHOTOS = 4;

/** An attribution link Google gives ("//maps.google.com/maps/contrib/…"), made https, or null. */
function attributionUri(value: unknown): string | null {
  const text = cleanText(value, 300);
  if (!text) return null;
  return googleLink(text.startsWith("//") ? `https:${text}` : text);
}

/**
 * The first CARD_PHOTOS photos: Google's photo resource name (fetched later through /api/place-photos,
 * never cached: Google says a photo name may not be cached and can expire) and each photo's required
 * author attributions.
 */
export function cardPhotos(place: Place, placeId: string): ScanResult["place"]["photos"] {
  const prefix = `places/${placeId}/photos/`;
  return (Array.isArray(place.photos) ? place.photos : [])
    .map((p) => ({ name: cleanText(p?.name, 600), by: Array.isArray(p?.authorAttributions) ? p.authorAttributions : [] }))
    .filter((p): p is { name: string; by: NonNullable<typeof p.by> } => !!p.name && p.name.startsWith(prefix) && /^[A-Za-z0-9_/-]+$/.test(p.name))
    .slice(0, CARD_PHOTOS)
    .map((p) => ({
      name: p.name,
      attributions: p.by.map((a) => ({ name: cleanText(a?.displayName, 120), uri: attributionUri(a?.uri) })).filter((a): a is { name: string; uri: string | null } => !!a.name),
    }));
}

/** Where Google puts the listing, or null. */
export function placeLocation(place: Place): { lat: number; lng: number } | null {
  const lat = num(place.location?.latitude);
  const lng = num(place.location?.longitude);
  return lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

const component = (place: Place, type: string) => place.addressComponents?.find((c) => Array.isArray(c.types) && c.types.includes(type));

/**
 * The listing's Maryland ZIP and county, from its address; nulls when it has none or is elsewhere.
 * The county is the one Google's address names (administrative_area_level_2) when it is a Maryland
 * county, so a listing in the Carroll part of a ZIP shared with Frederick is placed in Carroll. Only
 * when the address names no known county does the ZIP's majority county stand in.
 */
export function placeArea(place: Place): { zip: string | null; county: string | null } {
  const state = cleanText(component(place, "administrative_area_level_1")?.shortText, 10);
  if (state && state !== "MD") return { zip: null, county: null };
  const code = cleanText(component(place, "postal_code")?.shortText ?? component(place, "postal_code")?.longText, 10);
  const zip = code && /^\d{5}$/.test(code) ? zipByCode(code) : undefined;
  const level2 = component(place, "administrative_area_level_2");
  const named = countyNamed(cleanText(level2?.longText, 80)) ?? countyNamed(cleanText(level2?.shortText, 80));
  return { zip: zip?.zip ?? null, county: named ?? zip?.county ?? null };
}

/** A county FIPS from Google's county name ("Howard County", "Baltimore City", "St. Mary's County"), or null. */
export function countyNamed(name: string | null | undefined): string | null {
  if (!name) return null;
  const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/\bsaint\b/g, "st.").replace(/\s+/g, " ").trim();
  const want = norm(name);
  return counties.find((c) => norm(c.name) === want || norm(c.name) === `${want} county`)?.fips ?? null;
}

/**
 * What a failed Place Details call means. Google answers 404 for an unknown or expired place id,
 * and 400 INVALID_ARGUMENT both for a malformed place id and for a bad key or field mask; only a
 * 400 that names the place id means the listing was not found. Everything else is Google failing.
 */
export function detailsError(status: number, body = ""): ScanError {
  if (status === 404) return "not-found";
  // Google's message for a bad id reads like "Not a valid Place ID: ..." or "The provided Place ID is no longer valid."
  if (status === 400 && /place[ _-]?id/i.test(body) && !/field ?mask|api[ _-]?key/i.test(body)) return "not-found";
  return "upstream-failed";
}

/** ZIPs a query asks for that the data knows and can place on a map, or null when any is unknown. */
export function knownZips(codes: readonly string[]): Zip[] | null {
  const out: Zip[] = [];
  for (const code of codes) {
    const z = zipByCode(code);
    if (!z?.center || z.center.length !== 2) return null;
    out.push(z);
  }
  return out;
}

/** The ZIP areas to search from, mostly in a county and with a center, sorted by ZIP. */
export function countyPoints(fips: string): Zip[] {
  return zipsInCounty(fips)
    .filter((z) => z.center?.length === 2)
    .sort((a, b) => a.zip.localeCompare(b.zip))
    .slice(0, SCAN_LIMITS.maxCountyPoints);
}

/**
 * Run `work` over `items` with at most `limit` in flight, keeping order. With `deadline` (a
 * Date.now() time), items not started by then are not run: `skip(item)` gives their result, so a big
 * county's scan answers in time with the rest marked as not checked.
 */
export async function pool<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>,
  { deadline, skip, now = Date.now }: { deadline?: number; skip?: (item: T) => R; now?: () => number } = {},
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = deadline !== undefined && skip && now() >= deadline ? skip(items[i]) : await work(items[i]);
    }
  });
  await Promise.all(lanes);
  return out;
}

/** 1-based position of any of `ids` in a Text Search answer, or null when none is there. */
export function rankIn(answer: { places?: Array<{ id?: unknown }> } | null | undefined, ids: ReadonlySet<string>): number | null {
  const places = Array.isArray(answer?.places) ? answer.places : [];
  const at = places.slice(0, SCAN_LIMITS.depth).findIndex((p) => typeof p?.id === "string" && ids.has(p.id));
  return at < 0 ? null : at + 1;
}

/** One rank point: the phrase searched with Google biased to a circle around the ZIP's center. */
async function rankFrom(zip: Zip, phrase: string, ids: ReadonlySet<string>, key: string): Promise<RankPoint> {
  const [latitude, longitude] = zip.center as number[];
  const answer = await upstreamJson<{ places?: Array<{ id?: unknown }> }>(
    "tool-scan rank",
    TEXT_SEARCH_URL,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": RANK_FIELD_MASK },
      body: JSON.stringify({
        textQuery: phrase,
        pageSize: SCAN_LIMITS.depth,
        regionCode: "US",
        includePureServiceAreaBusinesses: true,
        locationBias: { circle: { center: { latitude, longitude }, radius: SCAN_LIMITS.radiusM } },
      }),
    },
    SEARCH_TIMEOUT_MS,
  );
  return { ...pointOf(zip), rank: answer.ok ? rankIn(answer.data, ids) : null, ok: answer.ok };
}

/** A rank point's place fields, with no answer yet (ok false): also the point for a ZIP the time budget skipped. */
export function pointOf(zip: Zip): RankPoint {
  const county = countyByFips(zip.county);
  return { zip: zip.zip, county: zip.county, countyName: county?.name ?? zip.county, households: zip.homes?.households ?? null, rank: null, ok: false };
}

export type ScanOutcome = { ok: true; result: ScanResult; complete: boolean } | { ok: false; error: ScanError };

/**
 * Check a parsed query against the data: every listed ZIP must be a Maryland ZIP area with a
 * center, and a county must exist. Null when it does not.
 */
export function resolveQuery(params: URLSearchParams): ScanQuery | null {
  const query = parseScanQuery(params);
  if (!query) return null;
  if (query.zips && !knownZips(query.zips)) return null;
  if (query.county && !countyByFips(query.county)) return null;
  return query;
}

/**
 * Run one scan. `key` is the Google Places API key.
 */
export async function runScan(query: ScanQuery, key: string, now: () => number = Date.now): Promise<ScanOutcome> {
  const started = now();
  const details = await upstreamJson<Place>(
    "tool-scan details",
    `${DETAILS_URL}${encodeURIComponent(query.place)}`,
    { headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": DETAILS_FIELD_MASK } },
    DETAILS_TIMEOUT_MS,
  );
  if (!details.ok) return { ok: false, error: detailsError(details.status, details.body) };
  const place = details.data ?? {};
  const placeId = cleanText(place.id, 90) ?? query.place;
  const home = placeArea(place);

  let area: ScanResult["rank"]["area"] = null;
  let county: string | null = null;
  let zips: Zip[] = [];
  if (query.zips) {
    area = "zips";
    zips = knownZips(query.zips) ?? [];
  } else if (query.county || home.county) {
    area = query.county ? "county" : "listing";
    county = query.county ?? home.county;
    zips = county ? countyPoints(county) : [];
  }

  const ids = new Set([query.place, placeId]);
  // A total time budget: searches not started in time are reported as not checked, so a county with
  // dozens of ZIP areas answers well inside the function's time limit instead of timing out.
  const deadline = started + SCAN_LIMITS.budgetMs - SEARCH_TIMEOUT_MS;
  const points = await pool(zips, SCAN_LIMITS.concurrency, (z) => rankFrom(z, query.phrase, ids, key), { deadline, skip: pointOf, now });
  if (points.length > 0 && points.every((p) => !p.ok)) return { ok: false, error: "upstream-failed" };

  const result: ScanResult = {
    place: {
      id: placeId,
      name: cleanText(place.displayName?.text, 120),
      address: cleanText(place.formattedAddress, 200),
      zip: home.zip,
      county: home.county,
      mapsUri: googleLink(place.googleMapsLinks?.placeUri) ?? googleLink(place.googleMapsUri),
      website: websiteHost(place.websiteUri) ? cleanText(place.websiteUri, 300) : null,
      location: placeLocation(place),
      photos: cardPhotos(place, placeId),
    },
    checks: auditOf(place),
    reviewUri: googleLink(place.googleMapsLinks?.writeAReviewUri),
    rank: {
      phrase: query.phrase,
      area,
      county,
      countyName: county ? (countyByFips(county)?.name ?? null) : null,
      radiusM: SCAN_LIMITS.radiusM,
      depth: SCAN_LIMITS.depth,
      points,
    },
  };
  return { ok: true, result, complete: points.every((p) => p.ok) };
}
