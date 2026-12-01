// BEPS Covered Building Check: address matching, what a listing means, limits, the fee, program status by date, and the render.
import { describe, expect, it } from "vitest";
import sitesFile from "../../../src/data/tools/beps-sites.json";
import { olcCenter } from "../../../scripts/tool-data/sources/beps-sites.mjs";
import { allowedTons, checkSite, feeRate, feeSchedule, LIMITS, PROGRAMS, programState, searchSites, siteOf, tableType, type SiteRow } from "../../../src/lib/tools/beps-buildings/help";
import { limitSteps, resultOf, statusOf, VIEW_KEYS, type ViewCopy } from "../../../src/lib/tools/beps-buildings/view";
import { fill } from "../../../src/lib/tools/text";
import { copy, pick } from "../../../src/lib/tools/content";
import { fixture, renderTool, textOf } from "../harness";

const rows = sitesFile.data.rows as unknown as SiteRow[];
const doc = fixture("beps-covered-buildings");
const v = pick(copy(doc, [...VIEW_KEYS]), VIEW_KEYS) as ViewCopy;
const find = (f: (r: SiteRow) => boolean) => siteOf(rows.find(f)!);

describe("the list", () => {
  it("holds every row of MDE's estimate, each with a building ID and a point", () => {
    expect(rows.length).toBeGreaterThan(16_000);
    expect(rows.every((r) => r[0] && r[7] !== null && r[8] !== null)).toBe(true);
    // Every point is in or next to Maryland.
    expect(rows.every((r) => r[7]! > 37.8 && r[7]! < 39.8 && r[8]! > -79.6 && r[8]! < -74.9)).toBe(true);
  });

  it("decodes a UBID's plus code to its centre (5111 Pegasus Ct footprint is at 39.3709, -77.4067)", () => {
    const [lat, lng] = olcCenter("87F49HCV+44F")!;
    expect(lat).toBeCloseTo(39.3703, 3);
    expect(lng).toBeCloseTo(-77.4072, 3);
    expect(olcCenter("not a code")).toBeNull();
  });
});

describe("address search", () => {
  it("finds the board's example by number and street, with or without the street type spelled out", () => {
    for (const q of ["7211 bank ct", "7211 Bank Court, Frederick", "7211 BANK CT 21703"]) {
      expect(searchSites(rows, q)[0]?.ubid).toBe("87F49HMP+H2W-9-18-10-19");
    }
  });
  it("needs the exact house number and answers nothing for an address not on the list", () => {
    expect(searchSites(rows, "7210 bank ct")).toEqual([]);
    expect(searchSites(rows, "1 nowhere lane zzz")).toEqual([]);
    expect(searchSites(rows, "ab")).toEqual([]);
  });
  it("returns at most eight matches for a broad search", () => {
    expect(searchSites(rows, "main st").length).toBeLessThanOrEqual(8);
  });
});

describe("what a listing means", () => {
  it("an office over 35,000 sq ft outside Montgomery is likely covered, with Table 1's office limits", () => {
    const s = find((r) => r[0] === "87F49HMP+H2W-9-18-10-19");
    const c = checkSite(s);
    expect(c).toMatchObject({ verdict: "covered", type: "Office", limits: [0.22, 0.11], flags: [] });
    expect(resultOf(s, v).head.mark).toBe(v.resCoveredMark);
  });
  it("a K-12 school is excluded by law", () => {
    const s = find((r) => r[5] === "K-12 School");
    expect(checkSite(s)).toMatchObject({ verdict: "excluded", exclusion: "school" });
    expect(resultOf(s, v).checks[1].text).toBe(v["excl.school"]);
  });
  it("a hospital is excluded since HB 49; a college is not", () => {
    expect(checkSite(find((r) => r[5] === "Hospital (General Medical & Surgical)" && r[4] !== "031"))).toMatchObject({ verdict: "excluded", exclusion: "hospital" });
    expect(checkSite({ ...find((r) => r[5] === "Office"), use: "College/University", fips: "021", sqft: 90_000 })).toMatchObject({ verdict: "covered", limits: [2.43, 1.21] });
  });
  it("a Montgomery County building goes to the county's program, even when its use is excluded", () => {
    const s = find((r) => r[4] === "031" && r[5] === "Office");
    expect(checkSite(s).verdict).toBe("montgomery");
    expect(checkSite({ ...s, use: "K-12 School" }).verdict).toBe("montgomery");
    expect(resultOf(s, v).checks[2].title).toBe(v.chkCountyIn);
  });
  it("flags an impossible floor area instead of trusting it, and gives no size bar", () => {
    const s = find((r) => (r[6] ?? 0) > 10_000_000);
    const r = resultOf(s, v);
    expect(r.check.flags).toContain("implausibleSize");
    expect(r.flag).not.toBeNull();
    expect(r.sizeShare).toBeNull();
  });
  it("says so when the state lists no use", () => {
    const s = find((r) => r[5] === "Unknown");
    expect(checkSite(s)).toMatchObject({ verdict: "unknown" });
    expect(checkSite(s).flags).toContain("unknownUse");
    expect(resultOf(s, v).head.mark).toBe(v.resUnknownMark);
    expect(resultOf(s, v).checks[1].title).toBe(v.chkUseUnknown);
  });
  it("a building listed under 35,000 sq ft is not called covered", () => {
    const s = find((r) => (r[6] ?? 0) > 0 && (r[6] ?? 0) < 35_000 && r[4] !== "031" && r[5] === "Office");
    expect(checkSite(s).verdict).toBe("small");
  });
  it("restaurants and parking report but have no limit", () => {
    expect(LIMITS.Restaurant).toBeNull();
    expect(tableType("Parking")).toBe("Parking");
    expect(tableType("Hospital (General Medical & Surgical)")).toBe("Hospital (General Medical and Surgical)");
  });
});

describe("the deadlines' lead for each answer", () => {
  const lead = (s: ReturnType<typeof siteOf>) => limitSteps(s, checkSite(s), v).lead;
  it("names the building's own limits only when they apply and can be trusted", () => {
    expect(lead(find((r) => r[0] === "87F49HMP+H2W-9-18-10-19"))).toBe(fill(v.dueLead, { use: "Office" }));
    expect(lead(find((r) => r[5] === "K-12 School" && r[4] !== "031"))).toBe(v.dueLeadExcluded);
    expect(lead(find((r) => r[4] === "031"))).toBe(v.dueLeadMont);
    expect(lead(find((r) => r[5] === "College/University" && (r[6] ?? 0) > 10_000_000))).toBe(v.dueLeadNoSize);
    expect(lead(find((r) => r[5] === "Restaurant" && r[4] !== "031" && (r[6] ?? 0) >= 35_000))).toBe(fill(v.dueLeadExempt, { use: "Restaurant" }));
    expect(lead(find((r) => r[5] === "Unknown" && r[4] !== "031"))).toBe(v.dueLeadNoLimit);
  });
});

describe("limits and fees", () => {
  it("sizes the limit to the floor area: office 65,000 sq ft is 14.3 t in 2030 and 7.15 t in 2035", () => {
    expect(allowedTons(0.22, 65_000)).toBeCloseTo(14.3, 6);
    expect(allowedTons(0.11, 65_000)).toBeCloseTo(7.15, 6);
  });
  it("charges $230 a ton in 2030, $4 more each year, $270 in 2040", () => {
    expect([feeRate(2030), feeRate(2035), feeRate(2040)]).toEqual([230, 250, 270]);
  });
  it("matches the board: 40 t a year from a 65,000 sq ft office is $5,911 in 2030, $8,212 in 2035, $10,800 in 2040", () => {
    const years = feeSchedule([0.22, 0.11], 65_000, 40);
    const at = (y: number) => years.find((x) => x.year === y)!.fee;
    expect([at(2030), at(2035), at(2040)]).toEqual([5911, 8212, 10_800]);
  });
  it("charges nothing while emissions stay under the limit, and an all-electric building pays nothing until 2040's zero limit too", () => {
    expect(feeSchedule([0.22, 0.11], 65_000, 10).find((y) => y.year === 2030)!.fee).toBe(0);
    expect(feeSchedule([0.22, 0.11], 65_000, 0).every((y) => y.fee === 0)).toBe(true);
  });
});

describe("program status by date", () => {
  const grant = PROGRAMS.find((p) => p.id === "grant")!;
  const empower = PROGRAMS.find((p) => p.id === "empower")!;
  it("the MEA grant is closing before 3 PM Eastern on December 9, 2026 and closed after", () => {
    expect(programState(grant, Date.parse("2026-12-01T12:00:00-05:00"))).toBe("closing");
    expect(programState(grant, Date.parse("2026-12-09T14:59:00-05:00"))).toBe("closing");
    expect(programState(grant, Date.parse("2026-12-09T15:01:00-05:00"))).toBe("closed");
    expect(statusOf(grant, Date.parse("2026-12-10T09:00:00-05:00"), v).label).toBe("Closed Dec 9, 2026");
  });
  it("the EmPOWER cycle ends after December 31, 2026; technical help is not launched", () => {
    expect(programState(empower, Date.parse("2026-12-31T12:00:00-05:00"))).toBe("closing");
    expect(programState(empower, Date.parse("2027-01-01T08:00:00-05:00"))).toBe("closed");
    expect(programState(PROGRAMS.find((p) => p.id === "assist")!, Date.now())).toBe("notLaunched");
  });
});

describe("the page", () => {
  it("names the tool in the h1 and shows the example building, its limits and its fees", async () => {
    const html = await renderTool(doc);
    const text = textOf(html);
    expect(html).toMatch(/<h1[^>]*><mark>BEPS Covered Building Check:<\/mark> is your Maryland building covered/);
    expect(text).toContain("7211 Bank Ct, Frederick 21703");
    expect(text).toContain("87F49HMP+H2W-9-18-10-19");
    expect(text).toContain("Stay under 0.22 kg CO2e per sq ft");
    expect(text).toContain("14.3 metric tons a year");
    expect(text).toContain("$5,911");
    expect(text).toContain("$8,212");
    expect(text).toContain("$10,800");
    expect(text).toContain("Frederick County takes part through the Maryland Clean Energy Center.");
    expect(text).toContain("List of Buildings search in MDE's BEPS portal");
    expect(text).not.toContain("BEPS Help");
  });
  it("drops the old map's wrong claims", async () => {
    const text = textOf(await renderTool(doc));
    expect(text).not.toMatch(/16,243 buildings on the state's list/);
    expect(text).not.toMatch(/hospitals can apply/i);
    expect(text).not.toMatch(/most types/);
  });
});
