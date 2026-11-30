import { describe, expect, it } from "vitest";
import { copy, pick, tradeKey, type ToolPage } from "../../../src/lib/tools/content";
import { countyPayload, type CountyZip } from "../../../src/lib/tools/county";
import { counties, countyByFips, industries, sources, zipsInCounty } from "../../../src/lib/tools/data";
import { formatMoney, formatNumber, formatPercent, shareOf } from "../../../src/lib/tools/format";
import {
  REPORT_KEYS, REPORT_TOKENS, builtBefore, byHomes, reportView, salesFrom, total,
  type Places, type ReportCopy,
} from "../../../src/lib/tools/zip-demand-report/report";
import { MIN_QUOTED_SALES, firmsFor, formatIncome, ownerShare, pre1980Share } from "../../../src/lib/tools/measures";
import { fixture, renderTool, textOf } from "../harness";

const SLUG = "zip-demand-report";
const doc = () => fixture(SLUG);
const NAICS = Object.keys(industries);
const reportCopy = (d: ToolPage = doc()): ReportCopy => {
  const keys = [...REPORT_KEYS, ...NAICS.map(tradeKey)];
  const t = copy(d, keys, { tokens: REPORT_TOKENS }) as Record<string, string>;
  return { ...pick(t, REPORT_KEYS), trades: Object.fromEntries(NAICS.map((n) => [n, t[tradeKey(n)]])) } as ReportCopy;
};
const places: Places = Object.fromEntries(counties.map((c) => [c.fips, { name: c.name, jurs: c.jurs }]));
const words = (k: string) => doc().copy.find((c) => c.key === k)!.value;
const withCopy = (key: string, value: string | null): ToolPage => {
  const d = doc();
  return { ...d, copy: value === null ? d.copy.filter((c) => c.key !== key) : d.copy.map((c) => (c.key === key ? { ...c, value } : c)) };
};

const FRED = "021";
const YEAR = builtBefore(sources.homes.note ?? "").year;
const fred = () => countyByFips(FRED)!;
const ROOF = "238160";
const PLUMB = "238220";

describe("rules", () => {
  it("shares: pre-1980 of homes with a year built, owners of occupied homes; null when the whole is zero or missing", () => {
    const h = fred().homes!;
    expect(pre1980Share(h)).toBe(shareOf(h.pre1980, h.builtTotal));
    expect(ownerShare(h)).toBe(shareOf(h.owner, h.occupied));
    expect(pre1980Share(null)).toBeNull();
    expect(ownerShare({ ...h, occupied: 0 })).toBeNull();
    expect(ownerShare({ ...h, owner: null })).toBeNull();
  });

  it("firms: a number, none published (no entry), or missing (published as null)", () => {
    expect(firmsFor({ [ROOF]: 5 }, ROOF)).toEqual({ n: 5, none: false });
    expect(firmsFor({}, ROOF)).toEqual({ n: null, none: true });
    expect(firmsFor(null, ROOF)).toEqual({ n: null, none: true });
    expect(firmsFor({ [ROOF]: null }, ROOF)).toEqual({ n: null, none: false });
    expect(firmsFor({ [ROOF]: 0 }, ROOF)).toEqual({ n: 0, none: false });
  });

  it("income: exact when the Census Bureau publishes it, the copy's open-ended words when it is capped", () => {
    const h = fred().homes!;
    const w = { top: "{amount} or more", bottom: "{amount} or less" };
    expect(formatIncome(h, w)).toBe(formatMoney(h.income));
    expect(formatIncome({ ...h, income: 250000, incomeCapped: true }, w)).toBe("$250,000 or more");
    expect(formatIncome({ ...h, income: 2500, incomeFloored: true }, w)).toBe("$2,500 or less");
    // Without the words a capped median is never printed as an exact figure.
    expect(formatIncome({ ...h, income: 250000, incomeCapped: true })).toBeNull();
    expect(formatIncome({ ...h, income: null })).toBeNull();
  });

  it("sorts by homes, most first, unknown last, ties by ZIP", () => {
    const z = (zip: string, units: number | null) => ({ zip, homes: units === null ? null : ({ units } as any) });
    expect(byHomes([z("3", 10), z("1", null), z("2", 50), z("0", 10)]).map((r) => r.zip)).toEqual(["2", "0", "3", "1"]);
  });

  it("totals only known values", () => {
    expect(total([1, null, 2, undefined])).toBe(3);
    expect(total([null, undefined])).toBeNull();
    expect(total([])).toBeNull();
  });

  it("reads the year-built cutoff from the homes source's note", () => {
    expect(builtBefore("pre1980 sums homes built in 1979 or earlier.")).toEqual({ year: "1980", last: "1979" });
    expect(builtBefore(sources.homes.note ?? "")).toEqual({ year: "1980", last: "1979" });
    expect(() => builtBefore("no cutoff")).toThrow(/names no year-built cutoff/);
  });

  it("reads the sales period's start from the source", () => {
    expect(salesFrom(sources.sales.period)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(sources.sales.period).toContain(salesFrom(sources.sales.period));
    expect(() => salesFrom("Transfers lately")).toThrow(/names no start date/);
  });
});

describe("Frederick County report", () => {
  const view = (naics = PLUMB) => reportView(countyPayload(FRED), naics, reportCopy(), places, YEAR);
  const stat = (v: ReturnType<typeof view>, key: string) => v.stats.find((s) => s.key === key)!.value;

  it("county figures come from data.ts", () => {
    const c = fred();
    const v = view();
    expect(v.title).toBe("Frederick County, ZIP by ZIP");
    expect(v.eyebrow).toBe(`Demand report: ${words(tradeKey(PLUMB))}`);
    expect(stat(v, "homes")).toBe(formatNumber(c.homes!.units));
    expect(stat(v, "pre1980")).toBe(formatPercent(shareOf(c.homes!.pre1980, c.homes!.builtTotal)));
    expect(stat(v, "owner")).toBe(formatPercent(shareOf(c.homes!.owner, c.homes!.occupied)));
    expect(stat(v, "income")).toBe(formatMoney(c.homes!.income));
    expect(c.homes!.incomeCapped).toBe(false);
    expect(stat(v, "firms")).toBe(formatNumber(c.firms[PLUMB]));
    expect(v.stats.find((s) => s.key === "firms")!.label).toBe(`${words(tradeKey(PLUMB))} based in the county`);
    expect(v.colFirms).toBe(words(tradeKey(PLUMB)));
  });

  it("lists every ZIP mostly in the county, most homes first, with the caption's count and homes", () => {
    const v = view();
    const inCounty = zipsInCounty(FRED);
    expect(v.rows.map((r) => r.zip).sort()).toEqual(inCounty.map((z) => z.zip).sort());
    const units = v.rows.map((r) => Number(r.homes!.replace(/,/g, "")));
    expect(units).toEqual([...units].sort((a, b) => b - a));
    const sum = inCounty.reduce((s, z) => s + (z.homes?.units ?? 0), 0);
    expect(v.caption).toBe(`${inCounty.length} ZIP areas lie mostly in Frederick County, with ${formatNumber(sum)} homes between them. Most homes first.`);
    expect(v.empty).toBeNull();
  });

  it("each row traces to data.ts", () => {
    const v = view();
    for (const z of zipsInCounty(FRED)) {
      const r = v.rows.find((x) => x.zip === z.zip)!;
      expect(r.homes).toBe(formatNumber(z.homes?.units));
      expect(r.pre1980).toBe(formatPercent(shareOf(z.homes?.pre1980, z.homes?.builtTotal)));
      expect(r.owner).toBe(formatPercent(shareOf(z.homes?.owner, z.homes?.occupied)));
      expect(r.income).toBe(z.homes?.incomeCapped ? `${formatMoney(z.homes.income)} or more` : formatMoney(z.homes?.income));
      const quoted = !!z.sales && z.sales.sales >= MIN_QUOTED_SALES;
      expect(r.sale).toBe(quoted ? formatMoney(z.sales?.median) : null);
      expect(r.saleCount).toBe(!z.sales ? null : quoted ? `From the latest recorded sale of each of ${formatNumber(z.sales.sales)} homes` : `Too few sales to quote (fewer than ${MIN_QUOTED_SALES})`);
      expect(r.firms).toBe(formatNumber(z.firms[PLUMB]));
      expect(r.firmsNone).toBe(z.firms[PLUMB] === undefined);
      expect(r.mostlyIn).toBeNull();
      const share = shareOf(z.homes?.pre1980, z.homes?.builtTotal);
      expect(r.pre1980Width).toBeCloseTo(share === null ? 0 : share / 100);
    }
  });

  it("never quotes a median sale price behind fewer than MIN_QUOTED_SALES sales", () => {
    const few = zipsInCounty(FRED).filter((z) => z.sales && z.sales.sales < MIN_QUOTED_SALES);
    expect(few.length).toBeGreaterThan(0);
    const v = view();
    for (const z of few) {
      const r = v.rows.find((x) => x.zip === z.zip)!;
      expect([r.sale, r.saleWhere]).toEqual([null, null]);
      expect(r.saleCount).toBe(`Too few sales to quote (fewer than ${MIN_QUOTED_SALES})`);
    }
  });

  it("prints a top-coded median income as '$250,000 or more', never as an exact $250,000", () => {
    const capped = zipsInCounty("031").filter((z) => z.homes?.incomeCapped);
    expect(capped.length).toBeGreaterThan(0);
    const v = reportView(countyPayload("031"), PLUMB, reportCopy(), places, YEAR);
    for (const z of capped) expect(v.rows.find((r) => r.zip === z.zip)!.income).toBe("$250,000 or more");
  });

  it("names the county that recorded most of a ZIP's sales when it is not the ZIP's own", () => {
    const v = view();
    const odd = zipsInCounty(FRED).filter((z) => z.sales && z.sales.sales >= MIN_QUOTED_SALES && z.sales.jurs !== fred().jurs);
    expect(odd.length).toBeGreaterThan(0);
    for (const z of odd) {
      const where = counties.find((c) => c.jurs === z.sales!.jurs)!.name;
      expect(v.rows.find((r) => r.zip === z.zip)!.saleWhere).toBe(`Most sales recorded in ${where}`);
    }
    for (const r of v.rows.filter((r) => !odd.some((z) => z.zip === r.zip))) expect(r.saleWhere).toBeNull();
  });

  it("lists ZIPs mostly in a neighbor separately, naming that county", () => {
    const v = view();
    const partial = countyPayload(FRED).zips.filter((z) => z.partial);
    expect(partial.length).toBeGreaterThan(0);
    expect(v.partial.map((r) => r.zip).sort()).toEqual(partial.map((z) => z.zip).sort());
    for (const z of partial) expect(v.partial.find((r) => r.zip === z.zip)!.mostlyIn).toBe(`Mostly in ${places[z.county].name}`);
    expect(v.rows.some((r) => partial.some((z) => z.zip === r.zip))).toBe(false);
    expect(v.partialTitle).toBe("Mostly in a neighboring county, but reaching into Frederick County");
  });

  it("switching trade changes only the firm figures", () => {
    const a = view(PLUMB);
    const b = view(ROOF);
    expect(b.rows.map((r) => r.zip)).toEqual(a.rows.map((r) => r.zip));
    expect(b.rows.map((r) => r.homes)).toEqual(a.rows.map((r) => r.homes));
    expect(b.stats.find((s) => s.key === "firms")!.value).toBe(formatNumber(fred().firms[ROOF]));
  });
});

describe("missing data", () => {
  const c = reportCopy();
  const base = countyPayload(FRED);

  it("a ZIP with no homes and no sales shows nulls, never a made-up zero share", () => {
    const empty = base.zips.find((z) => z.homes?.units === 0);
    expect(empty).toBeDefined();
    const r = reportView(base, PLUMB, c, places, YEAR).rows.find((x) => x.zip === empty!.zip)!;
    expect(r.homes).toBe("0");
    expect(r.pre1980).toBeNull();
    expect(r.owner).toBeNull();
    expect(r.income).toBeNull();
    expect(r.sale).toBeNull();
    expect(r.saleCount).toBeNull();
    expect(r.pre1980Width).toBe(0);
  });

  it("a county with no figures shows no estimate; a trade with no entry shows none listed", () => {
    const county = { ...base.county, homes: null, firms: {} };
    const v = reportView({ county, zips: base.zips }, ROOF, c, places, YEAR);
    expect(v.stats.slice(0, 4).map((s) => s.value)).toEqual([null, null, null, null]);
    expect(v.stats[4].value).toBe(c.firmsNone);
    expect(v.stats[1].label).toBe(`Built before ${YEAR}`);
  });

  it("a ZIP with no homes record sorts last and shows nulls", () => {
    const ghost: CountyZip = { zip: "00000", county: FRED, counties: [FRED], center: null, landShare: { [FRED]: 1 }, mdShare: 1, homes: null, firms: {}, sales: null, partial: false, share: 1 };
    const v = reportView({ county: base.county, zips: [...base.zips, ghost] }, ROOF, c, places, YEAR);
    const last = v.rows.at(-1)!;
    expect(last.zip).toBe("00000");
    expect([last.homes, last.pre1980, last.owner, last.income, last.sale, last.firms]).toEqual([null, null, null, null, null, null]);
    expect(last.firmsNone).toBe(true);
  });

  it("no ZIPs: the empty message and no caption", () => {
    const v = reportView({ county: base.county, zips: [] }, ROOF, c, places, YEAR);
    expect(v.rows).toEqual([]);
    expect(v.caption).toBeNull();
    expect(v.empty).toBe("No ZIP area lies mostly in Frederick County.");
    expect(v.partial).toEqual([]);
  });

  it("an unknown trade fails loudly", () => {
    expect(() => reportView(base, "999999", c, places, YEAR)).toThrow(/no trade name/);
  });
});

describe("render", () => {
  it("renders the controls, report and notes from the CMS document", async () => {
    const html = await renderTool(SLUG);
    const text = textOf(html);
    for (const k of ["formTitle", "pickLabel", "tradeLabel", "agencyLabel", "printButton", "colZip", "colHomes", "colOwner", "colIncome", "colSale", "notesTitle", "noteFirms", "noteZips", "sourcesLabel", ...NAICS.map(tradeKey)]) {
      expect(text, k).toContain(words(k));
    }
    for (const s of doc().sources ?? []) expect(html).toContain(s.url);
    expect(text).not.toMatch(/\{\w+\}/);
    // The income codes and the sales threshold are figures from code, filled into the notes.
    expect(text).toContain("does not publish a median above $250,000 or below $2,500; those areas show '$250,000 or more' or '$2,500 or less'.");
    expect(text).toContain(`fewer than ${MIN_QUOTED_SALES} recorded sales shows no price`);
    expect(html).toMatch(/<label for="zdr-trade"/);
    expect(html).toMatch(/<label for="zdr-agency"/);
    expect(html).toMatch(/<label for="zdr-county"/);
    expect(html).toMatch(/data-zdr-root[^>]*aria-busy="false"|aria-busy="false"[^>]*data-zdr-root/);
    // One root per tool: the script sets up [data-zdr-root], which parts must not carry.
    expect((html.match(/data-zdr-root/g) ?? []).length).toBe(1);
    expect(html).toContain('data-tool-props="zdr"');
    expect(html).toContain('data-msg-loading="Loading the report for {county}"');
    expect(html).toMatch(/<button type="button"[^>]*data-zdr-print-btn/);
  });

  it("prerenders the first county's ZIPs from data.ts, with the sales period", async () => {
    const html = await renderTool(SLUG);
    const text = textOf(html);
    const first = counties[0];
    const v = reportView(countyPayload(first.fips), NAICS[0], reportCopy(), places, YEAR);
    expect(text).toContain(v.title);
    for (const r of v.rows) expect(text).toContain(r.zip);
    for (const r of v.partial) expect(text).toContain(r.mostlyIn!);
    expect(text).toContain(String(v.stats[0].value));
    expect(text).toMatch(/recorded since [A-Z][a-z]+ \d{1,2}, \d{4}/);
    expect(text).toContain(`Built before ${YEAR}`);
    expect(text).toContain(`share of all homes built in ${builtBefore(sources.homes.note ?? "").last} or earlier`);
    expect(text).not.toMatch(/\{\w+\}/);
    expect((html.match(/<tr>/g) ?? []).length).toBe(1 + v.rows.length + 1 + v.partial.length);
  });

  it("fails the build for missing copy, a trade without a name, or a stray token", async () => {
    await expect(renderTool(withCopy("colSale", null))).rejects.toThrow(/missing copy: colSale/);
    await expect(renderTool(withCopy(tradeKey(ROOF), null))).rejects.toThrow(new RegExp(`missing copy: ${tradeKey(ROOF)}`));
    await expect(renderTool(withCopy("caption", "{count} in {state}"))).rejects.toThrow(/"caption" uses \{state\}/);
    await expect(renderTool(withCopy("colHomes", "Homes {year}"))).rejects.toThrow(/"colHomes" uses \{year\}; it may use no tokens/);
  });

  it("keeps route copy free of tokens and the hero mark inside the title", () => {
    expect(words("heroTitle")).toContain(words("heroMark"));
    expect(() => copy(doc(), ["heroTitle", "heroLead", "heroMark", "heroEyebrow", "faqTitle"], { tokens: { heroTitle: [], heroLead: [], heroMark: [], heroEyebrow: [], faqTitle: [] } })).not.toThrow();
  });
});

describe("render states", () => {
  it("marks a county with no published firm count, so its stat is styled as words, not a figure", async () => {
    const d = doc();
    const { default: Tool } = await import("../../../src/layouts/components/tools/zip-demand-report/Tool.astro");
    const html = await renderTool(d, { component: Tool });
    const firstFirms = counties[0].firms[NAICS[0]];
    expect(/data-zdr-root[^>]*data-firms-none/.test(html)).toBe(firstFirms === undefined);
    expect(html).toMatch(/<table class="tl-table zdr-table" aria-labelledby="zdr-caption"/);
    expect(html).toMatch(/<th scope="rowgroup" colspan="7"/);
    // Counties with no published roofing count today (Census publishes three or more only).
    const none = counties.filter((c) => c.firms[ROOF] === undefined);
    expect(none.length).toBeGreaterThan(0);
    for (const c of none) {
      const v = reportView(countyPayload(c.fips), ROOF, reportCopy(), places, YEAR);
      expect(v.firmsNone).toBe(true);
      expect(v.stats[4].value).toBe(words("firmsNone"));
    }
  });
});
