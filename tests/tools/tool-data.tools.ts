// The data scripts' pure steps (scripts/tool-data/sources/*.mjs), and how data.ts and the county
// endpoint expose what they write. No network: the scripts' pull() functions are not called.
import { describe, expect, it } from "vitest";
import { assign as assignGeo, MIN_MD_SHARE } from "../../scripts/tool-data/sources/geo.mjs";
const assign = (rows: unknown[]): Record<string, any> => assignGeo(rows);
import { combine as combineSales } from "../../scripts/tool-data/sources/sales.mjs";
const combine = (a: unknown[], b: unknown[]): Record<string, any> => combineSales(a, b);
import { income, record, meta as acsMeta } from "../../scripts/tool-data/sources/acs.mjs";
import { meta as cbpMeta } from "../../scripts/tool-data/sources/cbp.mjs";
import { canonicalJurs, JURS_FIXES } from "../../scripts/tool-data/sources/beps.mjs";
import { homesOf, INCOME_TOP, zipByCode, zips, landShareIn, bepsTotals, counties } from "../../src/lib/tools/data";
import { countyPayload } from "../../src/lib/tools/county";
import { MIN_PIECE_SHARE } from "../../src/lib/tools/view";

const row = (zip: string, county: string, land: number) => ({ GEOID_ZCTA5_20: zip, GEOID_COUNTY_20: county, AREALAND_PART: String(land) });

describe("geo: land shares per county, out-of-state land included", () => {
  it("leaves out a ZIP area mostly outside Maryland (19973 Seaford, Delaware, ~7% in Dorchester)", () => {
    const out = assign([row("19973", "10005", 201647634), row("19973", "24019", 15901281)]);
    expect(out["19973"]).toBeUndefined();
    expect(MIN_MD_SHARE).toBe(0.5);
  });
  it("keeps a ZIP area mostly in Maryland, with each county's share of its whole land", () => {
    const out = assign([row("21912", "24015", 997), row("21912", "10003", 3), row("21771", "24021", 50), row("21771", "24013", 30), row("21771", "24027", 20)]);
    expect(out["21912"]).toEqual({ county: "015", counties: ["015"], landShare: { "015": 0.997 }, mdShare: 0.997 });
    expect(out["21771"]).toMatchObject({ county: "021", counties: ["021", "013", "027"], landShare: { "021": 0.5, "013": 0.3, "027": 0.2 }, mdShare: 1 });
  });
  it("the shipped file has no ZIP area mostly outside Maryland, and shares add up", () => {
    expect(zipByCode("19973")).toBeUndefined();
    for (const z of zips) {
      expect(z.mdShare, z.zip).toBeGreaterThanOrEqual(MIN_MD_SHARE);
      const sum = Object.values(z.landShare).reduce((a, b) => a + b, 0);
      expect(Math.abs(sum - z.mdShare), z.zip).toBeLessThan(0.001);
      expect(z.counties[0]).toBe(z.county);
    }
    expect(landShareIn(zipByCode("21771")!, "021")).toBeGreaterThan(0.5);
    expect(landShareIn(zipByCode("21771")!, "001")).toBe(0);
  });
  it("the county endpoint gives each ZIP's share in that county, so tools can skip slivers", () => {
    const montgomery = countyPayload("031");
    const z = montgomery.zips.find((x) => x.zip === "21771")!;
    expect(z.partial).toBe(true);
    expect(z.share).toBeGreaterThan(0);
    expect(z.share).toBeLessThan(MIN_PIECE_SHARE);
    for (const x of montgomery.zips) expect(x.share).toBeGreaterThan(0);
    expect(countyPayload("021").zips.find((x) => x.zip === "21771")!.share).toBeGreaterThan(0.5);
  });
});

describe("sales: whole-ZIP medians from one statewide query", () => {
  it("keeps the service's whole-ZIP median and splits ZIPs that span counties", () => {
    const out = combine(
      [{ ZIPCODE: "21771", median: 565335, sales: 1075 }, { ZIPCODE: "21204", median: 562000.4, sales: 625 }, { ZIPCODE: "", median: 1, sales: 1 }, { ZIPCODE: "21000", median: 1, sales: 0 }],
      [
        { ZIPCODE: "21771", JURSCODE: "CARR", median: 532500, sales: 514 },
        { ZIPCODE: "21771", JURSCODE: "FRED", median: 595000, sales: 437 },
        { ZIPCODE: "21771", JURSCODE: "HOWA", median: 640000, sales: 98 },
        { ZIPCODE: "21771", JURSCODE: "MONT", median: 475000, sales: 26 },
        { ZIPCODE: "21204", JURSCODE: "BACO", median: 562000, sales: 625 },
      ],
    );
    expect(out["21771"]).toEqual({
      median: 565335,
      sales: 1075,
      jurs: "CARR",
      byCounty: { CARR: { median: 532500, sales: 514 }, FRED: { median: 595000, sales: 437 }, HOWA: { median: 640000, sales: 98 }, MONT: { median: 475000, sales: 26 } },
    });
    expect(out["21204"]).toEqual({ median: 562000, sales: 625, jurs: "BACO" });
    expect(Object.keys(out).sort()).toEqual(["21204", "21771"]);
  });
  it("the shipped file has 21771's true whole-ZIP count, not one county's", () => {
    const s = zipByCode("21771")!.sales!;
    expect(s.sales).toBeGreaterThan(1000);
    expect(Object.values(s.byCounty ?? {}).reduce((a, b) => a + b.sales, 0)).toBe(s.sales);
  });
});

describe("acs: top-coded median income", () => {
  it("turns the jam values into a value and a flag", () => {
    expect(income("250001")).toEqual({ income: 250000, incomeCapped: true, incomeFloored: false });
    expect(income("2499")).toEqual({ income: 2500, incomeCapped: false, incomeFloored: true });
    expect(income("98765")).toEqual({ income: 98765, incomeCapped: false, incomeFloored: false });
    expect(income("-666666666")).toEqual({ income: null, incomeCapped: false, incomeFloored: false });
    expect(record({ B19013_001E: "250001" })).toMatchObject({ income: 250000, incomeCapped: true });
    expect(acsMeta.note).toMatch(/250,000 or more/);
  });
  it("data.ts never hands a tool 250001, whichever file it reads", () => {
    const base = { units: 1, occupied: 1, owner: 1, households: 1, cellOnly: 1, builtTotal: 1, pre1980: 1 };
    expect(homesOf({ ...base, income: 250001 })).toMatchObject({ income: INCOME_TOP, incomeCapped: true, incomeFloored: false });
    expect(homesOf({ ...base, income: 250000, incomeCapped: true, incomeFloored: false })).toMatchObject({ income: 250000, incomeCapped: true });
    expect(homesOf({ ...base, income: 2499 })).toMatchObject({ income: 2500, incomeFloored: true });
    expect(homesOf({ ...base, income: null })).toMatchObject({ income: null, incomeCapped: false });
    for (const z of zips) expect(z.homes?.income, z.zip).not.toBe(250001);
    expect(zips.some((z) => z.homes?.incomeCapped)).toBe(true);
    for (const c of counties) expect(typeof c.homes?.incomeCapped).toBe("boolean");
  });
});

describe("cbp: what a missing cell means", () => {
  it("says only cells with three or more establishments are published", () => {
    expect(cbpMeta.note).toMatch(/three or more establishments/);
    expect(cbpMeta.minPublished).toBe(3);
  });
});

describe("beps: the garbled St. Mary's code", () => {
  it("maps only the verified code", () => {
    expect(canonicalJurs("ST.Ã")).toBe("STMA");
    expect(Object.keys(JURS_FIXES)).toEqual(["ST.Ã"]);
    expect(canonicalJurs("MONT")).toBe("MONT");
    for (const code of ["BALT", "UNKN", null, "", "ST."]) expect(canonicalJurs(code)).toBeNull();
  });
  it("the shipped file counts those rows under St. Mary's and still adds up", () => {
    expect(bepsTotals.unassigned).not.toHaveProperty("ST.Ã");
    const assigned = counties.reduce((a, c) => a + (c.beps?.buildings ?? 0), 0);
    expect(assigned + Object.values(bepsTotals.unassigned).reduce((a, b) => a + b, 0)).toBe(bepsTotals.total);
  });
});
