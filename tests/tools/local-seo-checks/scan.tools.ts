import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { APIContext } from "astro";
import { GET } from "../../../src/pages/api/tool-scan";
import { zipByCode } from "../../../src/lib/tools/data";
import { DETAILS_FIELD_MASK, RANK_FIELD_MASK, auditOf, countyNamed, countyPoints, detailsError, googleLink, placeArea, pool, rankIn, runScan } from "../../../src/lib/tools/scan";
import { RANK_TOP, SCAN_LIMITS, parseScanQuery, parseZipList, rankBand, rankSummary, scanPath, type ScanResult } from "../../../src/lib/tools/scan-query";

const PLACE = "ChIJ_test_place_0001";
const OTHER = (n: number) => `ChIJ_other_place_${String(n).padStart(4, "0")}`;
const REVIEW = "https://search.google.com/local/writereview?placeid=ChIJ_test_place_0001";

type Call = { url: string; headers: Record<string, string>; body: any };
let calls: Call[] = [];
let ip = 0;
/** Position of PLACE in each Text Search answer by ZIP center latitude; missing = not in the results. */
let rankAt: (lat: number) => number | null = () => 3;
let details: { status: number; body: unknown } = { status: 200, body: {} };
let searchStatus: (lat: number) => number = () => 200;

const howardPlace = {
  id: PLACE,
  displayName: { text: "Ames Heating & Cooling" },
  formattedAddress: "10 Main St, Columbia, MD 21044, USA",
  addressComponents: [
    { shortText: "21044", longText: "21044", types: ["postal_code"] },
    { shortText: "Howard County", longText: "Howard County", types: ["administrative_area_level_2", "political"] },
    { shortText: "MD", longText: "Maryland", types: ["administrative_area_level_1", "political"] },
  ],
  businessStatus: "OPERATIONAL",
  primaryType: "hvac_contractor",
  primaryTypeDisplayName: { text: "HVAC contractor" },
  regularOpeningHours: { periods: [{ open: { day: 1, hour: 8 } }], weekdayDescriptions: ["Monday: 8 AM – 5 PM"] },
  rating: 4.7,
  userRatingCount: 58,
  websiteUri: "https://www.ames-hvac.example/",
  photos: Array.from({ length: 10 }, (_, i) => ({ name: `places/x/photos/${i}` })),
  googleMapsUri: "https://maps.google.com/?cid=1",
  googleMapsLinks: { placeUri: "https://maps.google.com/?cid=1", writeAReviewUri: REVIEW },
};

const get = (query: string, from?: string) =>
  GET({ request: new Request(`https://site.test/api/tool-scan?${query}`), clientAddress: from ?? `10.1.0.${++ip}` } as unknown as APIContext);
const q = (params: Record<string, string>) => new URLSearchParams(params).toString();
const base = { place: PLACE, q: "hvac repair" };
const bodyOf = async (res: Response) => (await res.json()) as any;
const searches = () => calls.filter((c) => c.url.includes("searchText"));
const detailCalls = () => calls.filter((c) => c.url.includes("/v1/places/"));

beforeEach(() => {
  calls = [];
  rankAt = () => 3;
  searchStatus = () => 200;
  details = { status: 200, body: howardPlace };
  vi.stubEnv("GOOGLE_PLACES_API_KEY", "test-key");
  // No Olostep read in these tests (the real .env may hold a key): posts and replies are left out.
  vi.stubEnv("OLOSTEP_API_KEY", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>));
    const body = init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, headers, body });
    if (url.includes("searchText")) {
      const lat = body.locationBias.circle.center.latitude as number;
      const status = searchStatus(lat);
      if (status !== 200) return new Response("{}", { status });
      const at = rankAt(lat);
      const ids = Array.from({ length: SCAN_LIMITS.depth }, (_, i) => OTHER(i));
      if (at !== null) ids[at - 1] = PLACE;
      return new Response(JSON.stringify({ places: ids.map((id) => ({ id })) }), { status: 200 });
    }
    return new Response(JSON.stringify(details.body), { status: details.status });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GET /api/tool-scan: requests to Google", () => {
  it("asks Place Details for the audit fields only, including the review link", async () => {
    expect((await get(q(base))).status).toBe(200);
    expect(detailCalls()).toHaveLength(1);
    const call = detailCalls()[0];
    expect(call.url).toBe(`https://places.googleapis.com/v1/places/${PLACE}`);
    expect(call.headers["X-Goog-Api-Key"]).toBe("test-key");
    expect(call.headers["X-Goog-FieldMask"]).toBe(DETAILS_FIELD_MASK);
    const fields = DETAILS_FIELD_MASK.split(",");
    for (const f of ["googleMapsLinks.writeAReviewUri", "regularOpeningHours.periods", "businessStatus", "rating", "userRatingCount", "websiteUri", "photos.name", "primaryType", "location", "pureServiceAreaBusiness"]) expect(fields).toContain(f);
    // Nothing the audit does not read (reviews text, phone, atmosphere fields).
    for (const f of fields) expect(f).not.toMatch(/^(reviews|nationalPhoneNumber|editorialSummary|priceLevel)/);
  });

  it("asks Text Search for place ids only, 20 per page, biased to each ZIP center", async () => {
    await get(q(base));
    const zips = countyPoints("027");
    expect(searches()).toHaveLength(zips.length);
    for (const s of searches()) {
      expect(s.url).toBe("https://places.googleapis.com/v1/places:searchText");
      expect(s.headers["X-Goog-FieldMask"]).toBe(RANK_FIELD_MASK);
      expect(RANK_FIELD_MASK).toBe("places.id");
      expect(s.body).toMatchObject({ textQuery: "hvac repair", pageSize: 20, includePureServiceAreaBusinesses: true });
      expect(s.body.locationBias.circle.radius).toBe(SCAN_LIMITS.radiusM);
    }
    const centers = searches().map((s) => [s.body.locationBias.circle.center.latitude, s.body.locationBias.circle.center.longitude]);
    expect(centers).toEqual(expect.arrayContaining(zips.map((z) => z.center)));
  });
});

describe("GET /api/tool-scan: rank math", () => {
  it("rank is the listing's 1-based position among the ids", async () => {
    const c21044 = zipByCode("21044")!.center![0];
    rankAt = (lat) => (lat === c21044 ? 1 : 14);
    const r = (await bodyOf(await get(q(base)))) as ScanResult;
    expect(r.rank.area).toBe("listing");
    expect(r.rank.county).toBe("027");
    expect(r.rank.countyName).toBe("Howard County");
    const p = r.rank.points.find((x) => x.zip === "21044")!;
    expect(p).toMatchObject({ rank: 1, ok: true, county: "027", countyName: "Howard County" });
    expect(p.households).toBe(zipByCode("21044")!.homes?.households ?? null);
    expect(r.rank.points.filter((x) => x.zip !== "21044").every((x) => x.rank === 14)).toBe(true);
    expect(r.place.zip).toBe("21044");
  });

  it("not in the top 20 is null, not a number", async () => {
    rankAt = () => null;
    const r = (await bodyOf(await get(q(base)))) as ScanResult;
    expect(r.rank.points.length).toBeGreaterThan(0);
    expect(r.rank.points.every((p) => p.rank === null && p.ok)).toBe(true);
    expect(rankSummary(r.rank.points)).toEqual({ checked: r.rank.points.length, found: 0, top3: 0, failed: 0, top: RANK_TOP });
  });

  it("uses the ZIPs the visitor lists instead of the county", async () => {
    const res = await get(q({ ...base, zips: "21201,20850" }));
    const r = (await bodyOf(res)) as ScanResult;
    expect(r.rank.area).toBe("zips");
    expect(r.rank.points.map((p) => p.zip)).toEqual(["20850", "21201"]);
    expect(r.rank.points.map((p) => p.countyName)).toEqual(["Montgomery County", "Baltimore City"]);
    expect(searches()).toHaveLength(2);
  });

  it("a county parameter overrides the listing's county", async () => {
    const r = (await bodyOf(await get(q({ ...base, county: "510" })))) as ScanResult;
    expect(r.rank.area).toBe("county");
    expect(r.rank.points.map((p) => p.zip)).toEqual(countyPoints("510").map((z) => z.zip));
  });

  it("no county and no ZIPs: the audit still comes back, with no searches", async () => {
    details = { status: 200, body: { ...howardPlace, addressComponents: [] } };
    const r = (await bodyOf(await get(q(base)))) as ScanResult;
    expect(r.rank).toMatchObject({ area: null, points: [] });
    expect(searches()).toHaveLength(0);
    expect(r.checks.length).toBeGreaterThan(0);
  });

  it("caches a complete scan for a day, a partly failed one briefly, and errors never", async () => {
    const ok = await get(q(base));
    expect(ok.headers.get("Cache-Control")).toContain("s-maxage=86400");
    const c21044 = zipByCode("21044")!.center![0];
    searchStatus = (lat) => (lat === c21044 ? 500 : 200);
    const partial = await get(q(base));
    expect(partial.status).toBe(200);
    expect(partial.headers.get("Cache-Control")).toContain("s-maxage=300");
    const r = (await bodyOf(partial)) as ScanResult;
    expect(r.rank.points.find((p) => p.zip === "21044")).toMatchObject({ ok: false, rank: null });
    expect(rankBand(r.rank.points.find((p) => p.zip === "21044")!)).toBe("failed");
  });

  it("every rank call failing is an upstream failure", async () => {
    searchStatus = () => 503;
    const res = await get(q(base));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "upstream-failed" });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("GET /api/tool-scan: refusals", () => {
  it("503 without a key, before any call to Google", async () => {
    vi.stubEnv("GOOGLE_PLACES_API_KEY", "");
    const res = await get(q(base));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "not-configured" });
    expect(calls).toHaveLength(0);
  });

  it("429 once one address has used its scans", async () => {
    const from = "10.9.9.9";
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) codes.push((await get(q({ ...base, zips: "21044" }), from)).status);
    expect(codes.slice(0, 6).every((c) => c === 200)).toBe(true);
    expect(codes[6]).toBe(429);
    expect((await get(q({ ...base, zips: "21044" }), "10.9.9.8")).status).toBe(200);
  });

  it.each([
    ["no place", { q: "hvac" }],
    ["malformed place", { place: "bad id!", q: "hvac" }],
    ["no phrase", { place: PLACE }],
    ["phrase too short", { place: PLACE, q: " a " }],
    ["phrase too long", { place: PLACE, q: "x".repeat(81) }],
    ["empty ZIP list", { ...base, zips: "" }],
    ["malformed ZIP", { ...base, zips: "2104" }],
    ["ZIP outside Maryland", { ...base, zips: "10001" }],
    ["too many ZIPs", { ...base, zips: Array.from({ length: 13 }, (_, i) => String(21040 + i)).join(",") }],
    ["malformed county", { ...base, county: "27" }],
    ["unknown county", { ...base, county: "999" }],
  ])("400 for %s, without calling Google", async (_, params) => {
    const res = await get(q(params as Record<string, string>));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "bad-request" });
    expect(calls).toHaveLength(0);
  });

  it("404 when Google does not know the place", async () => {
    details = { status: 404, body: { error: { status: "NOT_FOUND" } } };
    const res = await get(q(base));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not-found" });
    expect(searches()).toHaveLength(0);
  });

  it("502 when Place Details fails, with no raw Google text", async () => {
    details = { status: 500, body: { error: { message: "secret internals" } } };
    const res = await get(q(base));
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("secret");
  });
});

describe("audit", () => {
  const check = (place: object, id: string) => auditOf(place).find((c) => c.id === id) as any;

  it("a complete listing passes every check it can read; posts and replies are left out without a listing read", () => {
    const checks = auditOf(howardPlace);
    expect(checks.filter((c) => c.state === "fail")).toEqual([]);
    expect(checks.map((c) => c.id)).toEqual(["status", "category", "hours", "photos", "website", "reviews", "reviewLink", "serviceArea"]);
    expect(check(howardPlace, "photos")).toEqual({ id: "photos", state: "pass", count: 10, capped: true });
    expect(check(howardPlace, "reviews")).toEqual({ id: "reviews", state: "pass", count: 58, rating: 4.7 });
    expect(check(howardPlace, "website")).toMatchObject({ host: "ames-hvac.example" });
    expect(check(howardPlace, "category")).toMatchObject({ label: "HVAC contractor" });
  });

  it("an empty listing fails each check it can read", () => {
    const checks = auditOf({});
    expect(checks.filter((c) => c.state === "fail").map((c) => c.id)).toEqual(["status", "category", "hours", "photos", "website", "reviews", "reviewLink"]);
    expect(check({}, "status").detail).toBe("unknown");
    expect(check({}, "reviews").rating).toBeNull();
  });

  it("says how the listing is set up, from Google's pureServiceAreaBusiness", () => {
    expect(check({ pureServiceAreaBusiness: true }, "serviceArea")).toEqual({ id: "serviceArea", state: "pass", kind: "service-area" });
    expect(check({ pureServiceAreaBusiness: false }, "serviceArea")).toEqual({ id: "serviceArea", state: "pass", kind: "storefront" });
    expect(check({}, "serviceArea")).toEqual({ id: "serviceArea", state: "pass", kind: "storefront" });
  });

  it("keeps Google's opening-hours lines for the summary", () => {
    expect(check({ regularOpeningHours: { weekdayDescriptions: ["Monday: 7:00 AM – 5:00 PM", 42, ""] } }, "hours")).toEqual({ id: "hours", state: "pass", days: ["Monday: 7:00 AM – 5:00 PM"] });
  });

  it("adds posts and replies only from a trusted listing read", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    const read = { posts: { count: 3, latest: "2026-11-20T00:00:00.000Z" }, replies: { replied: 4, read: 5 } };
    const checks = auditOf(howardPlace, read, now);
    expect(checks.find((c) => c.id === "posts")).toEqual({ id: "posts", state: "pass", latest: "2026-11-20T00:00:00.000Z", count: 3 });
    expect(checks.find((c) => c.id === "replies")).toEqual({ id: "replies", state: "fail", replied: 4, read: 5 });
    expect(auditOf(howardPlace, null, now).some((c) => c.id === "posts" || c.id === "replies")).toBe(false);
  });

  it("names the closed status", () => {
    expect(check({ businessStatus: "CLOSED_TEMPORARILY" }, "status").detail).toBe("temporary");
    expect(check({ businessStatus: "CLOSED_PERMANENTLY" }, "status").detail).toBe("permanent");
    expect(check({ businessStatus: "FUTURE_OPENING" }, "status").detail).toBe("future");
  });

  it("counts photos below Google's cap exactly", () => {
    expect(check({ photos: [{}, {}, {}] }, "photos")).toEqual({ id: "photos", state: "pass", count: 3, capped: false });
  });

  it("passes on only Google links", () => {
    expect(googleLink(REVIEW)).toBe(REVIEW);
    expect(googleLink("https://www.google.com/maps/place//data=!4m3!3m2!1s0x0:0x1!12e1")).toContain("google.com");
    expect(googleLink("http://www.google.com/maps")).toBeNull();
    expect(googleLink("https://google.com.evil.test/x")).toBeNull();
    expect(googleLink("javascript:alert(1)")).toBeNull();
    expect(check({ googleMapsLinks: { writeAReviewUri: "https://evil.test/" } }, "reviewLink").state).toBe("fail");
  });

  it("finds the county by ZIP, by county name, and not outside Maryland", () => {
    expect(placeArea(howardPlace)).toEqual({ zip: "21044", county: "027" });
    expect(placeArea({ addressComponents: [{ longText: "Howard County", types: ["administrative_area_level_2"] }] })).toEqual({ zip: null, county: "027" });
    expect(placeArea({ addressComponents: [{ shortText: "VA", types: ["administrative_area_level_1"] }, { shortText: "21044", types: ["postal_code"] }] })).toEqual({ zip: null, county: null });
  });
});

describe("scan helpers", () => {
  it("rankIn reads at most the top 20 ids", () => {
    const ids = new Set([PLACE]);
    expect(rankIn({ places: [{ id: OTHER(1) }, { id: PLACE }] }, ids)).toBe(2);
    expect(rankIn({ places: [] }, ids)).toBeNull();
    expect(rankIn(null, ids)).toBeNull();
    expect(rankIn({ places: [...Array.from({ length: 20 }, (_, i) => ({ id: OTHER(i) })), { id: PLACE }] }, ids)).toBeNull();
  });

  it("pool keeps order and limits concurrency", async () => {
    let live = 0;
    let peak = 0;
    const out = await pool([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      live++;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 5));
      live--;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14]);
    expect(peak).toBe(3);
  });

  it("county points are the county's own ZIP areas with centers", () => {
    const pts = countyPoints("027");
    expect(pts.length).toBeGreaterThan(0);
    expect(pts.every((z) => z.county === "027" && z.center?.length === 2)).toBe(true);
  });

  it("parses and rebuilds a canonical scan address", () => {
    const parsed = parseScanQuery(new URLSearchParams({ place: PLACE, q: "  HVAC   Repair ", zips: "21045 21044,21044" }));
    expect(parsed).toEqual({ place: PLACE, phrase: "hvac repair", zips: ["21044", "21045"], county: null });
    expect(scanPath(parsed!)).toBe(`/api/tool-scan?place=${PLACE}&q=hvac+repair&zips=21044%2C21045`);
    expect(parseScanQuery(new URLSearchParams(scanPath(parsed!).split("?")[1]))).toEqual(parsed);
  });

  it("parses typed ZIP lists", () => {
    expect(parseZipList("")).toEqual({ ok: true, zips: [] });
    expect(parseZipList(" 21044; 21045 ")).toEqual({ ok: true, zips: ["21044", "21045"] });
    expect(parseZipList("21044, abc")).toEqual({ ok: false, error: "invalid" });
    expect(parseZipList(Array.from({ length: 13 }, (_, i) => String(21000 + i)).join(" "))).toEqual({ ok: false, error: "too-many" });
  });

  it("bands ranks for display", () => {
    expect(rankBand({ ok: true, rank: 3 })).toBe("top3");
    expect(rankBand({ ok: true, rank: 4 })).toBe("top10");
    expect(rankBand({ ok: true, rank: 11 })).toBe("top20");
    expect(rankBand({ ok: true, rank: null })).toBe("none");
    expect(rankBand({ ok: false, rank: null })).toBe("failed");
  });
});

describe("review fixes", () => {
  const carroll21771 = {
    ...howardPlace,
    addressComponents: [
      { shortText: "21771", longText: "21771", types: ["postal_code"] },
      { shortText: "Carroll County", longText: "Carroll County", types: ["administrative_area_level_2", "political"] },
      { shortText: "MD", longText: "Maryland", types: ["administrative_area_level_1", "political"] },
    ],
  };
  it("places a listing in the county its address names, not the split ZIP's majority county", () => {
    expect(zipByCode("21771")?.county).toBe("021"); // Frederick holds most of 21771's land
    expect(zipByCode("21771")?.counties).toContain("013");
    expect(placeArea(carroll21771)).toEqual({ zip: "21771", county: "013" });
    // An address county the data does not know falls back to the ZIP's majority county.
    const odd = { addressComponents: [{ shortText: "21771", types: ["postal_code"] }, { longText: "Nowhere County", types: ["administrative_area_level_2"] }] };
    expect(placeArea(odd)).toEqual({ zip: "21771", county: "021" });
    expect(countyNamed("Baltimore City")).toBe("510");
    expect(countyNamed("Saint Mary's County")).toBe("037");
    expect(countyNamed("St. Mary’s County")).toBe("037");
    expect(countyNamed("Baltimore County")).toBe("005");
  });
  it("searches the address county's ZIP areas for a split-ZIP listing", async () => {
    details = { status: 200, body: carroll21771 };
    const body = await bodyOf(await get(q(base)));
    expect(body.rank.area).toBe("listing");
    expect(body.rank.county).toBe("013");
    expect(body.place.county).toBe("013");
  });
  it("maps only a missing place to not-found; a bad key or field mask is Google failing", async () => {
    expect(detailsError(404)).toBe("not-found");
    expect(detailsError(400, '{"error":{"code":400,"message":"Not a valid Place ID: ChIJ_x","status":"INVALID_ARGUMENT"}}')).toBe("not-found");
    expect(detailsError(400, '{"error":{"message":"Invalid field mask: places.foo","status":"INVALID_ARGUMENT"}}')).toBe("upstream-failed");
    expect(detailsError(400, '{"error":{"message":"API key not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT"}}')).toBe("upstream-failed");
    expect(detailsError(403, "")).toBe("upstream-failed");
    expect(detailsError(0)).toBe("upstream-failed");
    details = { status: 400, body: { error: { message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } } };
    const res = await get(q(base));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "upstream-failed" });
    details = { status: 400, body: { error: { message: "Not a valid Place ID: ChIJ_test_place_0001", status: "INVALID_ARGUMENT" } } };
    expect((await get(q(base))).status).toBe(404);
  });
  it("pool stops starting work at the deadline and fills the rest with skip()", async () => {
    let t = 0;
    const out = await pool([1, 2, 3, 4, 5], 2, async (n) => ((t += 10), n), { deadline: 20, skip: (n) => -n, now: () => t });
    expect(out).toEqual([1, 2, -3, -4, -5]);
    expect(await pool([1, 2], 2, async (n) => n, { deadline: 0 })).toEqual([1, 2]); // no skip: ignored
  });
  it("a big county scan keeps to the time budget, marking unstarted ZIP areas not checked", async () => {
    let clock = 0;
    const points = countyPoints("031");
    expect(points.length).toBeGreaterThan(40);
    vi.stubGlobal("fetch", async (url: string) => {
      clock += 3000; // each Google call takes 3 s of the budget
      if (url.includes("searchText")) return new Response(JSON.stringify({ places: [{ id: PLACE }] }), { status: 200 });
      return new Response(JSON.stringify(howardPlace), { status: 200 });
    });
    const out = await runScan({ place: PLACE, phrase: "hvac", zips: null, county: "031" }, "k", () => clock);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const ok = out.result.rank.points.filter((p) => p.ok).length;
    expect(ok).toBeGreaterThan(0);
    expect(ok).toBeLessThan(points.length);
    expect(out.result.rank.points).toHaveLength(points.length);
    expect(out.complete).toBe(false);
    expect(clock).toBeLessThanOrEqual(SCAN_LIMITS.budgetMs + SCAN_LIMITS.concurrency * 3000);
  });
  it("the summary's band size is a constant the copy fills, not a written number", () => {
    expect(rankSummary([{ zip: "1", county: "0", countyName: "", households: null, rank: RANK_TOP, ok: true }])).toMatchObject({ top3: 1, top: RANK_TOP });
    expect(rankBand({ ok: true, rank: RANK_TOP + 1 })).toBe("top10");
  });
});
