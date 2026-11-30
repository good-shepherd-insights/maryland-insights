import { describe, expect, it } from "vitest";
import shapes from "../../../src/lib/pages/counties.json";
import {
  countyPanel,
  countyState,
  largestBuildings,
  placeOf,
  zipOf,
  legendTicks,
  mapCounties,
  mapViewBox,
  maxCount,
  pathBounds,
  rankCounties,
  roundDown2,
  shadeOf,
  statewide,
  typeBreakdown,
  unassignedCount,
  type PanelCopy,
} from "../../../src/lib/tools/beps-buildings/beps";
import { copy } from "../../../src/lib/tools/content";
import { countyPayload } from "../../../src/lib/tools/county";
import { bepsTotals, counties, type Beps } from "../../../src/lib/tools/data";
import { formatNumber } from "../../../src/lib/tools/format";
import { fill } from "../../../src/lib/tools/text";
import { fixture, renderTool, textOf } from "../harness";

const doc = fixture("beps-covered-buildings");
const t = copy(doc, ["countyLine", "countyEmpty", "countyMissing", "typesOther", "noAddress", "unassignedLine", "statTopNote", "mapTip", "largestCaption"]);
const panelCopy: PanelCopy = { countyLine: t.countyLine, countyEmpty: t.countyEmpty, countyMissing: t.countyMissing, typesOther: t.typesOther, noAddress: t.noAddress };
const realList = counties.map((c) => ({ fips: c.fips, name: c.name, buildings: c.beps?.buildings ?? null }));

describe("shading", () => {
  it("runs from 0 to 1 on a square-root scale", () => {
    expect(shadeOf(0, 100)).toBe(0);
    expect(shadeOf(25, 100)).toBe(0.5);
    expect(shadeOf(100, 100)).toBe(1);
    expect(shadeOf(400, 100)).toBe(1);
  });
  it("gives no shade for a missing or invalid count, and 0 when nothing has buildings", () => {
    expect(shadeOf(null, 100)).toBeNull();
    expect(shadeOf(undefined, 100)).toBeNull();
    expect(shadeOf(Number.NaN, 100)).toBeNull();
    expect(shadeOf(-3, 100)).toBeNull();
    expect(shadeOf(0, 0)).toBe(0);
  });
  it("finds the largest count, ignoring missing ones", () => {
    expect(maxCount([{ fips: "1", name: "A", buildings: null }, { fips: "2", name: "B", buildings: 7 }])).toBe(7);
    expect(maxCount([])).toBe(0);
  });
});

describe("rankCounties", () => {
  const list = [
    { fips: "001", name: "Allegany County", buildings: 10 },
    { fips: "003", name: "Anne Arundel County", buildings: 40 },
    { fips: "005", name: "Baltimore County", buildings: 10 },
    { fips: "009", name: "Calvert County", buildings: null },
    { fips: "011", name: "Caroline County", buildings: 0 },
  ];
  it("orders most first, shares ranks on ties, puts zero last among known and missing after", () => {
    const r = rankCounties(list);
    expect(r.map((c) => [c.fips, c.rank])).toEqual([["003", 1], ["001", 2], ["005", 2], ["011", 4], ["009", null]]);
    expect(r.find((c) => c.fips === "011")?.shade).toBe(0);
    expect(r.find((c) => c.fips === "009")?.shade).toBeNull();
    expect(r[0].shade).toBe(1);
  });
  it("ranks the real counties with Montgomery first and every county shaded", () => {
    const r = rankCounties(realList);
    expect(r).toHaveLength(24);
    expect(r[0].name).toBe("Montgomery County");
    expect(r[0].buildings).toBe(Math.max(...realList.map((c) => c.buildings ?? 0)));
    expect(r.every((c) => c.shade !== null && c.shade > 0 && c.shade <= 1)).toBe(true);
  });
});

describe("legend", () => {
  it("rounds ticks down to two significant figures", () => {
    expect(roundDown2(717.25)).toBe(710);
    expect(roundDown2(42)).toBe(42);
    expect(roundDown2(7)).toBe(7);
    expect(roundDown2(0)).toBe(0);
  });
  it("places 0, a quarter and the maximum where their shades fall", () => {
    expect(legendTicks(2869)).toEqual([
      { value: 0, at: 0 },
      { value: 710, at: Math.sqrt(710 / 2869) },
      { value: 2869, at: 1 },
    ]);
    expect(legendTicks(2)).toEqual([{ value: 0, at: 0 }, { value: 2, at: 1 }]);
    expect(legendTicks(0)).toEqual([{ value: 0, at: 0 }]);
  });
});

describe("map", () => {
  it("frames every county shape", () => {
    expect(pathBounds("M1 2L5 -3L4 8Z")).toEqual([1, -3, 5, 8]);
    expect(pathBounds("Z")).toBeNull();
    expect(mapViewBox([{ d: "M0 0L10 20Z" }], 2)).toBe("-2 -2 14 24");
    expect(() => mapViewBox([{ d: "" }])).toThrow(/no points/);
    const [x, y, w, h] = mapViewBox(shapes).split(" ").map(Number);
    expect(w).toBeGreaterThan(h);
    expect(x).toBeLessThanOrEqual(0);
    expect(y).toBeLessThanOrEqual(0);
  });
  it("joins every ranked county to its shape and fails on a gap", () => {
    const ranked = rankCounties(realList);
    expect(mapCounties(ranked, shapes).every((c) => c.d.startsWith("M"))).toBe(true);
    expect(() => mapCounties(ranked, shapes.slice(1))).toThrow(/without a shape \(001\)/);
    expect(() => mapCounties(ranked.slice(1), shapes)).toThrow(/shapes without a county/);
  });
});

describe("statewide", () => {
  it("matches the published total: counties plus the unassigned add up", () => {
    const s = statewide(realList, bepsTotals);
    expect(s.total).toBe(bepsTotals.total);
    expect(s.unassigned).toBe(unassignedCount(bepsTotals.unassigned));
    expect(s.inCounties + s.unassigned).toBe(bepsTotals.total);
    expect(s.top?.name).toBe("Montgomery County");
  });
  it("handles a list with no buildings", () => {
    expect(statewide([{ fips: "001", name: "A", buildings: 0 }], { total: null, unassigned: null })).toEqual({ total: null, inCounties: 0, unassigned: 0, top: null });
  });
  it("counts unassigned codes, skipping invalid values", () => {
    expect(unassignedCount({ UNKN: 3, "(blank)": 2, bad: Number.NaN as number })).toBe(5);
    expect(unassignedCount(undefined)).toBe(0);
  });
});

describe("county panel", () => {
  const beps: Beps = {
    buildings: 30,
    types: Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`Type ${String.fromCharCode(65 + i)}`, 13 - i])),
    largest: [
      { address: "1 Small St", city: "Town", zip: "21000", type: "Office", sqft: 40000 },
      { address: " ", city: null, zip: null, type: null, sqft: null },
      { address: "9 Big Rd", city: "City", zip: "21001", type: "Hotel", sqft: 900000 },
    ],
  };
  it("lists the top ten types and sums the rest", () => {
    const b = typeBreakdown(beps.types);
    expect(b.top).toHaveLength(10);
    expect(b.top[0]).toEqual({ label: "Type A", value: 13 });
    expect(b.rest).toEqual({ types: 3, buildings: 3 + 2 + 1 });
    expect(typeBreakdown({ A: 2, B: 0 })).toEqual({ top: [{ label: "A", value: 2 }], rest: null });
  });
  it("sorts the largest buildings by floor area, unknown last", () => {
    expect(largestBuildings(beps.largest).map((b) => b.sqft)).toEqual([900000, 40000, null]);
    expect(largestBuildings(null)).toEqual([]);
  });
  it("fills the county line, the other-types row and missing cells", () => {
    const p = countyPanel("Test County", beps, panelCopy);
    expect(p.state).toBe("ok");
    expect(p.line).toBe(fill(t.countyLine, { county: "Test County", count: "30" }));
    expect(p.bars).toHaveLength(11);
    expect(p.bars[10]).toEqual({ label: fill(t.typesOther, { count: "3" }), value: 6, display: "6" });
    expect(p.rows[0]).toEqual({ address: "9 Big Rd", place: "City 21001", type: "Hotel", sqft: "900,000" });
    expect(p.rows[2]).toEqual({ address: t.noAddress, place: null, type: null, sqft: null });
  });
  it("lets slashed property types wrap", () => {
    const p = countyPanel("Test County", { buildings: 1, types: { "College/University": 1 }, largest: [{ address: "1 A St", city: null, zip: null, type: "College/University", sqft: 50000 }] }, panelCopy);
    expect(p.rows[0].type).toBe("College/\u200BUniversity");
  });
  it("treats a ZIP of zeros as not listed", () => {
    expect(zipOf("00000")).toBeNull();
    expect(zipOf(" 0 ")).toBeNull();
    expect(zipOf("")).toBeNull();
    expect(zipOf("21001")).toBe("21001");
    expect(placeOf(null, "00000")).toBeNull();
    expect(placeOf("Town", "00000")).toBe("Town");
    expect(placeOf(null, "21001")).toBe("21001");
    const p = countyPanel("Test County", { buildings: 1, types: { Office: 1 }, largest: [{ address: null, city: null, zip: "00000", type: "Office", sqft: 50000 }] }, panelCopy);
    expect(p.rows[0].place).toBeNull();
  });
  it("says so for a county with zero buildings, and for one with no entry", () => {
    const zero = countyPanel("Empty County", { buildings: 0, types: {}, largest: [] }, panelCopy);
    expect(zero).toEqual({ state: "empty", line: fill(t.countyEmpty, { county: "Empty County" }), bars: [], rows: [] });
    expect(countyPanel("Nowhere County", null, panelCopy)).toEqual({ state: "missing", line: fill(t.countyMissing, { county: "Nowhere County" }), bars: [], rows: [] });
    expect(countyState({ buildings: Number.NaN, types: {}, largest: [] })).toBe("missing");
  });
  it("reads the same figures the endpoint serves", () => {
    const payload = countyPayload("027");
    const p = countyPanel(payload.county.name, payload.county.beps, panelCopy);
    expect(p.state).toBe("ok");
    expect(p.line).toContain(formatNumber(payload.county.beps!.buildings)!);
    expect(p.rows.length).toBe(Math.min(10, payload.county.beps!.largest.length));
  });
});

describe("render", () => {
  it("renders the statewide figures, the shaded map, the ranking and the first county", async () => {
    const html = await renderTool("beps-covered-buildings");
    const text = textOf(html);
    const s = statewide(realList, bepsTotals);
    expect(text).toContain(formatNumber(bepsTotals.total)!);
    expect(text).toContain(fill(t.unassignedLine, { unassigned: formatNumber(s.unassigned)!, total: formatNumber(s.total)!, inCounties: formatNumber(s.inCounties)! }));
    expect(html.match(/<path [^>]*class="beps-c[ "]/g)).toHaveLength(24);
    expect(html).toContain(fill(t.mapTip, { county: "Montgomery County", count: formatNumber(counties.find((c) => c.fips === "031")!.beps!.buildings)! }));
    expect(html).toMatch(/style="--s:1"/);
    expect(html).toContain('href="?county=031#beps-county"');
    const first = counties[0];
    expect(text).toContain(fill(t.countyLine, { county: first.name, count: formatNumber(first.beps!.buildings)! }));
    expect(text).toContain(fill(t.largestCaption, { county: first.name }));
    expect(html.match(/<tbody[^>]*data-beps-rows[^>]*>([^]*?)<\/tbody>/)![1].match(/<tr[ >]/g)).toHaveLength(10);
    expect(html).toContain('aria-busy="false"');
    expect(html).toContain('data-tool-props="beps"');
    expect(text).not.toMatch(/\{\w+\}/);
    expect(html).not.toContain("No figure published");
  });
});
