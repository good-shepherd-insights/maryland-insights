import { describe, expect, it } from "vitest";
import { copy, copyList, type ToolPage } from "../../../src/lib/tools/content";
import { countyFips, countyPayload } from "../../../src/lib/tools/county";
import { countyByFips, industries, sources, zipByCode, zipsInCounty, type Homes } from "../../../src/lib/tools/data";
import { formatMoney, formatNumber, formatPercent, shareOf } from "../../../src/lib/tools/format";
import {
  FIGURE_TOKENS,
  MIN_HOMES,
  charCount,
  draftsView,
  figuresOf,
  firstZip,
  outlineText,
  sourceMonth,
  usable,
  valuesOf,
  zipChoices,
  type FigureSource,
  type Templates,
  type ViewCopy,
} from "../../../src/lib/tools/local-post-drafts/posts";
import { limitOf, templatesOf } from "../../../src/lib/tools/local-post-drafts/templates";
import { fixture, renderTool, textOf } from "../harness";

const SLUG = "local-post-drafts";
const doc = () => fixture(SLUG);
const withCopy = (changes: Record<string, string | null>): ToolPage => {
  const d = doc();
  const kept = d.copy.filter((c) => !(c.key in changes) || changes[c.key] !== null).map((c) => (c.key in changes ? { ...c, value: changes[c.key]! } : c));
  const added = Object.entries(changes).filter(([k, v]) => v !== null && !d.copy.some((c) => c.key === k)).map(([key, value], i) => ({ _key: `x${i}`, key, value: value! }));
  return { ...d, copy: [...kept, ...added] };
};
const words = (k: string) => doc().copy.find((c) => c.key === k)!.value;
const viewCopy = (): ViewCopy => ({ ...copy(doc(), ["townFallback", "countLine", "pointLine"]), limit: limitOf(doc()) });
const source: FigureSource = { sourceName: sources.homes.name, sourceDate: sourceMonth(sources.homes.fetched) };
/** Each trade as the drafts say it: the copy key trade<NAICS code>. */
const trades = Object.keys(industries).map((code) => words(`trade${code}`));
const frederick = countyByFips("021")!;
const TOKEN = /\{\w+\}/;

const homes = (over: Partial<Homes> = {}): Homes => ({ units: 100, occupied: 90, owner: 60, income: 75000, households: 90, cellOnly: 5, builtTotal: 100, pre1980: 40, ...over });

describe("figures", () => {
  it("every figure for a Frederick ZIP traces to data.ts through the shared formatters", () => {
    const z = zipByCode("21701")!;
    const h = z.homes!;
    const c = frederick.homes!;
    expect(figuresOf(z, frederick)).toEqual({
      pre1980Share: formatPercent(shareOf(h.pre1980, h.builtTotal)),
      countyPre1980Share: formatPercent(shareOf(c.pre1980, c.builtTotal)),
      ownerShare: formatPercent(shareOf(h.owner, h.occupied)),
      homes: formatNumber(h.units),
      income: formatMoney(h.income),
    });
  });

  it("a missing estimate is null, never zero", () => {
    const f = figuresOf({ zip: "00000", homes: homes({ income: null, pre1980: null }) }, { name: "Test County", homes: null });
    expect(f.income).toBeNull();
    expect(f.pre1980Share).toBeNull();
    expect(f.countyPre1980Share).toBeNull();
    expect(f.ownerShare).toBe("67%");
  });

  it("a ZIP with no homes, or too few for a usable estimate, has no figures at all (21705, 21762)", () => {
    for (const code of ["21705", "21762"]) {
      const z = zipByCode(code)!;
      expect(z.homes!.units!).toBeLessThan(MIN_HOMES);
      const f = figuresOf(z, frederick);
      for (const k of ["pre1980Share", "ownerShare", "homes", "income"] as const) expect(f[k], code).toBeNull();
    }
    expect(figuresOf({ zip: "00000", homes: null }, frederick).homes).toBeNull();
    expect(figuresOf({ zip: "00000", homes: homes({ units: MIN_HOMES, builtTotal: MIN_HOMES }) }, frederick).homes).toBe(formatNumber(MIN_HOMES));
  });

  it("a top- or bottom-coded income is not stated as an exact figure (20854 is '$250,000 or more')", () => {
    const z = zipByCode("20854")!;
    expect(z.homes!.incomeCapped).toBe(true);
    expect(figuresOf(z, { name: "Montgomery County", homes: null }).income).toBeNull();
    expect(figuresOf({ zip: "1", homes: homes({ income: 2500, incomeFloored: true }) }, { name: "C", homes: null }).income).toBeNull();
  });

  it("a share that rounds to none or all is not stated", () => {
    const f = figuresOf({ zip: "1", homes: homes({ units: 1000, builtTotal: 1000, pre1980: 2, occupied: 660, owner: 657 }) }, { name: "C", homes: null });
    expect(f.pre1980Share).toBeNull(); // 0.2% rounds to 0%
    expect(f.ownerShare).toBeNull(); // 99.5% rounds to 100%
    expect(figuresOf({ zip: "1", homes: homes({ owner: 0 }) }, { name: "C", homes: null }).ownerShare).toBeNull();
    expect(figuresOf({ zip: "1", homes: homes({ owner: 89 }) }, { name: "C", homes: null }).ownerShare).toBe("99%");
  });
});

describe("token filling", () => {
  const tpl: Templates = {
    posts: [
      { label: "A {zip}", body: "{pre1980Share} of {homes} homes in {town}, {county}. We are {trade}. {sourceName}, {sourceDate}." },
      { label: "Income", body: "Median income {income} in {zip}." },
    ],
    outlines: [{ title: "About {town}", points: ["{ownerShare} own", "versus {countyPre1980Share}"] }],
  };
  const place = { zip: "00001", homes: homes() };
  const area = { name: "Test County", homes: homes({ pre1980: 25 }) };

  it("fills every token from the figures, the place, the trade and the source", () => {
    const v = draftsView({ place, area, trade: "roofing contractors", town: "Thurmont" }, tpl, viewCopy(), source);
    expect(v.posts[0]).toMatchObject({
      label: "A 00001",
      text: `40% of 100 homes in Thurmont, Test County. We are roofing contractors. ${source.sourceName}, ${source.sourceDate}.`,
    });
    expect(v.posts[1].text).toBe("Median income $75,000 in 00001.");
    expect(v.outlines[0]).toEqual({ title: "About Thurmont", points: ["67% own", "versus 25%"] });
  });

  it("uses the CMS fallback for a blank town, and cleans a typed one", () => {
    const blank = valuesOf({ place, area, trade: "Roofing contractors", town: "   " }, viewCopy(), source);
    expect(blank.town).toBe(words("townFallback").replace("{zip}", "00001"));
    const typed = valuesOf({ place, area, trade: "Roofing contractors", town: " New\u0007Market " }, viewCopy(), source);
    expect(typed.town).toBe("New Market");
    expect(valuesOf({ place, area, trade: "x", town: "a".repeat(80) }, viewCopy(), source).town).toHaveLength(40);
  });

  it("every industry in data.ts has its mid-sentence wording in copy", () => {
    for (const code of Object.keys(industries)) expect(words(`trade${code}`)).toMatch(/\S/);
  });

  it("counts characters, not UTF-16 units, with the CMS count wording", () => {
    expect(charCount("café \u{1F3E0}")).toBe(6);
    const v = draftsView({ place, area, trade: "x" }, { posts: [{ label: "L", body: "{homes} homes" }], outlines: [] }, viewCopy(), source);
    expect(v.posts[0].chars).toBe(9);
    expect(v.posts[0].count).toBe(words("countLine").replace("{count}", "9"));
    expect(v.posts[0].warning).toBeNull();
  });

  it("formats the outline for the clipboard", () => {
    expect(outlineText({ title: "T", points: ["a", "b"] }, words("pointLine"))).toBe(`T\n\n${words("pointLine").replace("{n}", "1").replace("{point}", "a")}\n${words("pointLine").replace("{n}", "2").replace("{point}", "b")}`);
    expect(outlineText({ title: "T", points: ["a"] }, "({n}) {point}")).toBe("T\n\n(1) a");
  });
});

describe("null skipping", () => {
  const tpl: Templates = {
    posts: [
      { label: "Age", body: "{pre1980Share} old" },
      { label: "Income", body: "{income} median" },
      { label: "Compare", body: "{pre1980Share} vs {countyPre1980Share}" },
    ],
    outlines: [
      { title: "Income {town}", points: ["{income}"] },
      { title: "Owners", points: ["{ownerShare}"] },
    ],
  };

  it("skips any template whose figure is null and keeps the rest in order", () => {
    const v = draftsView({ place: { zip: "1", homes: homes({ income: null }) }, area: { name: "C", homes: null }, trade: "x" }, tpl, viewCopy(), source);
    expect(v.posts.map((p) => p.label)).toEqual(["Age"]);
    expect(v.outlines.map((o) => o.title)).toEqual(["Owners"]);
  });

  it("a ZIP with no homes yields no drafts at all, and no outline message beside the status", () => {
    const v = draftsView({ place: zipByCode("21705")!, area: frederick, trade: "x" }, tpl, viewCopy(), source);
    expect(v).toEqual({ posts: [], outlines: [] });
  });

  it("usable() checks every text", () => {
    expect(usable(["{a}", "{b}"], { a: "1", b: null })).toBe(false);
    expect(usable(["plain"], {})).toBe(true);
  });
});

describe("the CMS templates", () => {
  const templates = templatesOf(doc());

  it("reads every post and outline template in order", () => {
    expect(templates.posts.length).toBe(doc().copy.filter((c) => /^post\d+$/.test(c.key)).length);
    expect(templates.outlines.length).toBe(doc().copy.filter((c) => /^outline\d+Title$/.test(c.key)).length);
    expect(templates.posts[0].body).toBe(words("post1"));
    expect(templates.outlines[0].points[0]).toBe(words("outline1Point1"));
  });

  it("every template fills with no leftover token for every Frederick ZIP and every trade", () => {
    const zips = zipsInCounty("021");
    expect(zips.length).toBeGreaterThan(20);
    for (const z of zips)
      for (const trade of trades) {
        const values = valuesOf({ place: z, area: frederick, trade }, viewCopy(), source);
        const v = draftsView({ place: z, area: frederick, trade }, templates, viewCopy(), source);
        // Each template is shown exactly when its figures exist, and then fully filled.
        expect(v.posts.length).toBe(templates.posts.filter((p) => usable([p.label, p.body], values)).length);
        expect(v.outlines.length).toBe(templates.outlines.filter((o) => usable([o.title, ...o.points], values)).length);
        for (const p of v.posts) {
          expect(p.text, `${z.zip} ${p.label}`).not.toMatch(TOKEN);
          expect(p.label).not.toMatch(TOKEN);
          expect(p.text).not.toMatch(/null|undefined|NaN/);
        }
        for (const o of v.outlines) for (const s of [o.title, ...o.points]) expect(s, z.zip).not.toMatch(TOKEN);
      }
  });

  it("every Frederick ZIP with enough homes gets at least one post and one outline; the rest get none", () => {
    for (const z of zipsInCounty("021")) {
      const v = draftsView({ place: z, area: frederick, trade: trades[0] }, templates, viewCopy(), source);
      if ((z.homes?.units ?? 0) >= MIN_HOMES) {
        expect(v.posts.length, z.zip).toBeGreaterThan(0);
        expect(v.outlines.length, z.zip).toBeGreaterThan(0);
      } else expect(v.posts, z.zip).toEqual([]);
    }
  });

  it("states no figure in any draft that the ZIP's own data contradicts, across all 24 counties", () => {
    for (const fips of countyFips()) {
      const p = countyPayload(fips);
      for (const z of zipChoices(p.zips)) {
        const v = draftsView({ place: z, area: p.county, trade: trades[2] }, templates, viewCopy(), source);
        for (const s of [...v.posts.map((x) => x.text), ...v.outlines.flatMap((o) => [o.title, ...o.points])]) {
          expect(s, z.zip).not.toMatch(/\{|\b(?:0|100)%|null|NaN|undefined|\$250,001/);
        }
      }
    }
  });

  it("the endpoint payload draws the same drafts as the build data", () => {
    const p = countyPayload("021");
    const z = zipChoices(p.zips).find((x) => x.zip === "21788")!;
    const fromEndpoint = draftsView({ place: z, area: p.county, trade: trades[1] }, templates, viewCopy(), source);
    const fromBuild = draftsView({ place: zipByCode("21788")!, area: frederick, trade: trades[1] }, templates, viewCopy(), source);
    expect(JSON.parse(JSON.stringify(fromEndpoint))).toEqual(fromBuild);
  });

  it("every template rests on at least one figure", () => {
    for (const t of [...templates.posts.map((p) => [p.body]), ...templates.outlines.map((o) => [o.title, ...o.points])])
      expect(t.join(" ")).toMatch(new RegExp(`\\{(${FIGURE_TOKENS.join("|")})\\}`));
  });
});

describe("pickers", () => {
  it("offers only ZIPs mostly in the county, sorted", () => {
    const p = countyPayload("021");
    const offered = zipChoices(p.zips);
    expect(offered.every((z) => !z.partial && (z.homes?.units ?? 0) >= MIN_HOMES)).toBe(true);
    expect(offered.map((z) => z.zip)).toEqual(zipsInCounty("021").filter((z) => (z.homes?.units ?? 0) >= MIN_HOMES).map((z) => z.zip).sort());
    expect(offered.some((z) => z.zip === "21705")).toBe(false); // no homes
  });
  it("every ZIP offered in every county gets at least one post", () => {
    const templates = templatesOf(doc());
    for (const fips of countyFips()) {
      const p = countyPayload(fips);
      const offered = zipChoices(p.zips);
      expect(offered.length, fips).toBeGreaterThan(0);
      for (const z of offered) expect(draftsView({ place: z, area: p.county, trade: trades[0] }, templates, viewCopy(), source).posts.length, z.zip).toBeGreaterThan(0);
    }
  });
  it("leaves out a ZIP with no Census housing row", () => {
    const dorchester = countyPayload("019").zips;
    const noHomes = { ...dorchester[0], zip: "00001", homes: null, partial: false };
    expect(zipChoices([...dorchester, noHomes]).some((z) => z.zip === "00001")).toBe(false);
  });
  it("no longer lists 19973, a Delaware ZIP area mostly outside Maryland", () => {
    expect(countyPayload("019").zips.some((z) => z.zip === "19973")).toBe(false);
  });
  it("starts on the asked ZIP, else the first with drafts", () => {
    const zs = [{ zip: "1", homes: null }, { zip: "2", homes: homes() }];
    expect(firstZip(zs, (z) => z.homes !== null)?.zip).toBe("2");
    expect(firstZip(zs, (z) => z.homes !== null, "1")?.zip).toBe("1");
    expect(firstZip([], () => true)).toBeNull();
  });
});

describe("build validation", () => {
  it("fails for a template token the code does not supply", () => {
    expect(() => templatesOf(withCopy({ post1: "{pre1980Share} in {state}" }))).toThrow(/uses \{state\}/);
  });
  it("fails for a template with no figure", () => {
    expect(() => templatesOf(withCopy({ post1: "We serve {town}." }))).toThrow(/post1 must use at least one figure token/);
  });
  it("fails for a post without a label, or a stray template key", () => {
    expect(() => templatesOf(withCopy({ post1Label: null }))).toThrow(/missing copy: post1Label/);
    expect(() => templatesOf(withCopy({ outline9Point1: "{homes}" }))).toThrow(/outline9Point1 do not belong/);
  });
  it("tips are shown as written", () => {
    expect(copyList(doc(), "tip")[0]).toBe(words("tip1"));
    expect(() => copyList(withCopy({ tip1: "In {county}" }), "tip")).toThrow(/uses \{county\}/);
  });
  it("states no post length limit unless the CMS sets one, and then checks it", () => {
    expect(limitOf(doc())).toBeUndefined();
    const d = withCopy({ postLimit: "20", limitLine: "{count} of {limit}", overLimit: "Over {limit}" });
    const limit = limitOf(d)!;
    const v = draftsView({ place: { zip: "1", homes: homes() }, area: { name: "C", homes: null }, trade: "x" }, { posts: [{ label: "L", body: "{homes} homes and a long tail of words" }], outlines: [] }, { ...viewCopy(), limit }, source);
    expect(v.posts[0].count).toBe("34 of 20");
    expect(v.posts[0].warning).toBe("Over 20");
    expect(() => limitOf(withCopy({ postLimit: "lots", limitLine: "x", overLimit: "y" }))).toThrow(/whole number/);
  });
});

describe("render", () => {
  it("renders every section from the CMS document, with prerendered drafts and no leftover tokens", async () => {
    const html = await renderTool(SLUG);
    const text = textOf(html);
    for (const k of ["formTitle", "pickLabel", "zipLabel", "tradeLabel", "townLabel", "postsTitle", "outlineTitle", "tipsTitle", "tip1", "copyPost", "copyOutline", "sourcesLabel"]) expect(text).toContain(words(k));
    expect(text).not.toMatch(TOKEN);
    expect(text).not.toContain("AI");
    expect(html).toContain('data-tool-props="lpd"');
    expect(html).toMatch(/data-lpd[^>]*aria-busy="false"/);
    for (const s of doc().sources!) expect(html).toContain(`href="${s.url}"`);
  });

  it("prerenders the first county's first ZIP with drafts, filled from data.ts", async () => {
    const html = await renderTool(SLUG);
    const text = textOf(html);
    const p = countyPayload("001");
    const templates = templatesOf(doc());
    const zips = zipChoices(p.zips);
    const view = (z: (typeof zips)[number]) => draftsView({ place: z, area: p.county, trade: trades[0] }, templates, viewCopy(), source);
    const z = firstZip(zips, (x) => view(x).posts.length > 0)!;
    const v = view(z);
    expect(v.posts.length).toBeGreaterThan(0);
    for (const post of v.posts) {
      expect(text).toContain(post.text);
      expect(text).toContain(post.count);
    }
    expect(text).toContain(v.outlines[0].title);
    expect(html).toContain(`<option value="${z.zip}" selected`);
    for (const zz of zips) expect(html).toContain(`value="${zz.zip}"`);
    for (const label of Object.values(industries)) expect(text).toContain(label);
    expect(text).toContain(trades[0]); // the drafts use the first trade's copy wording
    expect(html.match(/<li class="lpd-post"/g)?.length).toBe(v.posts.length + 1); // plus the <template> card
  });

  it("embeds the prerendered county's data so the pickers work before the fetch, and hides the empty-state boxes", async () => {
    const html = await renderTool(SLUG);
    const props = JSON.parse(/data-tool-props="lpd">([^<]*)</.exec(html)![1]);
    expect(props.seed.county.fips).toBe("001");
    expect(props.seed).toEqual(JSON.parse(JSON.stringify(countyPayload("001"))));
    expect(props.trades.map((t: { words: string }) => t.words)).toEqual(trades);
    expect(props.copy.pointLine).toBe(words("pointLine"));
    expect(html).toMatch(/data-lpd="no-posts" hidden/);
    expect(html).toMatch(/data-lpd="no-outline" hidden/);
    expect(html).toMatch(/data-lpd="retry-wrap"[^>]*hidden|hidden[^>]*data-lpd="retry-wrap"/);
    expect(html).toContain('aria-describedby="lpd-post-0 lpd-post-0-count"');
  });

  it("labels every control and keeps the status messages as templates for the script", async () => {
    const html = await renderTool(SLUG);
    for (const id of ["lpd-county", "lpd-zip", "lpd-trade", "lpd-town"]) expect(html).toContain(`for="${id}"`);
    expect(html).toContain(`data-msg-missing="${words("missing")}"`);
    expect(html).toContain(`data-msg-loading="${words("loading")}"`);
  });

  it("fails the build when required copy is missing", async () => {
    await expect(renderTool(withCopy({ copyPost: null }))).rejects.toThrow(/missing copy: copyPost/);
  });
});
