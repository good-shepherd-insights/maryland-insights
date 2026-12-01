import { describe, expect, it } from "vitest";
import { copy, copyLink, copyList, copyListKeys, type ToolPage } from "../../../src/lib/tools/content";
import { countyByFips, taxYear, type TaxRow } from "../../../src/lib/tools/data";
import { countyPayload } from "../../../src/lib/tools/county";
import { TAX_KEYS, TAX_TOKENS, addRates, formatRate, rateDigits, taxView, townLine, type TaxCopy } from "../../../src/lib/tools/annual-report-deadlines/tax";
import { fixture, renderTool, textOf } from "../harness";

const SLUG = "annual-report-deadlines";
const doc = () => fixture(SLUG);
const t = (): TaxCopy => copy(doc(), TAX_KEYS, { tokens: TAX_TOKENS }) as TaxCopy;
const withCopy = (changes: Record<string, string | null>): ToolPage => {
  const d = doc();
  const kept = d.copy.filter((c) => !(c.key in changes) || changes[c.key] !== null).map((c) => (c.key in changes ? { ...c, value: changes[c.key]! } : c));
  const added = Object.entries(changes).filter(([k, v]) => v !== null && !d.copy.some((c) => c.key === k)).map(([key, value], i) => ({ _key: `x${i}`, key, value: value! }));
  return { ...d, copy: [...kept, ...added] };
};
const county = (fips: string) => {
  const c = countyByFips(fips);
  if (!c) throw new Error(`no county ${fips}`);
  return c;
};
const stat = (view: ReturnType<typeof taxView>, key: string) => view.stats.find((s) => s.key === key)?.value;

describe("rates", () => {
  it("formats rates per $100 as SDAT prints them", () => {
    expect(formatRate(2.0385)).toBe("$2.0385");
    expect(formatRate(0)).toBe("$0.0000");
    expect(formatRate(0.95375)).toBe("$0.95375");
    expect(formatRate(null)).toBeNull();
    expect(rateDigits(1.55)).toBe(4);
  });
  it("adds rates without floating-point noise, and refuses a missing part", () => {
    expect(addRates(0.1, 0.2)).toBe(0.3);
    expect(addRates(1.7, 2.0385, 0)).toBe(3.7385);
    expect(addRates(1, null)).toBeNull();
  });
});

describe("tax view", () => {
  it("Worcester County: county and state rates from SDAT's table", () => {
    const c = county("047");
    const v = taxView(c, t(), taxYear);
    const p = c.tax!.personal;
    expect(v.title).toBe("Personal property tax in Worcester County");
    expect(v.stats.map((s) => s.key)).toEqual(["county"]);
    expect(stat(v, "county")).toBe(formatRate(p.county));
    expect(v.zeroNote).toBeNull();
    expect(v.missingNote).toBeNull();
    expect(v.townsEmpty).toBeNull();
    expect(v.towns.map((r) => r.name)).toEqual(c.towns.map((r) => r.jurisdiction));
  });

  it("a town: its own rate plus the county rate SDAT lists inside it", () => {
    const berlin = county("047").towns.find((r) => r.jurisdiction === "Berlin")!;
    const line = townLine(berlin, t());
    expect(line).toEqual({
      name: "Berlin",
      town: formatRate(berlin.personal.municipal),
      county: formatRate(berlin.personal.county),
      total: formatRate(addRates(berlin.personal.municipal, berlin.personal.county, berlin.personal.state)),
      zero: false,
    });
  });

  it("Frederick County: a county rate of 0 is shown as none, with the CMS wording, not as missing", () => {
    const c = county("021");
    expect(c.tax!.personal.county).toBe(0);
    const v = taxView(c, t(), taxYear);
    expect(stat(v, "county")).toBe("$0.0000");
    expect(v.zeroNote).toBe(`SDAT's ${taxYear} table lists a county personal property tax rate of zero for Frederick County, so the county itself charges none. A town in it may still charge its own rate.`);
    const city = v.towns.find((r) => r.name === "Frederick")!;
    const row = c.towns.find((r) => r.jurisdiction === "Frederick")!;
    expect(city.zero).toBe(false);
    expect(city.total).toBe(formatRate(addRates(row.personal.municipal, row.personal.county, row.personal.state)));
  });

  it("the zero note follows the county's own rate, not the county and state together", () => {
    const base = county("047");
    const withRates = (countyRate: number, stateRate: number) => ({ ...base, tax: { ...base.tax!, personal: { ...base.tax!.personal, county: countyRate, state: stateRate } } });
    expect(taxView(withRates(0, 0.5), t(), taxYear).zeroNote).toMatch(/rate of zero for Worcester County/);
    expect(taxView(withRates(1, 0), t(), taxYear).zeroNote).toBeNull();
  });

  it("formatRate and addRates refuse non-finite figures", () => {
    expect(formatRate(Number.NaN)).toBeNull();
    expect(formatRate(Number.POSITIVE_INFINITY)).toBeNull();
    expect(addRates(1, Number.NaN)).toBeNull();
  });

  it("a town with no rate at all reads as none", () => {
    const zero: TaxRow = { jurisdiction: "Nowhere", county: "Test County", homesteadCap: "N/A", real: { municipal: 0, county: 0, state: 0 }, personal: { municipal: 0, county: 0, state: 0 }, utility: { municipal: 0, county: 0, state: 0 } };
    expect(townLine(zero, t())).toMatchObject({ total: "None ($0.0000)", zero: true });
  });

  it("missing data: no table row shows the missing copy, never a zero", () => {
    const v = taxView({ name: "Test County", tax: null, towns: [] }, t(), taxYear);
    expect(v.stats.map((s) => s.value)).toEqual([null]);
    expect(v.missingNote).toBe(`SDAT's ${taxYear} table has no row for Test County, so no rate is shown.`);
    expect(v.zeroNote).toBeNull();
    expect(v.townsEmpty).toBe(`SDAT's ${taxYear} table lists no towns or cities with their own rates in Test County.`);
  });

  it("the endpoint payload gives the same view as the build data", () => {
    for (const fips of ["021", "047", "510"]) expect(taxView(countyPayload(fips).county, t(), taxYear)).toEqual(taxView(county(fips), t(), taxYear));
  });
});

describe("copy lists and links", () => {
  it("reads numbered lists in numeric order", () => {
    const d = withCopy({ standingStep10: "ten", standingStep2: "two" });
    const keys = copyListKeys(d, "standingStep");
    expect(keys.indexOf("standingStep2")).toBeLessThan(keys.indexOf("standingStep10"));
    expect(copyList(d, "standingStep").at(-1)).toBe("ten");
  });
  it("fails the build for an empty list, a token in a list item, or a non-https link", () => {
    expect(() => copyList(doc(), "nothingHere")).toThrow(/needs at least 1 "nothingHere<n>" item/);
    expect(() => copyList(withCopy({ standingStep1: "File by {date}" }), "standingStep")).toThrow(/uses \{date\}/);
    expect(() => copyLink(withCopy({ lookupHref: "http://example.com" }), "lookupHref")).toThrow(/must be an https URL/);
    expect(copyLink(doc(), "lookupHref")).toBe("https://egov.maryland.gov/BusinessExpress/EntitySearch");
  });
});

describe("render", () => {
  it("renders every section from the CMS document, with no standing lookup form", async () => {
    const html = await renderTool(SLUG);
    const text = textOf(html);
    const d = doc();
    const words = (k: string) => d.copy.find((c) => c.key === k)!.value;
    expect(html).toMatch(/<h1[^>]*id="ard-h"[^>]*><mark>Annual Report Deadlines:<\/mark>/);
    for (const k of ["ev2Date", "ev2", "ev6", "wygTitle", "extTitle", "extStep1", "missedTitle", "ladder4Text", "lookupTitle", "status2", "lookupButton", "extensionButton", "standingButton"]) expect(text).toContain(words(k));
    expect(html).toContain(`href="${words("lookupHref")}"`);
    expect(html).toContain(`href="${words("extensionHref")}"`);
    // The only form is the "Email me my filing dates" section; there is no standing lookup form.
    expect(html).not.toMatch(/type="search"/);
    expect(html.match(/<form/g)).toHaveLength(1);
    expect(html).toMatch(/<form[^>]*data-te-form/);
    expect(text).not.toMatch(/\{\w+\}/);
  });

  it("prerenders Frederick County's rates and towns, and embeds the copy for the script", async () => {
    const html = await renderTool(SLUG);
    const text = textOf(html);
    const first = county("021");
    expect(text).toContain("Personal property tax in Frederick County");
    expect(text).toContain(formatRate(first.tax!.personal.county)!);
    for (const town of first.towns) expect(text).toContain(town.jurisdiction);
    expect(html).toContain('data-tool-props="ard-tax"');
    expect(html).toMatch(/data-ard-tax[^>]*aria-busy="false"|aria-busy="false"[^>]*data-ard-tax/);
    expect(html).toContain('data-msg-loading="Loading the rates for {county}"');
    expect(html).toContain(`data-msg-missing="SDAT's {year} table has no row for {county}, so no rate is shown."`);
    expect(html).not.toMatch(/data-state="missing" data-ard/);
  });

  it("fails the build when required copy is missing", async () => {
    await expect(renderTool(withCopy({ lookupButton: null }))).rejects.toThrow(/missing copy: lookupButton/);
  });
});
