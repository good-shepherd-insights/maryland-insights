import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { APIContext } from "astro";
import { FAQ_KEYS, FAQ_TOKENS, PAGE_KEYS, PAGE_OPTIONAL_KEYS, PAGE_TOKENS, assertToolPage, copy, getToolPage, getToolPageById, getToolPagePaths, getToolPageSlugs, problemsOf, type ToolPage } from "../../src/lib/tools/content";
import { fill, safeJson, tokensOf } from "../../src/lib/tools/text";
import { formatCompact, formatDate, formatMoney, formatNumber, formatPercent, formatShare, isoDay, shareOf } from "../../src/lib/tools/format";
import { cleanText, clientIp, fail, json, limiter, readJsonBody, upstreamJson } from "../../src/lib/tools/http";
import { countyFips, countyPayload } from "../../src/lib/tools/county";
import { askedCounty, clearCountyCache, latestOnly, loadCounty, setStat, setStatus, watchCounty, watchCountyData, type CountyPayload } from "../../src/lib/tools/client";
import { keyTools, pickTool, tools } from "../../src/lib/tools/registry";
import { barRows } from "../../src/lib/tools/view";
import { counties, share, zips, zipsInCounty } from "../../src/lib/tools/data";
import { sources } from "../../src/lib/tools/sources";
import { GET, getStaticPaths } from "../../src/pages/tools/data/[fips].json";
import { CMS_DIR, fixture, renderComponent, renderTool, textOf } from "./harness";
import { ROUTES } from "../../src/lib/seo/contract.mjs";
import ToolHero from "../../src/layouts/components/tools/shared/ToolHero.astro";
import StatRow from "../../src/layouts/components/tools/shared/StatRow.astro";
import BarList from "../../src/layouts/components/tools/shared/BarList.astro";
import CountyPicker from "../../src/layouts/components/tools/shared/CountyPicker.astro";
import SourceLine from "../../src/layouts/components/tools/shared/SourceLine.astro";
import ToolStatus from "../../src/layouts/components/tools/shared/ToolStatus.astro";
import ToolProps from "../../src/layouts/components/tools/shared/ToolProps.astro";
import Demo from "./fixtures/demo/Tool.astro";

const sanity = vi.hoisted(() => ({ rows: [] as any[], docs: new Map<string, any>(), calls: 0 }));
vi.mock("../../src/lib/sanity/client", () => ({
  sanityClient: {
    fetch: async (_query: string, params: Record<string, unknown> = {}) => {
      sanity.calls += 1;
      return params.id ? sanity.docs.get(String(params.id)) ?? null : sanity.rows;
    },
  },
}));

const FIXTURES = new URL("./fixtures/", import.meta.url).pathname;
const demo = (): ToolPage => fixture("demo", FIXTURES);
const withCopy = (entries: Record<string, string>): ToolPage => ({ ...demo(), copy: Object.entries(entries).map(([key, value], i) => ({ _key: String(i), key, value })) });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("copy()", () => {
  it("returns the requested keys as a record", () => {
    const t = copy(demo(), ["heroTitle", "pickLabel"]);
    expect(t).toEqual({ heroTitle: "Test the shared pieces.", pickLabel: "County" });
  });
  it("lists every missing or empty key in one build error", () => {
    const doc = withCopy({ a: "A", blank: "   " });
    expect(() => copy(doc, ["a", "blank", "gone"])).toThrow(/toolPage "demo" \(toolPage-demo\) \(tool "demo"\):\n- missing copy: blank, gone/);
  });
  it("leaves optional keys undefined when absent", () => {
    const t = copy(withCopy({ a: "A" }), ["a"], { optional: ["maybe"] });
    expect(t.a).toBe("A");
    expect(t.maybe).toBeUndefined();
  });
  it("refuses templates that use tokens the code does not supply", () => {
    const doc = withCopy({ line: "{count} homes in {town}" });
    expect(() => copy(doc, ["line"], { tokens: { line: ["count", "county"] } })).toThrow(/"line" uses \{town\}; it may use \{count\}, \{county\}/);
    expect(copy(doc, ["line"], { tokens: { line: ["count", "town"] } }).line).toBe("{count} homes in {town}");
  });
  it("fails when tokens are declared for a key that was not requested (a misspelling)", () => {
    expect(() => copy(withCopy({ line: "x" }), ["line"], { tokens: { lnie: [] } })).toThrow(/tokens are declared for lnie/);
  });
  it("checks every route key, optional and FAQ ones included, for stray tokens", () => {
    const doc = withCopy({ heroTitle: "T", heroLead: "L", heroEyebrow: "Since {year}", faqTitle: "FAQ {x}" });
    expect(() => copy(doc, PAGE_KEYS, { optional: PAGE_OPTIONAL_KEYS, tokens: PAGE_TOKENS })).toThrow(/"heroEyebrow" uses \{year\}; it may use no tokens/);
    expect(() => copy(doc, FAQ_KEYS, { tokens: FAQ_TOKENS })).toThrow(/"faqTitle" uses \{x\}/);
    expect(FAQ_KEYS).toEqual(["faqTitle"]);
  });
});

describe("document validation", () => {
  it("accepts the fixture", () => expect(problemsOf(demo())).toEqual([]));
  it("names every problem", () => {
    const bad = { ...demo(), _type: "page", tool: "Bad Tool", copy: [{ _key: "1", key: "x", value: "a" }, { _key: "2", key: "x", value: "b" }, { _key: "3", key: "has space", value: 1 }], sources: [{ _key: "s", label: "", url: "http://x" }], faqs: [{ _key: "f", question: "Q?" }] };
    const lines = problemsOf(bad).join("\n");
    for (const part of ['_type must be "toolPage"', "must be a lowercase folder name", 'copy key "x" appears twice', 'copy[2].key "has space"', "value must be text", "sources[0].label is empty", "sources[0].url must be an https URL", 'faqs[0]._type must be "faqItem"', "faqs[0] needs a question and an answer"]) expect(lines).toContain(part);
    const keys = { ...demo(), copy: [{ _key: "a", key: "x", value: "1" }, { _key: "a", key: "y", value: "2" }, { key: "z", value: "3" }], sources: [{ label: "L", url: "https://x.gov" }], faqs: [{ _key: "f", _type: "faqItem", question: "Q", answer: "A" }, { _key: "f", _type: "faqItem", question: "Q2", answer: "A2" }] };
    expect(problemsOf(keys)).toEqual(['copy _key "a" appears twice', "copy[2]._key is missing", "sources[0]._key is missing", 'faqs _key "f" appears twice']);
    expect(() => assertToolPage(bad)).toThrow(/cannot be built/);
    expect(problemsOf(null)).toEqual(["is missing"]);
  });
});

describe("interpolation", () => {
  it("fills tokens", () => expect(fill("{count} homes in {county}, {count}", { count: "1,200", county: "Frederick County" })).toBe("1,200 homes in Frederick County, 1,200"));
  it("throws for a token without a value instead of showing braces", () => expect(() => fill("{a} and {b}", { a: 1 })).toThrow('Copy "{a} and {b}" needs {b}.'));
  it("lists tokens once", () => expect(tokensOf("{a}{b}{a} {not a token}")).toEqual(["a", "b"]));
  it("keeps embedded JSON inside its script tag", () => {
    const out = safeJson({ x: "</script><!-- & \u2028" });
    expect(out).not.toMatch(/[<>&\u2028]/);
    expect(JSON.parse(out)).toEqual({ x: "</script><!-- & \u2028" });
  });
});

describe("format", () => {
  it("numbers", () => {
    expect(formatNumber(1234567)).toBe("1,234,567");
    expect(formatNumber(1.5, 2)).toBe("1.50");
    expect(formatNumber(null)).toBeNull();
    expect(formatNumber(Number.NaN)).toBeNull();
    expect(formatCompact(1250000)).toBe("1.3M");
  });
  it("money", () => {
    expect(formatMoney(412000)).toBe("$412,000");
    expect(formatMoney(412000, { compact: true })).toBe("$412K");
    expect(formatMoney(1.06, { digits: 4 })).toBe("$1.0600");
    expect(formatMoney(undefined)).toBeNull();
  });
  it("percent and share, with the same rounding as data.ts", () => {
    expect(formatPercent(42)).toBe("42%");
    expect(formatPercent(4.25, 1)).toBe("4.3%");
    for (const [p, w] of [[1, 3], [2, 3], [0, 5], [5, 0], [null, 4], [3, null]] as const) expect(shareOf(p, w)).toBe(share(p, w));
    expect(formatShare(1, 3)).toBe("33%");
    expect(formatShare(1, 0)).toBeNull();
  });
  it("dates as calendar days, whatever the time zone", () => {
    expect(formatDate("2026-11-29")).toBe("November 29, 2026");
    expect(formatDate("2026-01-01", "short")).toBe("Jan 1, 2026");
    expect(formatDate("2026-11")).toBe("November 2026");
    expect(formatDate("2026-11-29", "month")).toBe("November 2026");
    expect(formatDate("not a date")).toBeNull();
    expect(formatDate("")).toBeNull();
    expect(isoDay("2026-11-29")).toBe("2026-11-29");
    expect(isoDay(new Date(Date.UTC(2026, 0, 2)))).toBe("2026-01-02");
  });
});

describe("county data endpoint", () => {
  const parse = async (fips: string) => JSON.parse(await (await GET({ params: { fips } } as unknown as APIContext)).text());
  it("prerenders all 24 counties", () => {
    expect(getStaticPaths().map((p) => p.params.fips)).toEqual(countyFips());
    expect(countyFips()).toHaveLength(24);
  });
  it.each([["021", "Frederick County", "FRED"], ["047", "Worcester County", "WORC"]])("%s is %s", async (fips, name, jurs) => {
    const out = await parse(fips);
    expect(out).toEqual(JSON.parse(JSON.stringify(countyPayload(fips))));
    expect(out.county).toMatchObject({ fips, name, jurs });
    expect(Object.keys(out.county).sort()).toEqual(["beps", "fips", "firms", "homes", "jurs", "name", "tax", "towns"]);
    const main = zipsInCounty(fips).map((z) => z.zip).sort();
    const touching = zips.filter((z) => z.county !== fips && z.counties.includes(fips)).map((z) => z.zip);
    expect(out.zips.map((z: any) => z.zip)).toEqual([...main, ...touching].sort());
    expect(out.zips.filter((z: any) => !z.partial).map((z: any) => z.zip)).toEqual(main);
    expect(out.zips.length).toBeGreaterThan(0);
    for (const z of out.zips) {
      expect(Object.keys(z).sort()).toEqual(["center", "counties", "county", "firms", "homes", "landShare", "mdShare", "partial", "sales", "share", "zip"]);
      expect(z.counties).toContain(fips);
      expect(z.partial).toBe(z.county !== fips);
    }
  });
  it("lists a ZIP under every county it touches, flagged partial outside its main county", () => {
    // 20714 (North Beach) is mostly in Anne Arundel (003) by land and also in Calvert (009).
    const z = zips.find((x) => x.zip === "20714");
    expect(z?.counties).toEqual(expect.arrayContaining(["003", "009"]));
    const home = countyPayload(z!.county).zips.find((x) => x.zip === "20714");
    const other = z!.counties.find((c) => c !== z!.county)!;
    expect(home?.partial).toBe(false);
    expect(countyPayload(other).zips.find((x) => x.zip === "20714")?.partial).toBe(true);
  });
  it("is compact JSON", async () => {
    const body = await (await GET({ params: { fips: "021" } } as unknown as APIContext)).text();
    expect(body).not.toMatch(/\n/);
  });
  it("refuses an unknown county", () => expect(() => countyPayload("999")).toThrow("No Maryland county has FIPS 999."));
});

describe("loadCounty", () => {
  beforeEach(() => clearCountyCache());
  it("fetches each county once and shares the result", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify(countyPayload("047")), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const [a, b] = await Promise.all([loadCounty("047"), loadCounty("047")]);
    await loadCounty("047");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((fetch.mock.calls[0] as unknown[])[0]).toBe("/tools/data/047.json");
    expect(a.county.name).toBe("Worcester County");
    expect(b).toBe(a);
  });
  it("forgets a failed load so the next try fetches again", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response("", { status: 500 })).mockResolvedValueOnce(new Response(JSON.stringify(countyPayload("021")), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    await expect(loadCounty("021")).rejects.toThrow("HTTP 500");
    expect((await loadCounty("021")).county.fips).toBe("021");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("never fetches a malformed code", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(loadCounty("../x")).rejects.toThrow("Not a county FIPS code");
    expect(fetch).not.toHaveBeenCalled();
  });
});

// Minimal stand-ins for the DOM pieces the browser helpers touch (the tools suite runs in node).
type FakeSelect = { value: string; options: Array<{ value: string; textContent: string }> };
const fakeSelect = (value: string): FakeSelect => ({ value, options: counties.map((c) => ({ value: c.fips, textContent: c.name })) });
class FakeScope extends EventTarget {
  constructor(readonly select: FakeSelect | null) {
    super();
  }
  querySelector() {
    return this.select;
  }
}
const pick = (scope: EventTarget, fips: string) => scope.dispatchEvent(new CustomEvent("tool:county", { detail: { fips } }));
const fakeStatus = (messages: Record<string, string>) => {
  const busy = { value: "", setAttribute(_: string, v: string) { this.value = v; } };
  const el = { dataset: { state: "idle", ...messages } as Record<string, string>, textContent: "", closest: () => busy };
  return { el: el as unknown as HTMLElement, busy, raw: el };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("browser helpers", () => {
  it("askedCounty reads a valid ?county= the picker offers", () => {
    const s = fakeSelect("001") as unknown as HTMLSelectElement;
    expect(askedCounty(s, "https://x.test/tools/a?county=047")).toBe("047");
    expect(askedCounty(s, "https://x.test/tools/a?county=999")).toBeNull();
    expect(askedCounty(s, "https://x.test/tools/a?county=../x")).toBeNull();
    expect(askedCounty(s, "not a url")).toBeNull();
  });
  it("watchCounty starts with a shared ?county= and never repeats a county", () => {
    vi.stubGlobal("location", { href: "https://x.test/tools/a?county=047" });
    const scope = new FakeScope(fakeSelect("001"));
    const seen: string[] = [];
    const stop = watchCounty(scope as any, (f) => seen.push(f));
    pick(scope, "047"); // CountyPicker applying the same ?county= after the tool started
    pick(scope, "021");
    pick(scope, "bad");
    stop();
    pick(scope, "003");
    expect(seen).toEqual(["047", "021"]);
  });
  it("watchCounty uses the picker's value without a shared link", () => {
    const scope = new FakeScope(fakeSelect("021"));
    const seen: string[] = [];
    watchCounty(scope as any, (f) => seen.push(f));
    expect(seen).toEqual(["021"]);
  });
  it("latestOnly drops an answer that arrives after a newer request", async () => {
    const waits = new Map<string, (v: string) => void>();
    const load = latestOnly((k: string) => new Promise<string>((r) => waits.set(k, r)));
    const first = load("a");
    const second = load("b");
    waits.get("b")!("B");
    waits.get("a")!("A");
    expect(await second).toBe("B");
    expect(await first).toBeNull();
    const failing = latestOnly(async (k: string) => { if (k === "x") throw new Error("down"); return k; });
    const stale = failing("x");
    await failing("y");
    expect(await stale).toBeNull();
    await expect(failing("x")).rejects.toThrow("down");
  });
  it("watchCountyData shows only the latest county, with loading and error states", async () => {
    const answers = new Map<string, (v: CountyPayload) => void>();
    const load = vi.fn((fips: string) => (fips === "003" ? Promise.reject(new Error("HTTP 500")) : new Promise<CountyPayload>((r) => answers.set(fips, r))));
    const scope = new FakeScope(fakeSelect("001"));
    const { el, busy, raw } = fakeStatus({ msgLoading: "Loading {county}", msgError: "Could not load {county}." });
    const shown: string[] = [];
    watchCountyData(scope as any, { onData: (d) => shown.push(d.county.fips), status: el, load });
    expect(raw.dataset.state).toBe("loading");
    expect(raw.textContent).toBe("Loading Allegany County");
    expect(busy.value).toBe("true");
    pick(scope, "047");
    answers.get("047")!(countyPayload("047"));
    await tick();
    answers.get("001")!(countyPayload("001")); // the default county answers late
    await tick();
    expect(shown).toEqual(["047"]);
    expect(raw.dataset.state).toBe("idle");
    expect(raw.textContent).toBe("");
    expect(busy.value).toBe("false");
    const errors: unknown[] = [];
    watchCountyData(new FakeScope(fakeSelect("003")) as any, { onData: () => {}, status: el, load, onError: (e) => errors.push(e) });
    await tick();
    expect(raw.dataset.state).toBe("error");
    expect(raw.textContent).toBe("Could not load Anne Arundel County.");
    expect(errors).toHaveLength(1);
  });
  it("setStatus treats a state with no copy as idle and never hides the live region", () => {
    const { el, raw } = fakeStatus({ msgEmpty: "Nothing for {county}." });
    setStatus(el, "empty", { county: "Kent County" });
    expect([raw.dataset.state, raw.textContent]).toEqual(["empty", "Nothing for Kent County."]);
    setStatus(el, "error");
    expect([raw.dataset.state, raw.textContent]).toEqual(["idle", ""]);
    expect("hidden" in raw).toBe(false);
    expect(() => setStatus(el, "empty")).toThrow(/needs \{county\}/);
  });
  it("setStat writes the value cell, or the row's missing copy", () => {
    const toggles: Array<[string, boolean]> = [];
    const dd = { textContent: "", classList: { toggle: (c: string, on: boolean) => toggles.push([c, on]) }, closest: () => ({ dataset: { missing: "No estimate" } }) };
    const selectors: string[] = [];
    const root = { querySelector: (s: string) => (selectors.push(s), dd) } as unknown as ParentNode;
    setStat(root, "units", "1,200");
    expect(dd.textContent).toBe("1,200");
    setStat(root, "units", null);
    expect(dd.textContent).toBe("No estimate");
    expect(selectors[0]).toBe('[data-stat="units"] dd.tl-v');
    expect(toggles).toEqual([["tl-none", false], ["tl-none", true]]);
  });
});

describe("http helpers", () => {
  it("limits each address per window", () => {
    const l = limiter({ max: 2, windowMs: 1000 });
    expect([l.take("a", 0), l.take("a", 10), l.take("a", 20), l.take("b", 20)]).toEqual([true, true, false, true]);
    expect(l.take("a", 1000)).toBe(true);
    l.clear();
    expect(l.take("b", 1001)).toBe(true);
  });
  it("caches only successful answers at the CDN", () => {
    expect(json(200, {}, { cache: 3600 }).headers.get("Cache-Control")).toBe("public, max-age=0, s-maxage=3600, stale-while-revalidate=3600");
    expect(json(200, {}).headers.get("Cache-Control")).toBe("no-store");
    expect(json(500, {}, { cache: 60 }).headers.get("Cache-Control")).toBe("no-store");
  });
  it("answers errors with codes only", async () => {
    const r = fail("rate-limited");
    expect(r.status).toBe(429);
    expect(await r.json()).toEqual({ error: "rate-limited" });
  });
  it("reads only small JSON object bodies", async () => {
    const req = (body: string, type = "application/json") => new Request("https://site.test/api/tool-x", { method: "POST", headers: { "Content-Type": type }, body });
    expect(await readJsonBody(req('{"a":1}'))).toEqual({ a: 1 });
    expect(await readJsonBody(req("[1]"))).toBeNull();
    expect(await readJsonBody(req("{bad"))).toBeNull();
    expect(await readJsonBody(req('{"a":1}', "text/plain"))).toBeNull();
    expect(await readJsonBody(req(JSON.stringify({ a: "x".repeat(100) }), "application/json"), 50)).toBeNull();
  });
  it("cleans external text and client addresses", () => {
    expect(cleanText("  a\u0000b  ", 10)).toBe("a b");
    expect(cleanText("abcdef", 3)).toBe("abc");
    expect(cleanText(4, 3)).toBeNull();
    expect(clientIp({ clientAddress: "10.0.0.1" })).toBe("10.0.0.1");
    expect(clientIp({ get clientAddress(): string { throw new Error("prerendered"); } })).toBe("unknown");
  });
  it("fetches upstream JSON and hides failures", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response('{"ok":1}')).mockResolvedValueOnce(new Response("secret body", { status: 403 })).mockRejectedValueOnce(new Error("down")));
    expect(await upstreamJson("t", "https://api.test/a")).toEqual({ ok: true, data: { ok: 1 } });
    expect(await upstreamJson("t", "https://api.test/a")).toEqual({ ok: false, status: 403, body: "secret body" }); // the body stays on the server, for telling error kinds apart
    expect(await upstreamJson("t", "https://api.test/a")).toEqual({ ok: false, status: 0 });
  });
});

describe("registry", () => {
  const A = () => null, B = () => null;
  it("keys tools by folder, skips shared, and loads only the tool asked for", async () => {
    const loadB = vi.fn(async () => ({ default: B }));
    const r = keyTools({ "/src/layouts/components/tools/zip-demand/Tool.astro": async () => ({ default: A }), "/src/layouts/components/tools/shared/Tool.astro": loadB, "/src/layouts/components/tools/other/Tool.astro": loadB });
    expect([...r.keys()]).toEqual(["zip-demand", "other"]);
    expect(await pickTool(r, { _id: "x", tool: "zip-demand", slug: { current: "z" } })).toBe(A);
    expect(loadB).not.toHaveBeenCalled();
  });
  it("fails the build clearly for an unknown tool", async () => {
    await expect(pickTool(keyTools({}), { _id: "toolPage-x", tool: "nope", slug: { current: "x" } })).rejects.toThrow(
      'toolPage "x" (toolPage-x) uses tool "nope", but src/layouts/components/tools/nope/Tool.astro does not exist. Known tools: none yet.',
    );
  });
  it("discovers only real tool folders", () => expect(tools.has("shared")).toBe(false));
});

describe("content queries", () => {
  // As after README load step 6: toolPage is in ROUTES. Restored afterwards so other tests see the repo as it is.
  const routes = ROUTES as Record<string, string>;
  const had = Object.hasOwn(routes, "toolPage");
  beforeAll(() => {
    routes.toolPage = "/tools/{slug}";
  });
  afterAll(() => {
    if (!had) delete routes.toolPage;
  });
  it("is empty while toolPage is not yet a route", async () => {
    if (had) return;
    delete routes.toolPage;
    sanity.rows = [{ _id: "toolPage-a", _type: "toolPage", slug: { current: "zip-demand" }, _createdAt: "2026-01-01" }];
    expect(await getToolPageSlugs()).toEqual([]);
    routes.toolPage = "/tools/{slug}";
  });
  beforeEach(() => {
    sanity.rows = [
      { _id: "toolPage-a", _type: "toolPage", slug: { current: "zip-demand" }, _createdAt: "2026-01-01" },
      { _id: "toolPage-b", _type: "toolPage", slug: { current: "zip-demand" }, _createdAt: "2026-02-01" },
      { _id: "toolPage-c", _type: "toolPage", slug: { current: "Bad Slug" }, _createdAt: "2026-01-01" },
      { _id: "svc", _type: "servicePage", slug: { current: "zip-demand" }, _createdAt: "2026-01-01" },
    ];
    sanity.docs = new Map([["toolPage-a", { ...demo(), _id: "toolPage-a", slug: { current: "zip-demand" } }]]);
  });
  it("lists each published tool address once, by the site's page rules", async () => expect(await getToolPageSlugs()).toEqual(["zip-demand"]));
  it("is empty with no tool pages", async () => {
    sanity.rows = [];
    expect(await getToolPageSlugs()).toEqual([]);
  });
  it("gives getStaticPaths the id, so each page is one query", async () => {
    expect(await getToolPagePaths()).toEqual([{ slug: "zip-demand", id: "toolPage-a" }]);
    sanity.calls = 0;
    expect((await getToolPageById("toolPage-a")).slug.current).toBe("zip-demand");
    expect(sanity.calls).toBe(1);
    await expect(getToolPageById("toolPage-gone")).rejects.toThrow('No toolPage document has the id "toolPage-gone".');
  });
  it("loads and validates the page", async () => {
    expect((await getToolPage("zip-demand"))._id).toBe("toolPage-a");
    await expect(getToolPage("missing")).rejects.toThrow('No published toolPage has the slug "missing".');
    sanity.docs.set("toolPage-a", { ...demo(), copy: "nope" });
    await expect(getToolPage("zip-demand")).rejects.toThrow("copy must be a list");
  });
});

describe("shared components", () => {
  it("ToolHero puts the gold block behind the marked words", async () => {
    const html = await renderComponent(ToolHero, { eyebrow: "Free tool", title: "Show where the demand is, ZIP by ZIP.", mark: "ZIP by ZIP.", lead: "Lead." });
    expect(html).toContain("<h1 class=\"tl-h1\">Show where the demand is, <mark>ZIP by ZIP.</mark></h1>");
    await expect(renderComponent(ToolHero, { title: "Title", mark: "absent", lead: "x" })).rejects.toThrow(/marked words "absent"/);
  });
  it("StatRow shows the missing copy for a null value", async () => {
    const html = await renderComponent(StatRow, { missing: "No estimate", items: [{ key: "a", label: "Homes", value: "1,200" }, { key: "b", label: "Owners", value: null, note: "ACS" }] });
    expect(html).toMatch(/data-stat="a"[^]*<dt>Homes<\/dt>[^]*<dd class="tl-v">1,200<\/dd>/);
    expect(html).toMatch(/data-stat="b"[^]*class="tl-v tl-none"[^]*>No estimate<\/dd>\s*<dd class="tl-note">ACS<\/dd>/);
    expect(html).not.toContain("<p");
    expect(html).toContain('data-missing="No estimate"');
  });
  it("BarList draws bars relative to the largest value", async () => {
    expect(barRows([{ label: "a", value: 50, display: "50" }, { label: "b", value: 100, display: "100" }, { label: "c", value: null, display: null }]).map((r) => r.width)).toEqual([0.5, 1, 0]);
    expect(barRows([{ label: "a", value: 0, display: "0" }]).map((r) => r.width)).toEqual([0]);
    const html = await renderComponent(BarList, { label: "Homes by ZIP", missing: "n/a", items: [{ label: "21701", value: 10, display: "10", href: "#z" }, { label: "21702", value: null, display: null }] });
    expect(html).toContain('aria-label="Homes by ZIP"');
    expect(html).toContain('style="--w:1"');
    expect(html).toContain('<a class="tl-bar-l" href="#z">21701</a>');
    expect(textOf(html)).toContain("21702 n/a");
  });
  it("CountyPicker lists all 24 counties with a labelled select", async () => {
    const html = await renderComponent(CountyPicker, { label: "Pick a county", value: "047" });
    expect(html.match(/<option /g)).toHaveLength(24);
    expect(html).toMatch(/<label for="tool-county">Pick a county<\/label>/);
    expect(html).toMatch(/<option value="047" selected>Worcester County<\/option>/);
    for (const c of counties) expect(html).toContain(`value="${c.fips}"`);
    await expect(renderComponent(CountyPicker, { label: "x", value: "999" })).rejects.toThrow(/no county has FIPS "999"/);
  });
  it("SourceLine lists the data sets used and the page's sources", async () => {
    const html = await renderComponent(SourceLine, { label: "Sources", used: ["homes", "homes", "tax"], refs: [{ _key: "r", label: "MDE BEPS", url: "https://mde.maryland.gov/x" }], fetched: "retrieved {date}" });
    expect(html.match(/<li>/g)).toHaveLength(3);
    expect(html).toContain(`href="${sources.homes.urls[0]}"`);
    expect(textOf(html)).toContain(`${sources.tax.name} retrieved ${formatDate(sources.tax.fetched)}`);
    expect(html).toContain('href="https://mde.maryland.gov/x"');
    expect(await renderComponent(SourceLine, { label: "Sources", used: [] })).not.toContain("<aside");
  });
  it("ToolStatus carries each state's copy and is never hidden from screen readers", async () => {
    const html = await renderComponent(ToolStatus, { messages: { loading: "Loading…", error: "Could not load." } });
    expect(html).toMatch(/role="status"[^>]*aria-live="polite"/);
    expect(html).toContain('data-msg-error="Could not load."');
    expect(html).toContain('data-state="idle"');
    expect(html).not.toMatch(/\shidden/);
    expect(textOf(await renderComponent(ToolStatus, { messages: { empty: "Nothing here." }, state: "empty" }))).toBe("Nothing here.");
    await expect(renderComponent(ToolStatus, { messages: {}, state: "error" })).rejects.toThrow(/no message for it/);
  });
  it("ToolProps embeds safe JSON", async () => {
    const html = await renderComponent(ToolProps, { name: "x", value: { a: "</script>" } });
    expect(html).toContain('<script type="application/json" data-tool-props="x">{"a":"\\u003c/script\\u003e"}</script>');
  });
});

describe("harness", () => {
  it("renders a tool from its fixture document", async () => {
    const text = textOf(await renderTool("demo", { component: Demo, dir: FIXTURES }));
    expect(text).toContain(`homes in Frederick County`);
    expect(text).toContain("No estimate");
    expect(text).toContain("Example official page");
  });
  it("fails when the fixture names a tool with no component", async () => {
    await expect(renderTool("demo", { dir: FIXTURES })).rejects.toThrow(/uses tool "demo", but/);
  });
});

describe("content for Sanity (src/data/tools/cms)", () => {
  const read = (f: string) => JSON.parse(readFileSync(path.join(CMS_DIR, f), "utf8"));
  const files = readdirSync(CMS_DIR).filter((f) => f.endsWith(".json"));
  const pages = files.filter((f) => !f.endsWith(".card.json") && !["seo-site-default.json", "tools-grid-cards.json"].includes(f));

  it("has the seo-site default for toolPage, modelled on servicePage", () => {
    // toolPage joins ROUTES only once this entry is in Sanity (README load order); either state is valid.
    if (Object.hasOwn(ROUTES, "toolPage")) expect((ROUTES as Record<string, string>).toolPage).toBe("/tools/{slug}");
    const { entry } = read("seo-site-default.json");
    expect(entry).toMatchObject({ _key: "toolPage", docType: "toolPage", description: "{description}" });
    expect(entry.title).toContain("{title}");
    expect(entry.jsonLd[0]).toMatchObject({ _type: "schemaWebPage", pageType: "WebPage" });
    const crumbs = entry.jsonLd.find((i: any) => i._type === "schemaBreadcrumb").parents.map((p: any) => p.path);
    expect(crumbs).toEqual(["/", "/tools"]);
    for (const p of crumbs) expect(Object.values(ROUTES)).toContain(p);
  });

  it.each(pages.length ? pages : ["(none yet)"])("page %s is valid, renders, and has a card", async (file) => {
    if (file === "(none yet)") return;
    const slug = file.replace(/\.json$/, "");
    const doc = fixture(slug);
    expect(doc.slug.current).toBe(slug);
    expect(doc._id).toBe(`toolPage-${slug}`);
    copy(doc, PAGE_KEYS, { optional: PAGE_OPTIONAL_KEYS, tokens: PAGE_TOKENS });
    if (doc.faqs?.length) copy(doc, FAQ_KEYS, { tokens: FAQ_TOKENS });
    expect(textOf(await renderTool(slug)).length).toBeGreaterThan(0);
    const card = read(`${slug}.card.json`);
    expect(card).toMatchObject({ _id: `integration-tool-${slug}`, _type: "integration", kind: "tool", link: `/tools/${slug}` });
    for (const f of ["title", "description", "tag"]) expect(typeof card[f] === "string" && card[f].trim() !== "", f).toBe(true);
  });
});
