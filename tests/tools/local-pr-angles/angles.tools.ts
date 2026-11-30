import { describe, expect, it } from "vitest";
import { copy, type ToolPage } from "../../../src/lib/tools/content";
import { countyPayload } from "../../../src/lib/tools/county";
import { bepsTotals, counties, countyByFips, sources, zipByCode, type Homes } from "../../../src/lib/tools/data";
import { formatDate, formatMoney, formatNumber, formatPercent, shareOf } from "../../../src/lib/tools/format";
import { tokensOf } from "../../../src/lib/tools/text";
import {
  ANGLE_IDS, ANGLE_KEYS, ANGLE_TOKENS, CONFIG_KEYS, METRICS, anglesView, bepsAngle, card, compare, findAngles, hasLeftoverTokens,
  parseConfig, parseTradeAngles, tradeKeys, zipAngles, type Angle, type AnglesSetup, type CardContext, type Trade, type ZipAngle,
} from "../../../src/lib/tools/local-pr-angles/angles";
import { fixture, renderTool, textOf } from "../harness";

const SLUG = "local-pr-angles";
const doc = () => fixture(SLUG);
const words = (k: string) => doc().copy.find((c) => c.key === k)!.value;
const angleCopy = () => copy(doc(), ANGLE_KEYS, { tokens: ANGLE_TOKENS }) as Record<string, string>;
const config = () => parseConfig(Object.fromEntries(CONFIG_KEYS.map((k) => [k, words(k)])) as any);
const trades = (): Trade[] => tradeKeys(doc().copy.map((c) => c.key)).map((t) => ({ id: t.n, label: words(t.label), angles: parseTradeAngles(t.angles, words(t.angles)) }));
const setup = (): AnglesSetup => ({
  copy: angleCopy(),
  config: config(),
  trades: trades(),
  names: Object.fromEntries(counties.map((c) => [c.fips, c.name])),
  datasets: { homes: sources.homes.name, beps: sources.beps.name },
  bepsUpdated: formatDate(bepsTotals.updated)!,
  bepsTotal: bepsTotals.total,
});
const ctx = (fips: string): CardContext => {
  const s = setup();
  return { county: countyByFips(fips)!.name, names: s.names, datasets: s.datasets, bepsUpdated: s.bepsUpdated };
};
const withCopy = (changes: Record<string, string | null>): ToolPage => {
  const d = doc();
  const kept = d.copy.filter((c) => !(c.key in changes) || changes[c.key] !== null).map((c) => (c.key in changes ? { ...c, value: changes[c.key]! } : c));
  return { ...d, copy: kept };
};
const logit = (part: number, whole: number) => {
  const p = (part + 0.5) / (whole + 1);
  return Math.log(p / (1 - p));
};
const FRED = "021";
const frederick = () => countyPayload(FRED);
const cfg = () => config();

describe("outlier math (Frederick County, 021)", () => {
  const county = countyByFips(FRED)!.homes!;

  it("compares a ZIP's shares with the county's, from data.ts", () => {
    const z = zipByCode("21770")!.homes!;
    const c = compare("owner", z, county, cfg())!;
    expect(c.zipValue).toBe(shareOf(z.owner, z.occupied));
    expect(c.countyValue).toBe(shareOf(county.owner, county.occupied));
    expect(c.gap).toBe(Math.abs(c.zipValue - c.countyValue));
    expect(c.direction).toBe("high");
    expect(c.score).toBeCloseTo(Math.abs(logit(z.owner!, z.occupied!) - logit(county.owner!, county.occupied!)), 12);
    expect(c.base).toBe(z.occupied);
    expect(c.part).toBe(z.owner);
    expect(c.countyPart).toBe(county.owner);
    expect(c.countyBase).toBe(county.occupied);
    expect(c.times).toBeCloseTo(c.zipValue / c.countyValue, 12);
  });

  it("finds a low share as a low angle", () => {
    const z = zipByCode("21774")!.homes!;
    const c = compare("pre1980", z, county, cfg())!;
    expect(c.direction).toBe("low");
    expect(c.zipValue).toBe(shareOf(z.pre1980, z.builtTotal));
    expect(c.countyValue).toBe(shareOf(county.pre1980, county.builtTotal));
    expect(c.zipValue).toBeLessThan(c.countyValue);
    expect(c.base).toBe(z.builtTotal);
  });

  it("compares median income by ratio, with the gap in percent", () => {
    const z = zipByCode("21770")!.homes!;
    const c = compare("income", z, county, cfg())!;
    expect(c.zipValue).toBe(z.income);
    expect(c.countyValue).toBe(county.income);
    expect(c.gap).toBe(Math.round(Math.abs(z.income! / county.income! - 1) * 100));
    expect(c.score).toBeCloseTo(Math.abs(Math.log(z.income! / county.income!)), 12);
    expect(c.direction).toBe("high");
    expect(c.base).toBe(z.households);
  });

  it("cellular-only households use the B28002 household count as the base", () => {
    const z = zipByCode("21788")!.homes!;
    const c = compare("cellOnly", z, county, cfg())!;
    expect(c.zipValue).toBe(shareOf(z.cellOnly, z.households));
    expect(c.part).toBe(z.cellOnly);
    expect(c.base).toBe(z.households);
  });

  it("treats a share and its complement alike (owners vs renters give the same score)", () => {
    const flip = (h: Homes): Homes => ({ ...h, owner: h.occupied! - h.owner! });
    const z = zipByCode("21770")!.homes!;
    const a = compare("owner", z, county, cfg())!;
    const b = compare("owner", flip(z), flip(county), cfg())!;
    expect(b.score).toBeCloseTo(a.score, 12);
    expect(b.direction).toBe("low");
  });

  it("ranks every angle by the size of its gap, and only ZIPs with land in the county", () => {
    const list = zipAngles(frederick(), cfg());
    expect(list.length).toBeGreaterThan(10);
    for (let i = 1; i < list.length; i++) expect(list[i - 1].score).toBeGreaterThanOrEqual(list[i].score);
    const inCounty = new Set(frederick().zips.map((z) => z.zip));
    for (const a of list) expect(inCounty.has(a.zip)).toBe(true);
    // Recomputing each angle from data.ts gives the same figures.
    for (const a of list) expect(compare(a.metric, zipByCode(a.zip)!.homes, county, cfg())).toMatchObject({ zipValue: a.zipValue, countyValue: a.countyValue, gap: a.gap, score: a.score });
  });

  it("marks a ZIP mostly in another county, and puts ZIPs mostly in this one first within a measure", () => {
    const list = zipAngles(frederick(), cfg());
    const partial = list.filter((a) => a.mainCounty !== null);
    expect(partial.length).toBeGreaterThan(0);
    for (const a of partial) expect(zipByCode(a.zip)!.county).toBe(a.mainCounty);
    const shown = findAngles(frederick(), cfg(), { bepsTotal: bepsTotals.total }).filter((a): a is ZipAngle => a.kind === "zip");
    for (const a of shown) {
      if (a.mainCounty === null) continue;
      // A partial ZIP is shown only when no first-class ZIP for the same measure was left out.
      const firstClass = list.filter((b) => b.metric === a.metric && b.mainCounty === null);
      expect(firstClass.every((b) => shown.includes(b))).toBe(true);
    }
  });

  it("shows each measure's best before any second, caps the list, and adds the BEPS county angle last", () => {
    const c = cfg();
    const shown = findAngles(frederick(), c, { bepsTotal: bepsTotals.total });
    const zipShown = shown.filter((a): a is ZipAngle => a.kind === "zip");
    expect(zipShown.length).toBeLessThanOrEqual(c.maxAngles);
    expect(shown.at(-1)!.metric).toBe("beps");
    const metricsWithAngles = new Set(zipAngles(frederick(), c).map((a) => a.metric));
    const firstRound = zipShown.slice(0, metricsWithAngles.size);
    expect(new Set(firstRound.map((a) => a.metric))).toEqual(metricsWithAngles);
    for (const m of METRICS) expect(zipShown.filter((a) => a.metric === m).length).toBeLessThanOrEqual(c.perMetric);
    // The first round runs largest gap first.
    for (let i = 1; i < firstRound.length; i++) expect(firstRound[i - 1].score).toBeGreaterThanOrEqual(firstRound[i].score);
  });

  it("puts the trade's measures first, in the trade's order", () => {
    const heating = trades().find((t) => t.angles.join() === "pre1980,beps,owner")!;
    const shown = findAngles(frederick(), cfg(), { bepsTotal: bepsTotals.total, trade: heating.angles });
    const ids = shown.map((a) => a.metric);
    expect(ids[0]).toBe("pre1980");
    const firstOther = ids.findIndex((m) => !heating.angles.includes(m as any));
    const relevant = ids.slice(0, firstOther < 0 ? ids.length : firstOther);
    expect(relevant).toContain("beps");
    expect(relevant.indexOf("beps")).toBeGreaterThan(relevant.indexOf("pre1980"));
    expect(relevant.indexOf("owner")).toBeGreaterThan(relevant.indexOf("beps"));
    const cleaning = findAngles(frederick(), cfg(), { bepsTotal: bepsTotals.total, trade: ["beps"] });
    expect(cleaning[0].metric).toBe("beps");
  });

  it("the BEPS angle uses the county's count, the statewide total and its largest named type", () => {
    const b = bepsAngle(countyByFips(FRED)!, bepsTotals.total)!;
    const beps = countyByFips(FRED)!.beps!;
    expect(b.count).toBe(beps.buildings);
    expect(b.total).toBe(bepsTotals.total);
    expect(b.share).toBe(shareOf(beps.buildings, bepsTotals.total));
    const named = Object.entries(beps.types).filter(([n]) => n !== "Unknown").sort((x, y) => y[1] - x[1]);
    expect(b.topType).toBe(named[0][0]);
    expect(b.topCount).toBe(named[0][1]);
    expect(bepsAngle({ ...countyByFips(FRED)!, beps: null }, bepsTotals.total)).toBeNull();
    expect(bepsAngle({ ...countyByFips(FRED)!, beps: { buildings: 0, types: {}, largest: [] } }, bepsTotals.total)).toBeNull();
  });
});

describe("sample guards", () => {
  const county = countyByFips(FRED)!.homes!;

  it("skips ZIPs below the CMS minimum of homes", () => {
    const c = cfg();
    const small = frederick().zips.filter((z) => z.homes && (z.homes.units ?? 0) < c.minHomes).map((z) => z.zip);
    expect(small).toContain("21714");
    const shown = new Set(zipAngles(frederick(), c).map((a) => a.zip));
    for (const z of small) expect(shown.has(z)).toBe(false);
    for (const a of zipAngles(frederick(), c)) expect(a.base).toBeGreaterThanOrEqual(c.minHomes);
    // The guard reads each measure's own base, at the threshold exactly.
    const h = zipByCode("21791")!.homes!;
    expect(compare("pre1980", h, county, { minHomes: h.builtTotal!, minGap: 0 })).not.toBeNull();
    expect(compare("pre1980", h, county, { minHomes: h.builtTotal! + 1, minGap: 0 })).toBeNull();
  });

  it("skips null estimates and empty ZIPs, never treating them as zero", () => {
    expect(zipByCode("21705")!.homes!.income).toBeNull();
    for (const m of METRICS) expect(compare(m, zipByCode("21705")!.homes, county, { minHomes: 1, minGap: 0 })).toBeNull();
    const h = zipByCode("21701")!.homes!;
    expect(compare("income", { ...h, income: null }, county, { minHomes: 1, minGap: 0 })).toBeNull();
    expect(compare("pre1980", { ...h, pre1980: null }, county, { minHomes: 1, minGap: 0 })).toBeNull();
    expect(compare("owner", h, { ...county, owner: null }, { minHomes: 1, minGap: 0 })).toBeNull();
    expect(compare("owner", null, county, { minHomes: 1, minGap: 0 })).toBeNull();
    expect(compare("owner", h, null, { minHomes: 1, minGap: 0 })).toBeNull();
  });

  it("skips gaps below the CMS minimum and gaps of zero", () => {
    const h = zipByCode("21701")!.homes!;
    const c = compare("pre1980", h, county, { minHomes: 1, minGap: 0 })!;
    expect(compare("pre1980", h, county, { minHomes: 1, minGap: c.gap })).not.toBeNull();
    expect(compare("pre1980", h, county, { minHomes: 1, minGap: c.gap + 1 })).toBeNull();
    expect(compare("owner", county, county, { minHomes: 1, minGap: 0 })).toBeNull();
    for (const a of zipAngles(frederick(), cfg())) expect(a.gap).toBeGreaterThanOrEqual(cfg().minGap);
  });

  it("a county with no estimates shows the missing state; one with no gaps the empty state", () => {
    const s = setup();
    const none = { ...frederick(), county: { ...frederick().county, homes: null, beps: null } };
    expect(anglesView(none, s, "")).toEqual({ lead: null, rest: [], state: "missing" });
    const flat = { ...frederick(), county: { ...frederick().county, beps: null }, zips: [] };
    expect(anglesView(flat, s, "")).toEqual({ lead: null, rest: [], state: "empty" });
  });
});

describe("CMS settings", () => {
  it("reads the settings as whole numbers and refuses anything else", () => {
    expect(cfg()).toEqual({ minHomes: Number(words("config.minHomes")), minGap: Number(words("config.minGap")), perMetric: Number(words("config.perMetric")), maxAngles: Number(words("config.maxAngles")) });
    const base = Object.fromEntries(CONFIG_KEYS.map((k) => [k, words(k)])) as any;
    expect(() => parseConfig({ ...base, "config.minHomes": "1,000" })).toThrow(/config.minHomes/);
    expect(() => parseConfig({ ...base, "config.maxAngles": "0" })).toThrow(/config.maxAngles/);
    expect(() => parseConfig({ ...base, "config.minGap": "five" })).toThrow(/config.minGap/);
  });
  it("reads trades in numeric order and refuses unknown angle ids", () => {
    expect(tradeKeys(["trade10Label", "trade2Label", "trade2Angles", "other"]).map((t) => t.n)).toEqual(["10", "2"].sort((a, b) => +a - +b));
    expect(parseTradeAngles("k", " pre1980 ,beps")).toEqual(["pre1980", "beps"]);
    expect(() => parseTradeAngles("trade1Angles", "pre1980, roofs")).toThrow(/trade1Angles/);
    expect(() => parseTradeAngles("k", "beps, beps")).toThrow();
    expect(() => parseTradeAngles("k", " ")).toThrow();
    for (const t of trades()) expect(t.angles.every((a) => (ANGLE_IDS as readonly string[]).includes(a))).toBe(true);
  });
});

describe("templates", () => {
  const sample = (metric: ZipAngle["metric"], direction: "high" | "low", mainCounty: string | null = null): ZipAngle => ({
    kind: "zip", metric, direction, zip: "21701", mainCounty, score: 1, zipValue: metric === "income" ? 106577 : 40, countyValue: metric === "income" ? 122002 : 30,
    gap: 10, times: 1.3, base: 1000, part: metric === "income" ? null : 400, countyPart: metric === "income" ? null : 300, countyBase: 1000,
  });

  it("every angle template fills with no leftover tokens, in both directions, partial or not", () => {
    const t = angleCopy();
    const angles: Angle[] = [
      ...METRICS.flatMap((m) => (["high", "low"] as const).flatMap((d) => [sample(m, d), sample(m, d, "013")])),
      bepsAngle(countyByFips(FRED)!, bepsTotals.total)!,
    ];
    for (const a of angles) {
      const c = card(a, t, ctx(FRED));
      for (const f of ["big", "label", "headline", "story", "pitch", "source", "copyText"] as const) {
        expect(c[f], `${c.id} ${f}`).not.toBe("");
        expect(hasLeftoverTokens(c[f]), `${c.id} ${f}: ${c[f]}`).toBe(false);
      }
    }
  });

  it("every template uses only its declared tokens, and each angle template names the ZIP", () => {
    const t = angleCopy();
    for (const k of ANGLE_KEYS) for (const tok of tokensOf(t[k])) expect(ANGLE_TOKENS[k]).toContain(tok);
    for (const k of ANGLE_KEYS.filter((k) => /^angle\.(?!beps)/.test(k) && !k.endsWith(".label"))) expect(t[k]).toContain("{zip}");
  });

  it("every county and every trade gives complete cards with the exact figures in the source line", () => {
    const s = setup();
    for (const c of counties) {
      for (const id of ["", ...s.trades.map((t) => t.id)]) {
        const v = anglesView(countyPayload(c.fips), s, id);
        expect(v.state).toBe("idle");
        for (const card of [v.lead!, ...v.rest]) for (const f of Object.values(card)) expect(hasLeftoverTokens(f), `${c.name} ${card.id}`).toBe(false);
      }
      for (const a of findAngles(countyPayload(c.fips), s.config, { bepsTotal: s.bepsTotal })) {
        const k = card(a, s.copy, ctx(c.fips));
        if (a.kind === "county") {
          expect(k.source).toContain(formatNumber(a.count)!);
          expect(k.source).toContain(sources.beps.name);
          expect(a.topType).not.toBeNull();
        } else if (a.metric === "income") {
          expect(k.source).toContain(formatMoney(a.zipValue)!);
          expect(k.source).toContain(formatMoney(a.countyValue)!);
        } else {
          for (const n of [a.part, a.base, a.countyPart, a.countyBase]) expect(k.source).toContain(formatNumber(n)!);
          expect(k.big).toBe(formatPercent(a.zipValue));
        }
      }
    }
  });

  it("each source line names an ACS table that data.ts lists for the data", () => {
    const tables = (sources.homes as { tables?: string[] }).tables!;
    const t = angleCopy();
    for (const m of METRICS) {
      const named = /table (B\d{5})/.exec(t[`source.${m}`])?.[1];
      expect(tables).toContain(named);
    }
    expect(t["source.pre1980"]).toContain("B25034");
    expect(t["source.owner"]).toContain("B25003");
    expect(t["source.cellOnly"]).toContain("B28002");
    expect(t["source.income"]).toContain("B19013");
  });

  it("the copied pitch holds the headline, pitch and source", () => {
    const a = findAngles(frederick(), cfg(), { bepsTotal: bepsTotals.total })[0];
    const c = card(a, angleCopy(), ctx(FRED));
    expect(c.copyText).toContain(c.headline);
    expect(c.copyText).toContain(c.pitch);
    expect(c.copyText).toContain(c.source);
  });

  it("the endpoint payload gives the same view as the build data", () => {
    for (const fips of ["001", FRED, "510"]) {
      const viaJson = JSON.parse(JSON.stringify(countyPayload(fips)));
      expect(anglesView(viaJson, setup(), "1")).toEqual(anglesView(countyPayload(fips), setup(), "1"));
    }
  });
});

describe("render", () => {
  it("renders the pickers, the lead angle and the list from the CMS document", async () => {
    const html = await renderTool(SLUG);
    const text = textOf(html);
    const view = anglesView(countyPayload(counties[0].fips), setup(), "");
    for (const k of ["pickTitle", "pickLabel", "tradeLabel", "tradeAny", "leadEyebrow", "copyButton", "pitchShow", "ctaText", "ctaButton", "sourcesLabel"]) expect(text).toContain(words(k));
    for (const t of trades()) expect(text).toContain(t.label);
    expect(text).toContain(view.lead!.headline);
    expect(text).toContain(view.lead!.source);
    for (const c of view.rest) expect(text).toContain(c.headline);
    expect(text).not.toMatch(/\{\w+\}/);
    expect(html).toContain('data-tool-props="lpa"');
    expect(html).toContain('aria-busy="false"');
    expect(html).toMatch(/<label for="lpa-trade"[^>]*>/);
    expect(html).toMatch(/<select id="lpa-trade"[^>]*aria-describedby="lpa-trade-hint"/);
    expect(html).toContain(`href="${words("ctaHref")}"`);
    for (const s of doc().sources!) expect(html).toContain(s.url);
    expect(html).toContain(sources.homes.urls[0]);
    expect(html).toContain(sources.beps.urls[0]);
  });

  it("fails the build for missing copy, a stray token, a bad setting, a bad trade or a bad link", async () => {
    await expect(renderTool(withCopy({ "angle.owner.low.story": null }))).rejects.toThrow(/missing copy: .*angle\.owner\.low\.story/);
    await expect(renderTool(withCopy({ "angle.owner.low.story": "{year} only" }))).rejects.toThrow(/uses \{year\}/);
    await expect(renderTool(withCopy({ leadEyebrow: "Best for {county}" }))).rejects.toThrow(/"leadEyebrow" uses \{county\}; it may use no tokens/);
    await expect(renderTool(withCopy({ "config.minHomes": "lots" }))).rejects.toThrow(/config\.minHomes/);
    await expect(renderTool(withCopy({ trade1Angles: "roofs" }))).rejects.toThrow(/trade1Angles/);
    await expect(renderTool(withCopy({ trade1Angles: null }))).rejects.toThrow(/missing copy: .*trade1Angles/);
    await expect(renderTool(withCopy({ ctaHref: "http://example.com" }))).rejects.toThrow(/ctaHref/);
  });
});
