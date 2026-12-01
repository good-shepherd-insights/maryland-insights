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
  shareText,
  siteCoverage,
  sitePagesByZip,
  tierSizes,
  zipCounties,
  isMarylandZip,
  MIN_HOMES,
  type PlanInput,
  type Ranked,
  type ViewContext,
  type ViewCopy,
} from "../../../src/lib/tools/town-page-planner/planner";
import { fill } from "../../../src/lib/tools/text";
import { fixture } from "../harness";

const homes = (over: Partial<Homes> = {}): Homes => ({
  units: 1000, occupied: 900, owner: 600, income: 80000, households: 900, cellOnly: 50, builtTotal: 1000, pre1980: 300, ...over,
});
const county = { fips: "021", jurs: "FRED", name: "Frederick County", homes: homes({ units: 10000, occupied: 9000, owner: 6000, builtTotal: 10000, pre1980: 3000 }) };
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

  it("leaves out a ZIP with none of the measured homes, so a zero never lands in Build now", () => {
    const plan = rankZips([z("21701", { pre1980: 0 }), z("21702", { pre1980: 10 })], "pre1980");
    expect(plan.ranked.map((r) => [r.zip, r.value, r.tier])).toEqual([["21702", 10, "now"]]);
    expect(plan.excluded).toEqual([{ zip: "21701", reason: "zero" }]);
  });

  it("never splits a tie across tiers", () => {
    const plan = rankZips([z("21701", { pre1980: 500 }), z("21702", { pre1980: 500 }), z("21703", { pre1980: 500 }), z("21704", { pre1980: 100 })], "pre1980");
    expect(plan.ranked.map((r) => [r.zip, r.tier])).toEqual([["21701", "now"], ["21702", "now"], ["21703", "now"], ["21704", "later"]]);
  });

  it("drops ZIPs outside Maryland, such as 19973 (Delaware) filed under Dorchester", () => {
    expect(isMarylandZip("19973")).toBe(false);
    expect(isMarylandZip("20601")).toBe(true);
    expect(isMarylandZip("21930")).toBe(true);
    expect(isMarylandZip("22001")).toBe(false);
    const plan = rankZips([z("19973"), z("21701")], "pre1980");
    expect(plan.ranked.map((r) => r.zip)).toEqual(["21701"]);
    expect(plan.excluded).toEqual([]);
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
    expect(fact).toMatchObject({ kind: "ownerShare", share: 90, countyShare: 200 / 3 });
  });
  it("ignores a share within MIN_GAP points of the county's", () => {
    // owner: 70% vs 67% (gap 3) is too close; pre-1980 is the ranked measure
    expect(distinctFact(z("21701", { pre1980: 600, owner: 630 }, { median: 300000, sales: 40, jurs: "FRED" }), "pre1980")).toMatchObject({ kind: "saleMedian" });
  });
  it("falls back to the sales median, then the count of homes, when no share differs", () => {
    const same = { pre1980: 300, owner: 600 };
    expect(distinctFact(z("21701", same, { median: 412000, sales: 88, jurs: "FRED" }), "pre1980")).toEqual({ kind: "saleMedian", median: 412000, sales: 88 });
    // Too few sales, or sales recorded in another county, are not quoted as this ZIP's.
    expect(distinctFact(z("21701", same, { median: 5000, sales: 1, jurs: "FRED" }), "owner")).toEqual({ kind: "homes", homes: 1000 });
    expect(distinctFact(z("21701", same, { median: 412000, sales: 88, jurs: "WASH" }), "owner")).toEqual({ kind: "homes", homes: 1000 });
    expect(distinctFact(z("21701", same), "owner")).toEqual({ kind: "homes", homes: 1000 });
    // Never the count of homes the card already shows (its note, or the ranked figure).
    expect(distinctFact(z("21701", same), "pre1980")).toBeNull();
    expect(distinctFact(z("21701", same), "units")).toBeNull();
  });
  it("compares unrounded shares, so a 4.6-point gap does not pass as 5", () => {
    // owner 60.6% vs 66.7% county is a 6.1 gap; 62.1% vs 66.7% is 4.6
    expect(distinctFact(z("21701", { pre1980: 300, owner: 559 }), "pre1980")).toBeNull();
  });
  it("quotes no share for a ZIP under MIN_HOMES homes", () => {
    const tiny = z("21701", { units: 14, occupied: 14, owner: 14, builtTotal: 14, pre1980: 14 });
    expect(distinctFact(tiny, "pre1980")).toBeNull();
    expect(distinctFact(tiny, "units")).toBeNull();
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
    expect(index["19973"]).toBeUndefined();
    expect(checkZipList("19973 21613", index)).toEqual({ ok: false, error: "unknown", unknown: ["19973"] });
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
  const doc = fixture("service-area-page-planner");
  const keys = [...Object.keys(VIEW_TEMPLATES), "factNone"] as Array<keyof ViewCopy>;
  const c = copy(doc, keys) as ViewCopy;
  const ctx = (trade: string): ViewContext => ({ trade, measure: "older homes", since: "January 2023" });
  const exactPct = (part: number | null | undefined, whole: number | null | undefined) => (part != null && whole ? [(100 * part) / whole] : []);
  const pre1980Exact = (r: Ranked) => exactPct(r.homes?.pre1980, r.homes?.builtTotal);
  const ownerExact = (r: Ranked) => exactPct(r.homes?.owner, r.homes?.occupied);
  const countyExact = (r: Ranked) => [...exactPct(r.county.homes?.pre1980, r.county.homes?.builtTotal), ...exactPct(r.county.homes?.owner, r.county.homes?.occupied)];

  it("builds each card's words from the copy and the figures", () => {
    const plan = rankZips([z("21701", { pre1980: 600, owner: 810 }), z("21702", { pre1980: 100 }), z("21705", { pre1980: null })], "pre1980");
    const view = planView(plan, ctx("Roofing Services"), c);
    expect(view.total).toBe(2);
    const card = view.tiers[0].cards[0];
    expect(card.zip).toBe("21701");
    expect(card.label).toBe(fill(c.zipLabel, { zip: "21701" }));
    expect(card.metric).toBe(fill(c.metricPre1980, { count: "600" }));
    expect(card.note).toBe(fill(c.notePre1980, { share: "60%", homes: "1,000" }));
    expect(card.fact).toBe(fill(c.factOwnerShare, { share: "90%", countyShare: "67%", county: "Frederick County" }));
    expect(card.title).toBe(fill(c.titlePattern, { trade: "Roofing Services", zip: "21701", county: "Frederick County", town: "Frederick County" }));
    expect(view.tiers[2].cards).toEqual([]);
    expect(view.notes).toEqual([fill(c.excludedMissingOne, { zips: "21705" })]);
    expect(view.tiers[0].count).toBe(c.tierCountOne);
  });

  it("uses the plural copy for several, and names the measure for zero figures", () => {
    const plan = rankZips([z("21701", { pre1980: 0 }), z("21702", { pre1980: 0 }), z("21703")], "pre1980");
    const view = planView(plan, ctx("x"), c);
    expect(view.notes).toEqual([fill(c.excludedZero, { count: "2", zips: "21701, 21702", measure: "older homes" })]);
  });

  it("never rounds a share up to 100% or down to 0%, and quotes no share for a tiny ZIP", () => {
    expect(shareText(99.65, c)).toBe(fill(c.shareOver, { share: "99%" }));
    expect(shareText(0.4, c)).toBe(fill(c.shareUnder, { share: "1%" }));
    expect(shareText(100, c)).toBe("100%");
    expect(shareText(0, c)).toBe("0%");
    const big = planView(rankZips([z("21701", { owner: 897, occupied: 900 })], "owner"), ctx("x"), c).tiers[0].cards[0];
    expect(big.note).toBe(fill(c.noteOwner, { share: fill(c.shareOver, { share: "99%" }) }));
    const tiny = planView(rankZips([z("21701", { units: 14, occupied: 14, owner: 14, builtTotal: 14, pre1980: 14 })], "pre1980"), ctx("x"), c).tiers[0].cards[0];
    expect(tiny.note).toBe(fill(c.noteSmall, { homes: "14", min: String(MIN_HOMES) }));
    expect(tiny.fact).not.toMatch(/%/);
  });

  it("states when the sales records start", () => {
    const view = planView(rankZips([z("21701", { pre1980: 300, owner: 600 }, { median: 412000, sales: 88, jurs: "FRED" })], "units"), ctx("x"), c);
    expect(view.tiers[0].cards[0].fact).toBe(fill(c.factSaleMedian, { median: "$412,000", sales: "88", since: "January 2023" }));
  });

  it("shows the no-fact copy when nothing sets a ZIP apart", () => {
    const view = planView(rankZips([z("21701")], "units"), ctx("x"), c);
    expect(view.tiers[0].cards[0]).toMatchObject({ fact: c.factNone, factMissing: true, note: null });
  });

  it("formats the real top ZIP's share exactly as format.ts does", () => {
    const plan = rankZips(countyInputs(countyPayload("001")), "pre1980");
    const top = plan.ranked[0];
    const card = planView(plan, ctx("x"), c).tiers[0].cards[0];
    expect(card.note).toBe(fill(c.notePre1980, { share: formatPercent(shareOf(top.homes!.pre1980, top.homes!.builtTotal))!, homes: formatNumber(top.units)! }));
  });

  it("with the real data, no card claims 0% or 100% unless it is exact, and no tiny ZIP quotes a share", () => {
    for (const fips of ["001", "019", "021", "031", "043"]) {
      for (const by of ["pre1980", "units", "owner"] as const) {
        const plan = rankZips(countyInputs(countyPayload(fips)), by);
        expect(plan.ranked.concat().map((r) => r.zip)).not.toContain("19973");
        const view = planView(plan, ctx("x"), c);
        for (const tier of view.tiers)
          for (const card of tier.cards) {
            const row = plan.ranked.find((r) => r.zip === card.zip)!;
            if (row.units < MIN_HOMES) expect(`${card.note} ${card.fact}`).not.toMatch(/%/);
            for (const m of `${card.note ?? ""} ${card.fact}`.matchAll(/(?<!over |under )\b(0|100)%/g)) {
              const exact = [pre1980Exact(row), ownerExact(row), countyExact(row)].flat();
              expect(exact, `${card.zip} ${m[0]}`).toContain(Number(m[1]));
            }
          }
      }
    }
  });
});

describe("site pages", () => {
  it("counts planned ZIPs with a page and keeps only web links", () => {
    const pages = sitePagesByZip({ zips: [{ zip: "21701", county: "021", pages: ["https://x.com/21701"] }, { zip: "21702", county: "021", pages: [] }] });
    expect(siteCoverage(["21701", "21702", "21703"], pages)).toEqual({ found: 1, total: 3 });
  });
});
