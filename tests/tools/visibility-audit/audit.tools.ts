import { describe, expect, it } from "vitest";
import { countyPayload } from "../../../src/lib/tools/county";
import { zips as allZips, zipByCode } from "../../../src/lib/tools/data";
import type { ScanResult } from "../../../src/lib/tools/scan-query";
import {
  MAX_ZIPS,
  checkZips,
  countiesFor,
  countyContext,
  countyOf,
  errorCode,
  marketRows,
  marketTotals,
  pagesOf,
  rankByZip,
  safeHref,
  shortUrl,
  sumKnown,
  visibilityOf,
  zipIndex,
} from "../../../src/lib/tools/visibility-audit/audit";

const index = zipIndex(allZips);

describe("ZIP input", () => {
  it("indexes every ZIP under its main county, once", () => {
    expect(Object.values(index).flat().length).toBe(allZips.length);
    expect(countyOf(index, "21701")).toBe("021");
    expect(countyOf(index, "00000")).toBeNull();
  });
  it("accepts Maryland ZIPs, sorted and distinct", () => {
    expect(checkZips("21702, 21701 21701", index)).toEqual({ ok: true, zips: ["21701", "21702"] });
  });
  it.each([
    ["", "empty"],
    ["  ", "empty"],
    ["2170", "invalid"],
    ["21701, abcde", "invalid"],
    [Array.from({ length: MAX_ZIPS + 1 }, (_, i) => String(21701 + i)).join(","), "too-many"],
  ])("refuses %j as %s", (input, error) => expect(checkZips(input, index)).toMatchObject({ ok: false, error }));
  it("names the codes the data does not know", () => {
    expect(checkZips("21701, 90210, 10001", index)).toEqual({ ok: false, error: "unknown", unknown: ["10001", "90210"] });
  });
  it("orders counties by how many chosen ZIPs they hold", () => {
    expect(countiesFor(["21701", "21702", "20850"], index)).toEqual(["021", "031"]);
    expect(countiesFor(["20850", "21701"], index)).toEqual(["021", "031"]);
  });
});

describe("market", () => {
  const frederick = countyPayload("021");
  const zips = ["21701", "21702"];

  it("takes each ZIP's figures from its county file, as data.ts has them", () => {
    const rows = marketRows(zips, [frederick], "238220");
    for (const r of rows) {
      const z = zipByCode(r.zip)!;
      expect(r).toEqual({ zip: r.zip, county: "021", homes: z.homes?.units ?? null, pre1980: z.homes?.pre1980 ?? null, owner: z.homes?.owner ?? null, firms: z.firms["238220"] ?? null });
    }
  });
  it("gives null figures for a ZIP no loaded file holds", () => {
    expect(marketRows(["20850"], [frederick], "238220")[0]).toEqual({ zip: "20850", county: "", homes: null, pre1980: null, owner: null, firms: null });
  });
  it("prefers the file where a ZIP is not partial", () => {
    const anne = countyPayload("003");
    const calvert = countyPayload("009");
    expect(marketRows(["20714"], [calvert, anne], "238220")[0].county).toBe(zipByCode("20714")!.county);
  });
  it("sums known values and counts the missing", () => {
    expect(sumKnown([1, null, 2, undefined, Number.NaN])).toEqual({ total: 3, missing: 3 });
    expect(sumKnown([null])).toEqual({ total: null, missing: 1 });
    expect(sumKnown([])).toEqual({ total: null, missing: 0 });
  });
  it("totals the rows and the owner share over ZIPs with both figures", () => {
    const totals = marketTotals([
      { zip: "a", county: "x", homes: 100, pre1980: 40, owner: 60, firms: 3 },
      { zip: "b", county: "x", homes: 100, pre1980: null, owner: null, firms: null },
    ]);
    expect(totals.homes).toEqual({ total: 200, missing: 0 });
    expect(totals.pre1980).toEqual({ total: 40, missing: 1 });
    expect(totals.firms).toEqual({ total: 3, missing: 1 });
    expect(totals.ownerShare).toBe(60);
    expect(marketTotals([]).ownerShare).toBeNull();
  });
  it("sets the county's firms against its homes", () => {
    const ctx = countyContext(frederick, "238220");
    const firms = frederick.county.firms["238220"] ?? null;
    const homes = frederick.county.homes?.units ?? null;
    expect(ctx).toEqual({ fips: "021", name: "Frederick County", firms, homes, homesPerFirm: firms && homes ? Math.round(homes / firms) : null });
    const none = countyContext({ ...frederick, county: { ...frederick.county, firms: {} } }, "238220");
    expect(none.firms).toBeNull();
    expect(none.homesPerFirm).toBeNull();
  });
});

const scan = (over: Partial<ScanResult> = {}): ScanResult => ({
  place: { id: "ChIJ123456789", name: "Acme", address: null, zip: "21701", county: "021", mapsUri: null },
  checks: [
    { id: "status", state: "pass", detail: null },
    { id: "category", state: "pass", label: "HVAC contractor" },
    { id: "hours", state: "fail" },
    { id: "photos", state: "pass", count: 4, capped: false },
    { id: "website", state: "pass", host: "acme.com" },
    { id: "reviews", state: "pass", count: 37, rating: 4.6 },
    { id: "reviewLink", state: "fail" },
    { id: "serviceArea", state: "signin" },
    { id: "posts", state: "signin" },
    { id: "replies", state: "signin" },
  ],
  reviewUri: null,
  rank: {
    phrase: "hvac contractor",
    area: "zips",
    county: null,
    countyName: null,
    radiusM: 5000,
    depth: 20,
    points: [
      { zip: "21701", county: "021", countyName: "Frederick County", households: 1, rank: 2, ok: true },
      { zip: "21702", county: "021", countyName: "Frederick County", households: 1, rank: 5, ok: true },
      { zip: "21703", county: "021", countyName: "Frederick County", households: 1, rank: null, ok: true },
      { zip: "21704", county: "021", countyName: "Frederick County", households: 1, rank: null, ok: false },
    ],
  },
  ...over,
});

describe("visibility", () => {
  it("counts public checks passed, averages found ranks and reads reviews", () => {
    expect(visibilityOf(scan())).toEqual({ checksPassed: 5, checksTotal: 7, avgRank: 3.5, found: 2, checked: 3, failed: 1, depth: 20, reviews: 37, rating: 4.6 });
  });
  it("has no average when the listing was found nowhere", () => {
    const s = scan();
    const v = visibilityOf({ ...s, rank: { ...s.rank, points: s.rank.points.map((p) => ({ ...p, rank: null })) } });
    expect(v.avgRank).toBeNull();
    expect(v.found).toBe(0);
  });
  it("maps ranks and pages by ZIP", () => {
    expect(rankByZip(scan().rank.points).get("21702")?.rank).toBe(5);
    const pages = pagesOf({ site: "a.com", sitemaps: [], pages: 2, truncated: false, zips: [{ zip: "21701", county: "021", pages: ["https://a.com/21701"] }, { zip: "21702", county: "021", pages: [] }], places: [] });
    expect(pages.zipsFound).toBe(1);
    expect(pages.byZip.get("21701")).toEqual(["https://a.com/21701"]);
  });
});

describe("helpers", () => {
  it("reads an error code from a body", () => {
    expect(errorCode({ error: "rate-limited" })).toBe("rate-limited");
    expect(errorCode({ error: "<b>" })).toBe("upstream-failed");
    expect(errorCode(null)).toBe("upstream-failed");
  });
  it("links only web addresses and shortens them for display", () => {
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("https://a.com/x")).toBe("https://a.com/x");
    expect(safeHref(42)).toBeNull();
    expect(shortUrl("https://www.acme.com/hvac-21701/")).toBe("acme.com/hvac-21701");
  });
});
