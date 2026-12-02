// Tests for the shared helpers added for every tool: copyLink, copyList, isFiniteNumber,
// pad, localDay, tradePlural and listingZip (shared by the post, press-release and SEO tools), the county watcher's retry and StatRow label/note setters, ScrollTable and tools.css's shared rules.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { copyLink, copyList, copyListKeys, isLink, type ToolPage } from "../../src/lib/tools/content";
import { isFiniteNumber, localDay, pad } from "../../src/lib/tools/format";
import { listingZip, type ListingDetails } from "../../src/lib/tools/listing";
import { tradePlural } from "../../src/lib/tools/text";
import { setStatLabel, setStatNote, watchCounty, watchCountyData, type CountyPayload } from "../../src/lib/tools/client";
import { counties } from "../../src/lib/tools/data";
import { countyPayload } from "../../src/lib/tools/county";
import ScrollTable from "../../src/layouts/components/tools/shared/ScrollTable.astro";

vi.mock("../../src/lib/sanity/client", () => ({ sanityClient: { fetch: async () => [] } }));

const page = (entries: Record<string, string>): ToolPage => ({
  _id: "toolPage-x",
  _type: "toolPage",
  title: "X",
  slug: { current: "x" },
  tool: "x",
  description: "d",
  copy: Object.entries(entries).map(([key, value], i) => ({ _key: `k${i}`, key, value })),
});

describe("copyLink", () => {
  it("returns an https URL and fails the build on anything else", () => {
    expect(copyLink(page({ a: " https://sdat.maryland.gov/x " }), "a")).toBe("https://sdat.maryland.gov/x");
    for (const bad of ["http://sdat.maryland.gov", "sdat.maryland.gov", "javascript:alert(1)", "https://", "/contact", "{url}"]) {
      expect(() => copyLink(page({ a: bad }), "a"), bad).toThrow(/toolPage "x" \(toolPage-x\)/);
    }
    expect(() => copyLink(page({}), "a")).toThrow(/missing copy: a/);
  });
  it("takes a site path with allowPath, never a protocol-relative one", () => {
    expect(copyLink(page({ a: "/contact#form" }), "a", { allowPath: true })).toBe("/contact#form");
    expect(() => copyLink(page({ a: "//evil.test" }), "a", { allowPath: true })).toThrow(/or a path on this site/);
    expect(() => copyLink(page({ a: "/\\evil.test" }), "a", { allowPath: true })).toThrow();
    expect(isLink("https://a.test")).toBe(true);
    expect(isLink("/x")).toBe(false);
  });
  it("is optional on request, but still checks a present value", () => {
    expect(copyLink(page({}), "a", { optional: true })).toBeUndefined();
    expect(copyLink(page({ a: "" }), "a", { optional: true })).toBeUndefined();
    expect(() => copyLink(page({ a: "ftp://x.test" }), "a", { optional: true })).toThrow(/https URL/);
  });
});

describe("copyList", () => {
  it("reads numbered keys in numeric order, not text order", () => {
    const doc = page({ step10: "ten", step2: "two", step1: "one", stepX: "no", steps: "no", other1: "no" });
    expect(copyListKeys(doc, "step")).toEqual(["step1", "step2", "step10"]);
    expect(copyList(doc, "step")).toEqual(["one", "two", "ten"]);
  });
  it("handles dotted prefixes literally", () => {
    const doc = page({ "faq.item1": "a", "faqXitem2": "b" });
    expect(copyList(doc, "faq.item")).toEqual(["a"]);
  });
  it("fails the build on too few items, blank items and stray tokens", () => {
    expect(() => copyList(page({}), "step")).toThrow(/at least 1 "step<n>" item/);
    expect(() => copyList(page({ step1: "a" }), "step", { min: 2 })).toThrow(/at least 2 "step<n>" items .* found 1/);
    expect(() => copyList(page({ step1: "a", step2: " " }), "step")).toThrow(/missing copy: step2/);
    expect(() => copyList(page({ step1: "In {year}" }), "step")).toThrow(/\{year\}/);
    expect(copyList(page({ step1: "In {year}" }), "step", { tokens: ["year"] })).toEqual(["In {year}"]);
    expect(() => copyList(page({}), "bad prefix")).toThrow(/not a copy key prefix/);
  });
});

describe("isFiniteNumber", () => {
  it("accepts only real finite numbers", () => {
    expect([0, -1.5, 250001].every(isFiniteNumber)).toBe(true);
    expect([NaN, Infinity, -Infinity, "3", null, undefined, {}].some(isFiniteNumber)).toBe(false);
  });
});

describe("date and trade helpers every tool shares", () => {
  it("pads date parts and writes the visitor's own calendar day", () => {
    expect([pad(5), pad(12)]).toEqual(["05", "12"]);
    expect(localDay(new Date(2026, 10, 30, 23, 59))).toBe("2026-11-30");
    expect(localDay(new Date(2027, 0, 1, 0, 0))).toBe("2027-01-01");
  });
  it("names a trade in the plural, or null for none or a long label", () => {
    expect(tradePlural(" Roofing Contractor ")).toBe("roofing contractors");
    expect(tradePlural("Movers")).toBe("movers");
    expect([tradePlural(""), tradePlural(null), tradePlural("x".repeat(61))]).toEqual([null, null, null]);
  });
});

describe("listingZip", () => {
  const listing = (d: Partial<ListingDetails>) => ({ placeId: null, name: null, address: null, county: null, website: null, rating: null, reviewCount: null, ...d }) as ListingDetails;
  const geo = JSON.parse(readFileSync("public/tools/geo/021.json", "utf8"));
  it("takes the address's ZIP Code, else the one nearest the map point, else null", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify(geo)));
    vi.stubGlobal("fetch", fetch);
    expect(await listingZip(listing({ zip: "21788" }))).toBe("21788");
    expect(fetch).not.toHaveBeenCalled();
    expect(await listingZip(listing({ countyFips: "021", location: { lat: 39.6237, lng: -77.4106 } }))).toBe("21788");
    expect(fetch).toHaveBeenCalledWith("/tools/geo/021.json");
    expect(await listingZip(listing({ countyFips: "021" }))).toBeNull();
    expect(await listingZip(null)).toBeNull();
    vi.stubGlobal("fetch", async () => { throw new Error("offline"); });
    expect(await listingZip(listing({ countyFips: "021", location: { lat: 39.6, lng: -77.4 } }))).toBeNull();
    vi.unstubAllGlobals();
  });
});

type FakeSelect = { value: string; options: Array<{ value: string; textContent: string }> };
class FakeScope extends EventTarget {
  constructor(readonly select: FakeSelect | null) {
    super();
  }
  querySelector() {
    return this.select;
  }
}
const fakeSelect = (value: string): FakeSelect => ({ value, options: counties.map((c) => ({ value: c.fips, textContent: c.name })) });
const pick = (scope: EventTarget, fips: string) => scope.dispatchEvent(new CustomEvent("tool:county", { detail: { fips } }));
const tick = () => new Promise((r) => setTimeout(r, 0));
const fakeStatus = () => {
  const busy = { value: "", setAttribute(_: string, v: string) { this.value = v; } };
  const el = { dataset: { state: "idle", msgLoading: "Loading {county}", msgError: "Could not load {county}." } as Record<string, string>, textContent: "", closest: () => busy };
  return el;
};

describe("county watcher retries", () => {
  it("watchCounty.forget lets the same county through again; stop still works", () => {
    const scope = new FakeScope(fakeSelect("001"));
    const seen: string[] = [];
    const watch = watchCounty(scope as any, (f) => seen.push(f));
    pick(scope, "001");
    watch.forget();
    pick(scope, "001");
    watch();
    pick(scope, "003");
    expect(seen).toEqual(["001", "001"]);
  });
  it("after a failed load, re-picking the same county or retry() loads it again", async () => {
    let fail = true;
    const load = vi.fn(async (fips: string): Promise<CountyPayload> => {
      if (fail) throw new Error("HTTP 503");
      return countyPayload(fips);
    });
    const scope = new FakeScope(fakeSelect("047"));
    const status = fakeStatus();
    const shown: string[] = [];
    const watch = watchCountyData(scope as any, { onData: (d) => shown.push(d.county.fips), status: status as any, load });
    await tick();
    expect(status.dataset.state).toBe("error");
    pick(scope, "047"); // the visitor picks the same county again
    await tick();
    expect(load).toHaveBeenCalledTimes(2);
    fail = false;
    watch.retry(); // or the tool's "try again" button
    await tick();
    expect(load).toHaveBeenCalledTimes(3);
    expect(shown).toEqual(["047"]);
    expect(status.dataset.state).toBe("idle");
    pick(scope, "047"); // a success is still never repeated
    await tick();
    expect(load).toHaveBeenCalledTimes(3);
    watch();
    pick(scope, "001");
    expect(load).toHaveBeenCalledTimes(3);
  });
});

describe("StatRow label and note setters", () => {
  const row = () => {
    const dt = { textContent: "Firms" };
    let note: any = null;
    const el = {
      querySelector: (s: string) => (s === "dd.tl-note" ? note : null),
      append: (n: any) => (note = n),
    };
    const root = { querySelector: (s: string) => (s === '[data-stat="firms"] dt' ? dt : s === '[data-stat="firms"]' ? el : null) } as unknown as ParentNode;
    return { root, dt, note: () => note, setNote: (n: any) => (note = n) };
  };
  it("sets a label", () => {
    const r = row();
    setStatLabel(r.root, "firms", "Roofing firms");
    expect(r.dt.textContent).toBe("Roofing firms");
    setStatLabel(r.root, "missing", "x"); // no such row: no error
  });
  it("adds, replaces and removes a note", () => {
    vi.stubGlobal("document", { createElement: () => ({ className: "", textContent: "", remove() {} }) });
    const r = row();
    setStatNote(r.root, "firms", "In 3 ZIPs");
    expect(r.note()).toMatchObject({ className: "tl-note", textContent: "In 3 ZIPs" });
    setStatNote(r.root, "firms", "In 4 ZIPs");
    expect(r.note().textContent).toBe("In 4 ZIPs");
    let removed = false;
    r.note().remove = () => (removed = true);
    setStatNote(r.root, "firms", null);
    expect(removed).toBe(true);
    vi.unstubAllGlobals();
  });
});

describe("ScrollTable", () => {
  const render = async (props: Record<string, unknown>) =>
    (await (await AstroContainer.create()).renderToString(ScrollTable, { props, slots: { default: "<table class=\"tl-table\"></table>" } })).replace(/ data-astro-source-(?:file|loc)="[^"]*"/g, "");
  it("is a focusable, labelled region around the table", async () => {
    expect(await render({ labelledby: "cap-1" })).toMatch(/<div class="tl-table-wrap" role="region" tabindex="0" aria-labelledby="cap-1">\s*<table/);
    expect(await render({ label: "Rank by ZIP" })).toContain('aria-label="Rank by ZIP"');
    await expect(render({})).rejects.toThrow(/label/);
  });
});

describe("tools.css shared rules", () => {
  const css = readFileSync(new URL("../../src/styles/tools.css", import.meta.url), "utf8");
  // Specificity of a simple selector list item: [ids, classes/attrs/pseudo-classes, types]. Enough for these rules.
  const spec = (sel: string): number[] => {
    let s = sel;
    let b = 0;
    let c = 0;
    s = s.replace(/:is\(([^)]*)\)/g, (_, inner: string) => {
      const best = inner.split(",").map((x) => spec(x.trim())).sort((x, y) => y[1] - x[1] || y[2] - x[2])[0];
      b += best[1];
      c += best[2];
      return "";
    });
    b += (s.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) ?? []).length;
    c += (s.match(/(^|[\s>+~])[a-z][\w-]*/g) ?? []).length;
    return [0, b, c];
  };
  const beats = (a: number[], b: number[]) => a[1] > b[1] || (a[1] === b[1] && a[2] > b[2]);
  it("colors are tokens: raw hex appears only where the .tl tokens are defined, never in a tool's styles", () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/url\("data:[^"]*"\)/g, "");
    const lines = rules.split("\n").filter((l) => /#[0-9a-f]{3,6}\b/i.test(l));
    expect(lines).toEqual([expect.stringMatching(/^\.tl \{ --white:/)]);
    const tools = readdirSync("src/layouts/components/tools", { withFileTypes: true }).filter((d) => d.isDirectory());
    for (const d of tools)
      for (const f of readdirSync(`src/layouts/components/tools/${d.name}`).filter((n) => n.endsWith(".astro"))) {
        const styles = (readFileSync(`src/layouts/components/tools/${d.name}/${f}`, "utf8").match(/<style[\s\S]*?<\/style>/g) ?? []).join("");
        expect(styles.match(/#[0-9a-f]{3,6}\b/gi), `${d.name}/${f}`).toBeNull();
      }
  });

  it("focus rings outrank home.css's currentColor ring on every band", () => {
    const home = spec(".hp :is(a,button,summary,input):focus-visible");
    expect(home).toEqual([0, 2, 1]);
    for (const sel of [
      ".tl :is(a,button,summary,input,select,textarea,output,[tabindex]):focus-visible",
      ".tl .hp-ink :is(a,button,summary,input,select,textarea,output,[tabindex]):focus-visible",
      ".tl .hp-red :is(a,button,summary,input,select,textarea,output,[tabindex]):focus-visible",
    ]) {
      expect(css).toContain(sel);
      expect(beats(spec(sel), home), sel).toBe(true);
    }
    expect(css).toMatch(/\.tl \.hp-ink :is\([^)]*\):focus-visible \{ outline-color:var\(--gold\); \}/);
    expect(css).toMatch(/\.tl \.hp-red :is\([^)]*\):focus-visible \{ outline-color:var\(--white\); \}/);
  });
  it("has the shared utilities tools use instead of copies", () => {
    for (const needle of [".tl .tl-vh", ".tl [hidden] { display:none !important; }", '[aria-invalid="true"]', ".tl .tl-err", ".tl .tl-table-stack", 'content:attr(data-label) ": "', ".tl .tl-combo-list"]) expect(css).toContain(needle);
    expect(css).not.toMatch(/\[aria-invalid="true"\][^{]*\{[^}]*#[0-9a-f]{3,6}/i);
  });
});
