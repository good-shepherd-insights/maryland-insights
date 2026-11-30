import { describe, expect, it } from "vitest";
import { copy } from "../../../src/lib/tools/content";
import { countyPayload } from "../../../src/lib/tools/county";
import type { Homes } from "../../../src/lib/tools/data";
import { zips as allZips } from "../../../src/lib/tools/data";
import { formatNumber, formatPercent, shareOf } from "../../../src/lib/tools/format";
import {
  MAX_ZIPS,
  VIEW_TEMPLATES,
  checkZipList,
  countyInputs,
  distinctFact,
  listInputs,
  planView,
  rankZips,
  safePageHref,
  siteCoverage,
  sitePagesByZip,
  tierSizes,
  zipCounties,
  type PlanInput,
  type ViewCopy,
} from "../../../src/lib/tools/planner";
import { fill } from "../../../src/lib/tools/text";
import { fixture } from "../harness";

const homes = (over: Partial<Homes> = {}): Homes => ({
  units: 1000, occupied: 900, owner: 600, income: 80000, households: 900, cellOnly: 50, builtTotal: 1000, pre1980: 300, ...over,
});
const county = { fips: "021", name: "Frederick County", homes: homes({ units: 10000, occupied: 9000, owner: 6000, builtTotal: 10000, pre1980: 3000 }) };
const z = (zip: string, h: Partial<Homes> | null = {}, sales: PlanInput["sales"] = null): PlanInput => ({ zip, homes: h === null ? null : homes(h), sales, county });

describe("tierSizes", () => {
  it("splits into thirds, extra going to the earlier tiers", () => {
    expect(tierSizes(0)).toEqual({ now: 0, next: 0, later: 0 });
    expect(tierSizes(1)).toEqual({ now: 1, next: 0, later: 0 });
    expect(tierSizes(2)).toEqual({ now: 1, next: 1, later: 0 });
    expect(tierSizes(3)).toEqual({ now: 1, next: 1, later: 1 });
    expect(tierSizes(4)).toEqual({ now: 2, next: 1, later: 1 });
    expect(tierSizes(5)).toEqual({ now: 2, next: 2, later: 1 });
    expect(tierSizes(28)).toEqual({ now: 10, next: 9, later: 9 });
  });
});

describe("rankZips", () => {
  it("ranks most first by the chosen measure and assigns tiers", () => {
    const plan = rankZips([z("21701", { pre1980: 100 }), z("21702", { pre1980: 500 }), z("21703", { pre1980: 300 })], "pre1980");
    expect(plan.ranked.map((r) => [r.zip, r.rank, r.tier, r.value])).toEqual([
      ["21702", 1, "now", 500],
      ["21703", 2, "next", 300],
      ["21701", 3, "later", 100],
    ]);
    expect(rankZips([z("21701", { owner: 900 }), z("21702", { owner: 100 })], "owner").ranked[0].zip).toBe("21701");
    expect(rankZips([z("21701", { units: 50 }), z("21702", { units: 5000 })], "units").ranked[0].zip).toBe("21702");
  });

  it("breaks ties by more homes, then by the lower ZIP code, whatever the input order", () => {
    const inputs = [z("21704", { pre1980: 200, units: 800 }), z("21703", { pre1980: 200, units: 900 }), z("21702", { pre1980: 200, units: 800 })];
    const order = ["21703", "21702", "21704"];
    expect(rankZips(inputs, "pre1980").ranked.map((r) => r.zip)).toEqual(order);
    expect(rankZips([...inputs].reverse(), "pre1980").ranked.map((r) => r.zip)).toEqual(order);
  });

  it("leaves out ZIPs with no estimate or no homes, listed with their reason, and ignores repeats", () => {
    const plan = rankZips([z("21705", { pre1980: null }), z("21701"), z("21709", null), z("21703", { units: 0, pre1980: 0 }), z("21701")], "pre1980");
    expect(plan.ranked.map((r) => r.zip)).toEqual(["21701"]);
    expect(plan.excluded).toEqual([
      { zip: "21703", reason: "noHomes" },
      { zip: "21705", reason: "missing" },
      { zip: "21709", reason: "missing" },
    ]);
  });

  it("keeps a zero figure (ranked last) when the ZIP has homes", () => {
    const plan = rankZips([z("21701", { pre1980: 0 }), z("21702", { pre1980: 10 })], "pre1980");
    expect(plan.ranked.map((r) => [r.zip, r.value])).toEqual([["21702", 10], ["21701", 0]]);
  });
});

describe("distinctFact", () => {
  it("picks the share that differs most from the county", () => {
    // pre-1980: 60% vs 30% (gap 30); owner: 90% vs 67% (gap 23)
    const fact = distinctFact(z("21701", { pre1980: 600, owner: 810 }), "units");
    expect(fact).toEqual({ kind: "pre1980Share", share: 60, countyShare: 30, county: "Frederick County" });
  });
  it("skips the share the plan is ranked by", () => {
    const fact = distinctFact(z("21701", { pre1980: 600, owner: 810 }), "pre1980");
    expect(fact).toMatchObject({ kind: "ownerShare", share: 90, countyShare: 67 });
  });
  it("ignores a share within MIN_GAP points of the county's", () => {
    // owner: 70% vs 67% (gap 3) is too close; pre-1980 is the ranked measure
    expect(distinctFact(z("21701", { pre1980: 600, owner: 630 }, { median: 300000, sales: 12, jurs: "FRED" }), "pre1980")).toMatchObject({ kind: "saleMedian" });
  });
  it("falls back to the sales median, then the count of homes, when no share differs", () => {
    const same = { pre1980: 300, owner: 600 };
    expect(distinctFact(z("21701", same, { median: 412000, sales: 88, jurs: "FRED" }), "pre1980")).toEqual({ kind: "saleMedian", median: 412000, sales: 88 });
    expect(distinctFact(z("21701", same), "pre1980")).toEqual({ kind: "homes", homes: 1000 });
    expect(distinctFact(z("21701", same), "units")).toBeNull();
  });
  it("ignores shares it cannot compute", () => {
    expect(distinctFact(z("21701", { builtTotal: null, owner: 810 }), "units")).toMatchObject({ kind: "ownerShare" });
  });
});

describe("with the real data", () => {
  it("plans a county's own ZIP areas only, and every planned card has a figure from the data", () => {
    const payload = countyPayload("021");
    const inputs = countyInputs(payload);
    expect(inputs.length).toBe(payload.zips.filter((r) => !r.partial).length);
    expect(inputs.every((i) => i.county.fips === "021")).toBe(true);
    const plan = rankZips(inputs, "pre1980");
    const top = plan.ranked[0];
    const source = payload.zips.find((r) => r.zip === top.zip)!;
    expect(top.value).toBe(source.homes!.pre1980);
    expect(Math.max(...plan.ranked.map((r) => r.value))).toBe(top.value);
    expect(plan.ranked.length + plan.excluded.length).toBe(inputs.length);
  });

  it("checks typed ZIP lists against the data", () => {
    const index = zipCounties(allZips);
    expect(index["21701"]).toBe("021");
    expect(checkZipList("21701, 20850 21701", index)).toEqual({ ok: true, zips: ["20850", "21701"], counties: ["021", "031"] });
    expect(checkZipList("  ", index)).toMatchObject({ ok: false, error: "empty" });
    expect(checkZipList("2170", index)).toMatchObject({ ok: false, error: "invalid" });
    expect(checkZipList("99999 21701", index)).toEqual({ ok: false, error: "unknown", unknown: ["99999"] });
    const many = allZips.slice(0, MAX_ZIPS + 1).map((x) => x.zip).join(" ");
    expect(checkZipList(many, index)).toMatchObject({ ok: false, error: "too-many" });
  });

  it("takes each listed ZIP from its main county's payload", () => {
    const payloads = [countyPayload("031"), countyPayload("021")];
    const inputs = listInputs(["21701", "20850", "00000"], payloads);
    expect(inputs.map((i) => [i.zip, i.county.fips])).toEqual([["21701", "021"], ["20850", "031"]]);
  });
});

describe("planView", () => {
  const doc = fixture("town-page-planner");
  const keys = [...Object.keys(VIEW_TEMPLATES), "factNone"] as Array<keyof ViewCopy>;
  const c = copy(doc, keys) as ViewCopy;

  it("builds each card's words from the copy and the figures", () => {
    const plan = rankZips([z("21701", { pre1980: 600, owner: 810 }), z("21702", { pre1980: 100 }), z("21705", { pre1980: null })], "pre1980");
    const view = planView(plan, "Roofing Services", c);
    expect(view.total).toBe(2);
    const card = view.tiers[0].cards[0];
    expect(card.zip).toBe("21701");
    expect(card.label).toBe(fill(c.zipLabel, { zip: "21701" }));
    expect(card.metric).toBe(fill(c.metricPre1980, { count: "600" }));
    expect(card.note).toBe(fill(c.notePre1980, { share: "60%", homes: "1,000" }));
    expect(card.fact).toBe(fill(c.factOwnerShare, { share: "90%", countyShare: "67%", county: "Frederick County" }));
    expect(card.title).toBe(fill(c.titlePattern, { trade: "Roofing Services", zip: "21701", county: "Frederick County" }));
    expect(view.tiers[2].cards).toEqual([]);
    expect(view.notes).toEqual([fill(c.excludedMissing, { count: 1, zips: "21705" })]);
  });

  it("shows the no-fact copy when nothing sets a ZIP apart", () => {
    const view = planView(rankZips([z("21701")], "units"), "x", c);
    expect(view.tiers[0].cards[0]).toMatchObject({ fact: c.factNone, factMissing: true, note: null });
  });

  it("formats the real top ZIP's share exactly as format.ts does", () => {
    const plan = rankZips(countyInputs(countyPayload("001")), "pre1980");
    const top = plan.ranked[0];
    const card = planView(plan, "x", c).tiers[0].cards[0];
    expect(card.note).toBe(fill(c.notePre1980, { share: formatPercent(shareOf(top.homes!.pre1980, top.homes!.builtTotal))!, homes: formatNumber(top.units)! }));
  });
});

describe("site pages", () => {
  it("counts planned ZIPs with a page and keeps only web links", () => {
    const pages = sitePagesByZip({ zips: [{ zip: "21701", county: "021", pages: ["https://x.com/21701"] }, { zip: "21702", county: "021", pages: [] }] });
    expect(siteCoverage(["21701", "21702", "21703"], pages)).toEqual({ found: 1, total: 3 });
    expect(safePageHref("https://x.com/a")).toBe("https://x.com/a");
    expect(safePageHref("javascript:alert(1)")).toBeNull();
    expect(safePageHref("nope")).toBeNull();
  });
});
