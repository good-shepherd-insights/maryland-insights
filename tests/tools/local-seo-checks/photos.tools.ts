import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as lookup } from "../../../src/pages/api/business-lookup";
import { parsePhotoQuery, photoUri, photosFor } from "../../../src/lib/tools/place-photos";
import { cardPhotos, DETAILS_FIELD_MASK } from "../../../src/lib/tools/scan";
import { MAX_SUGGESTIONS, phrasesFor } from "../../../src/lib/tools/local-seo-checks/trades";
import { tradePlural } from "../../../src/lib/tools/text";
import { GET } from "../../../src/pages/api/place-photos";

const PLACE = "ChIJVVVBeNQhyIkRo2psINwJ6Bc";
const name = (i: number) => `places/${PLACE}/photos/AUc${i}abc_DEF-${i}`;
let calls: string[] = [];

beforeEach(() => {
  calls = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string) => {
    calls.push(url);
    const i = url.match(/AUc(\d)/)?.[1] ?? "0";
    return new Response(JSON.stringify({ name: `x/media`, photoUri: `https://lh3.googleusercontent.com/places/p${i}=s240` }), { status: 200 });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("listing photos (Place Photos New, through /api/place-photos)", () => {
  it("asks Google once per photo, with the key in a header, every time (nothing cached)", async () => {
    const q = { place: PLACE, names: [name(1), name(2)] };
    expect(await photosFor(q, "k")).toEqual(["https://lh3.googleusercontent.com/places/p1=s240", "https://lh3.googleusercontent.com/places/p2=s240"]);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toBe(`https://places.googleapis.com/v1/${name(1)}/media?maxWidthPx=240&skipHttpRedirect=true`);
    expect(calls[0]).not.toContain("key=");
    // The same business again goes to Google again.
    await photosFor(q, "k");
    expect(calls).toHaveLength(4);
  });

  it("the route sends no-store and asks Google on every request for the same business", async () => {
    vi.stubEnv("GOOGLE_PLACES_API_KEY", "k");
    const ask = () => GET({ request: new Request(`https://x.test/api/place-photos?place=${PLACE}&n=${encodeURIComponent(name(1))}&n=${encodeURIComponent(name(2))}`), clientAddress: "1.2.3.4" } as never);
    const a = await ask();
    expect(a.status).toBe(200);
    expect(a.headers.get("cache-control")).toBe("no-store");
    expect(calls).toHaveLength(2);
    const b = await ask();
    expect(b.headers.get("cache-control")).toBe("no-store");
    expect(calls).toHaveLength(4);
  });

  it("refuses photo names of another place, too many photos and bad ids", () => {
    const ok = new URLSearchParams([["place", PLACE], ["n", name(1)]]);
    expect(parsePhotoQuery(ok)).toEqual({ place: PLACE, names: [name(1)] });
    expect(parsePhotoQuery(new URLSearchParams([["place", PLACE], ["n", "places/OTHER1234567/photos/x"]]))).toBeNull();
    expect(parsePhotoQuery(new URLSearchParams([["place", PLACE], ...[1, 2, 3, 4, 5].map((i) => ["n", name(i)])]))).toBeNull();
    expect(parsePhotoQuery(new URLSearchParams([["place", PLACE], ["n", `${name(1)}/../../x`]]))).toBeNull();
    expect(parsePhotoQuery(new URLSearchParams([["place", "x"], ["n", name(1)]]))).toBeNull();
    expect(photoUri({ photoUri: "https://evil.example/x.jpg" })).toBeNull();
    expect(photoUri({ photoUri: "//lh3.googleusercontent.com/a" })).toBe("https://lh3.googleusercontent.com/a");
  });

  it("keeps at most four photos with their required author attributions; none when the listing has none", () => {
    expect(DETAILS_FIELD_MASK.split(",")).toContain("photos.authorAttributions");
    const place = { photos: [1, 2, 3, 4, 5, 6].map((i) => ({ name: name(i), authorAttributions: [{ displayName: `Person ${i}`, uri: "//maps.google.com/maps/contrib/101" }] })) };
    const out = cardPhotos(place, PLACE);
    expect(out).toHaveLength(4);
    expect(out[0]).toEqual({ name: name(1), attributions: [{ name: "Person 1", uri: "https://maps.google.com/maps/contrib/101" }] });
    expect(cardPhotos({}, PLACE)).toEqual([]);
    expect(cardPhotos({ photos: [{ name: "places/OTHER/photos/x" }] }, PLACE)).toEqual([]);
  });
});

describe("search phrases from the listing's trade", () => {
  it("suggests real phrases from Google's type code or display name", () => {
    expect(phrasesFor("roofing_contractor", "Roofing Contractor")[0]).toBe("roofing");
    expect(phrasesFor(null, "Landscaper")).toContain("lawn care");
    expect(phrasesFor(null, "HVAC contractor")[0]).toBe("hvac repair");
    expect(phrasesFor("plumber", null)).toContain("drain cleaning");
    for (const p of [phrasesFor("dentist", null), phrasesFor("car_repair", null), phrasesFor("lawyer", null)]) {
      expect(p.length).toBeGreaterThanOrEqual(3);
      expect(p.length).toBeLessThanOrEqual(MAX_SUGGESTIONS);
    }
  });

  it("falls back to the display name for an unknown trade, and to nothing without one", () => {
    expect(phrasesFor("aquarium_shop", "Aquarium Shop")).toEqual(["aquarium shop"]);
    // Real listings: a lighting contractor is not a general contractor, and a pet groomer has no list.
    expect(phrasesFor(null, "Lighting Contractor")).toEqual(["lighting contractor"]);
    expect(phrasesFor("pet_care", "Pet Groomer")).toEqual(["pet groomer"]);
    expect(phrasesFor(null, null)).toEqual([]);
    expect(tradePlural("Roofing Contractor")).toBe("roofing contractors");
    expect(tradePlural("Movers")).toBe("movers");
    expect(tradePlural(null)).toBeNull();
  });
});

describe("listing lookup answers are not cached either", () => {
  it("sends no-store on a details answer", async () => {
    vi.stubEnv("GOOGLE_PLACES_API_KEY", "k");
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ id: PLACE, displayName: { text: "Acme" }, types: ["roofing_contractor", "establishment"], primaryType: "roofing_contractor" }), { status: 200 }));
    const res = await lookup({ request: new Request("https://x.test/api/business-lookup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: "details", placeId: PLACE }) }), clientAddress: "9.9.9.9" } as never);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await res.json()).primaryType).toBe("roofing_contractor");
  });
});
