import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { homeArea, nearestZip } from "../../../src/lib/tools/home-area";
import { BAND_CLASS, bestFirst, countyZips, frameFor, hoursSummary, joinNames, markParts, pathOf, pickNearZips, readGeo, shortUrl, suggestTownUrl, type GeoFile } from "../../../src/lib/tools/local-seo-checks/zips";
import { rankBand } from "../../../src/lib/tools/scan-query";
import { matchTowns } from "../../../src/lib/tools/sitepages";
import { townsFor } from "../../../src/lib/tools/sitepages-read";
import { zipByCode } from "../../../src/lib/tools/data";

const geoFile = (fips: string): GeoFile => readGeo(JSON.parse(readFileSync(new URL(`../../../public/tools/geo/${fips}.json`, import.meta.url), "utf8"))) as GeoFile;

describe("map data files (public/tools/geo)", () => {
  it("has a county outline and every ZIP Code mostly in the county for each Maryland county", () => {
    for (const fips of ["001", "021", "031", "510"]) {
      const g = geoFile(fips);
      expect(g.county.fips).toBe(fips);
      expect(g.county.rings.length).toBeGreaterThan(0);
      const own = countyZips(g).map((z) => z.zip);
      for (const z of own) expect(zipByCode(z)?.county).toBe(fips);
      for (const z of g.zips) expect(z.rings.length).toBeGreaterThan(0);
    }
    const fred = geoFile("021");
    expect(countyZips(fred)).toHaveLength(28);
    expect(fred.zips.find((z) => z.zip === "21769")?.name).toBe("Middletown");
    expect(fred.zips.find((z) => z.zip === "21771")?.name).toBe("Mount Airy");
  });
});

describe("ZIP Codes filled in from the listing", () => {
  const fred = () => countyZips(geoFile("021"));

  it("starts with the listing's own ZIP Code and adds the nearest ones, eight in all", () => {
    // J Land Group: 3636 Glenoble Ct, Jefferson, MD 21755.
    const picked = pickNearZips(fred(), { zip: "21755", location: { lat: 39.3627, lng: -77.5308 } });
    expect(picked).toHaveLength(8);
    expect(picked).toContain("21755");
    expect(picked).toEqual([...picked].sort());
    // Far corners of the county are not near Jefferson.
    expect(picked).not.toContain("21727");
    expect(picked).not.toContain("21771");
  });

  it("uses the map point alone for a listing that hides its address", () => {
    const picked = pickNearZips(fred(), { zip: null, location: { lat: 39.4143, lng: -77.4105 } });
    expect(picked).toHaveLength(8);
    expect(picked).toContain("21701");
  });

  it("uses the ZIP Code's center when Google gives no point, and picks nothing with neither", () => {
    expect(pickNearZips(fred(), { zip: "21769", location: null })).toContain("21769");
    expect(pickNearZips(fred(), { zip: null, location: null })).toEqual([]);
    expect(pickNearZips(fred(), { zip: "21769", location: null }, 3)).toHaveLength(3);
  });

  it("places a listing in its county from the address, or from the nearest ZIP Code center", () => {
    const address = (zip: string, county: string) => [
      { shortText: zip, longText: zip, types: ["postal_code"] },
      { shortText: county, longText: county, types: ["administrative_area_level_2"] },
      { shortText: "MD", longText: "Maryland", types: ["administrative_area_level_1"] },
    ];
    expect(homeArea({ addressComponents: address("21755", "Frederick County"), location: { latitude: 39.36, longitude: -77.53 } })).toEqual({ zip: "21755", county: "021", location: { lat: 39.36, lng: -77.53 } });
    // Service-area business: no address, a point in Frederick.
    expect(homeArea({ location: { latitude: 39.4143, longitude: -77.4105 } })).toMatchObject({ zip: null, county: "021" });
    // Another state stays unplaced; a point far from Maryland too.
    expect(homeArea({ addressComponents: [{ shortText: "VA", types: ["administrative_area_level_1"] }], location: { latitude: 38.9, longitude: -77.2 } }).county).toBeNull();
    expect(nearestZip({ lat: 40.7, lng: -74 })).toBeNull();
  });
});

describe("result lists and words", () => {
  it("sorts positions best first, then not found, then not answered", () => {
    const pts = [
      { zip: "21702", rank: null, ok: true },
      { zip: "21701", rank: 14, ok: true },
      { zip: "21703", rank: null, ok: false },
      { zip: "21769", rank: 1, ok: true },
    ];
    expect(bestFirst(pts).map((p) => p.zip)).toEqual(["21769", "21701", "21702", "21703"]);
    expect(pts.map((p) => BAND_CLASS[rankBand(p)])).toEqual(["is-none", "is-deep", "is-failed", "is-top"]);
  });

  it("summarises Google's opening hours without dashes", () => {
    const week = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d) => `${d}: 7:00 AM – 5:00 PM`).concat("Sunday: Closed");
    expect(hoursSummary(week)).toBe("Mon to Sat, 7:00 AM to 5:00 PM; Sun, Closed");
    expect(hoursSummary(["Monday: Open 24 hours"])).toBe("Mon, Open 24 hours");
    expect(hoursSummary(["not a day line"])).toBeNull();
    expect(hoursSummary([])).toBeNull();
  });

  it("joins names and suggests a town page from the site's own pattern", () => {
    expect(joinNames(["Frederick"])).toBe("Frederick");
    expect(joinNames(["Frederick", "Middletown", "Mount Airy"])).toBe("Frederick, Middletown and Mount Airy");
    expect(suggestTownUrl([{ name: "Frederick", url: "https://jlandgroup.com/locations/frederick-md/" }], "New Market")).toBe("jlandgroup.com/locations/new-market-md");
    expect(suggestTownUrl([{ name: "Mount Airy", url: "https://www.x.com/areas/mt-airy" }], "St. Michaels")).toBe("x.com/areas/st-michaels");
    expect(suggestTownUrl([], "New Market")).toBeNull();
    expect(shortUrl("https://www.jlandgroup.com/locations/frederick-md/")).toBe("jlandgroup.com/locations/frederick-md");
    expect(markParts("Start with your business name", "your business name")).toEqual({ before: "Start with ", mark: "your business name", after: "" });
    expect(markParts("Who can help, and with what", "Who can help")).toEqual({ before: "", mark: "Who can help,", after: " and with what" });
  });

  it("projects a county into the map's width and keeps its proportions", () => {
    const g = geoFile("021");
    const f = frameFor(g.county.rings, 760, 16);
    expect(f.width).toBe(760);
    expect(f.height).toBeGreaterThan(500);
    expect(f.height).toBeLessThan(1100);
    const d = pathOf(g.county.rings, f);
    expect(d.startsWith("M")).toBe(true);
    for (const n of d.match(/-?\d+\.\d/g)!.map(Number)) expect(n).toBeGreaterThanOrEqual(-1);
  });
});


describe("town pages by postal town", () => {
  it("groups the ZIP Codes asked about by postal town", () => {
    const towns = townsFor(["21701", "21702", "21769", "21771"].map((z) => zipByCode(z)!));
    expect(towns.map((x) => [x.name, x.zips])).toEqual([
      ["Frederick", ["21701", "21702"]],
      ["Middletown", ["21769"]],
      ["Mount Airy", ["21771"]],
    ]);
  });

  it("matches a town by its name or one of its ZIP Codes, not by its county's name", () => {
    const entries = ["https://x.com/locations/frederick-md/", "https://x.com/locations/mount-airy-md", "https://x.com/frederick-county-hvac", "https://x.com/areas/21769"].map((url) => ({ url, titles: [] }));
    const out = matchTowns(entries, [
      { name: "Frederick", county: "021", zips: ["21701"] },
      { name: "Middletown", county: "021", zips: ["21769"] },
      { name: "Mount Airy", county: "021", zips: ["21771"] },
      { name: "New Market", county: "021", zips: ["21774"] },
    ]);
    expect(out.map((x) => [x.name, x.pages])).toEqual([
      ["Frederick", ["https://x.com/locations/frederick-md/"]],
      ["Middletown", ["https://x.com/areas/21769"]],
      ["Mount Airy", ["https://x.com/locations/mount-airy-md"]],
      ["New Market", []],
    ]);
  });
});

describe("the listing's trade, for the rival-firm count", () => {
  it("maps Google types and category words to a NAICS code the firm data covers", async () => {
    const { naicsFor } = await import("../../../src/lib/tools/local-seo-checks/trades");
    const { industries } = await import("../../../src/lib/tools/data");
    expect(naicsFor("roofing_contractor", "Roofing Contractor")).toBe("238160");
    expect(naicsFor("janitorial_service", "Janitorial service")).toBe("561720");
    expect(naicsFor(null, "HVAC contractor")).toBe("238220");
    expect(naicsFor("painter", null)).toBe("238320");
    expect(naicsFor(null, "Pet groomer")).toBeNull();
    for (const t of ["landscaper", "plumber", "electrician", "general_contractor", "locksmith", "moving_company", "dentist", "lawyer", "restaurant", "hair_salon", "barber_shop", "car_repair", "real_estate_agency", "accounting", "insurance_agency", "veterinary_care", "chiropractor", "bakery", "florist", "gym"]) {
      const code = naicsFor(t, null);
      expect(code && Object.hasOwn(industries, code), t).toBe(true);
    }
  });
});

describe("where a business shows up in each ZIP Code (gaps)", () => {
  it("shades by Maps and page, never guesses a ZIP Code Google did not answer for, and orders fix-first", async () => {
    const { gapOf, fixFirst, gapCounts } = await import("../../../src/lib/tools/local-seo-checks/gaps");
    expect(gapOf({ zip: "1", ok: true, rank: 3 } as never, 1)).toBe("both");
    expect(gapOf({ zip: "1", ok: true, rank: 3 } as never, 0)).toBe("maps");
    expect(gapOf({ zip: "1", ok: true, rank: null } as never, 2)).toBe("page");
    expect(gapOf({ zip: "1", ok: true, rank: null } as never, 0)).toBe("none");
    expect(gapOf({ zip: "1", ok: false, rank: null } as never, 1)).toBe("off");
    expect(gapOf(undefined, 1)).toBe("off");
    const g: Record<string, "both" | "maps" | "page" | "none" | "off"> = { a: "both", b: "none", c: "maps", d: "none", e: "off", f: "page" };
    const rows = [{ zip: "a", homes: 900 }, { zip: "b", homes: 10 }, { zip: "c", homes: 50 }, { zip: "d", homes: 500 }, { zip: "e", homes: 999 }, { zip: "f", homes: 60 }];
    expect(fixFirst(rows, (z) => g[z]).map((r) => r.zip)).toEqual(["d", "b", "f", "c", "e", "a"]);
    expect(gapCounts(Object.values(g))).toEqual({ both: 1, maps: 1, page: 1, none: 2, off: 1 });
  });
});

import { rankTags } from "../../../src/lib/tools/map-labels";
describe("rank tags on maps", () => {
  it("add the ZIP Code only when a town holds more than one tag", () => {
    const town = (z: string) => ({ "21701": "Frederick", "21702": "Frederick", "21788": "Thurmont" } as Record<string, string>)[z];
    expect(rankTags({ "21701": "1", "21702": "2", "21788": "3" }, town).map((t) => t.text)).toEqual(["1 Frederick 21701", "2 Frederick 21702", "3 Thurmont"]);
    expect(rankTags({ "99999": "4" }, () => null)[0].text).toBe("4 99999");
  });
});
