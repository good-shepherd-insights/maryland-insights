import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ToolPage } from "../../../src/lib/tools/content";
import { counties } from "../../../src/lib/tools/data";
import { localDay } from "../../../src/lib/tools/format";
import { heroFor } from "../../../src/lib/tools/registry";
import {
  EMPTY_INPUT, EVENTS, buildRelease, countWords, isIsoDate, mailtoFor, outletsFor, releaseText, townOf, validate,
  type RawItem, type ReleaseInput,
} from "../../../src/lib/tools/local-pr-angles/release";
import { BANDS, buildSetup, verified } from "../../../src/lib/tools/local-pr-angles/setup";
import Hero from "../../../src/layouts/components/tools/local-pr-angles/Hero.astro";
import { CMS_DIR, fixture, renderComponent, renderTool, textOf } from "../harness";

const SLUG = "local-news-planner";
const doc = () => fixture(SLUG);
const words = (k: string) => doc().copy.find((c) => c.key === k)!.value;
const setup = () => buildSetup(doc());
const rc = () => setup().releaseCopy;
const ROOT = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, ROOT), "utf8");
const RESEARCH = "/home/dev/Projects/mi-research/verified/all.json";
const countyNames = counties.map((c) => c.name);
const TODAY = "2027-02-24";
const withCopy = (changes: Record<string, string | null>): ToolPage => {
  const d = doc();
  return { ...d, copy: d.copy.filter((c) => !(c.key in changes) || changes[c.key] !== null).map((c) => (c.key in changes ? { ...c, value: changes[c.key]! } : c)) };
};
const answers = (over: Partial<ReleaseInput> = {}): ReleaseInput => ({
  ...EMPTY_INPUT, event: "opening", county: "Frederick County", business: "Smith Bakery", address: "120 N Market St, Frederick, MD 21701, USA",
  phone: "(301) 555-0100", website: "https://smithbakery.example", category: "Bakery", date: "2027-03-15", ...over,
});
const NOT_CONFIRMED = /not confirmed|could not confirm|couldn't confirm|statewide|fallback|no confirmed/i;

describe("the release is built only from the visitor's answers", () => {
  it("states the answers and nothing else: no quote, hours or jobs unless given", () => {
    const r = buildRelease(answers(), rc(), TODAY);
    expect(r.headline).toBe("Smith Bakery opens in Frederick March 15");
    expect(r.subhead).toBe("Bakery at 120 N Market St, Frederick, MD 21701, USA");
    expect(r.dateline).toBe("FREDERICK, Md., Feb 24, 2027.");
    expect(r.paragraphs).toEqual(["Smith Bakery opens on Monday, March 15, 2027 at 120 N Market St, Frederick, MD 21701, USA."]);
    expect(r.about).toBe("About Smith Bakery: Bakery in Frederick.");
    const text = releaseText(r, rc());
    expect(text).not.toMatch(/“|said|jobs|open \w+day/);
    const allowed = new Set([...Object.values(answers()), words("event.opening"), "Monday, March 15, 2027"]);
    for (const f of r.facts) for (const line of f.lines) expect(allowed.has(line), line).toBe(true);
  });

  it("adds the optional quote, hours, jobs and fact only as the visitor wrote them", () => {
    const r = buildRelease(answers({ name: "Jane Smith", title: "owner", quote: "We wanted to bake for our neighbors.", hours: "Tuesday to Sunday, 7 a.m. to 3 p.m.", jobs: "6", details: "The bakery makes bread daily" }), rc(), TODAY);
    expect(r.paragraphs[1]).toBe("The bakery makes bread daily. Smith Bakery has 6 jobs at this location. Smith Bakery is open Tuesday to Sunday, 7 a.m. to 3 p.m.");
    expect(r.paragraphs[2]).toBe("“We wanted to bake for our neighbors,” said Jane Smith, owner.");
    expect(r.facts.find((f) => f.label === words("fact.contact"))!.lines).toEqual(["Jane Smith, owner", "(301) 555-0100", "https://smithbakery.example"]);
  });

  it("every event in every county makes a release with no leftover tokens; a text under a page", () => {
    for (const event of EVENTS) for (const county of countyNames) {
      const r = buildRelease(answers({ event, county, date: event === "expert" ? "" : "2027-03-15" }), rc(), TODAY);
      const text = releaseText(r, rc());
      expect(text, `${event} ${county}`).not.toMatch(/\{\w+\}/);
      expect(countWords(text)).toBeLessThan(200);
    }
  });

  it("works from a typed-in business with no website details", () => {
    const r = buildRelease(answers({ address: "12 Main St., Denton", phone: "", website: "", category: "", county: "Caroline County" }), rc(), TODAY);
    expect(r.subhead).toBeNull();
    expect(r.about).toBe("About Smith Bakery: a local business in Denton.");
    expect(r.facts.map((f) => f.label)).toEqual([words("fact.what"), words("fact.when"), words("fact.where")]);
    expect(townOf("Main Street", "Talbot County")).toBe("Talbot");
  });

  it("emails it to the visitor's own address through mailto, and copies the same text", () => {
    const r = buildRelease(answers(), rc(), TODAY);
    const href = mailtoFor("jane@smithbakery.example", r, rc());
    expect(href.startsWith("mailto:jane@smithbakery.example?subject=")).toBe(true);
    expect(decodeURIComponent(href.split("&body=")[1])).toBe(releaseText(r, rc()));
    expect(mailtoFor("not an email", r, rc()).startsWith("mailto:?subject=")).toBe(true);
  });
});

describe("answers", () => {
  it("needs a business and its address, what is happening, the county and (except commenting) a date", () => {
    expect(validate(answers(), countyNames)).toEqual({});
    expect(validate(EMPTY_INPUT, countyNames)).toEqual({ business: "business", event: "required", county: "required", date: "required" });
    expect(validate(answers({ address: "" }), countyNames).address).toBe("required");
    expect(validate(answers({ event: "expert", date: "" }), countyNames)).toEqual({});
    expect(validate(answers({ date: "2027-02-30" }), countyNames).date).toBe("date");
    expect(validate(answers({ email: "nope" }), countyNames).email).toBe("email");
    expect(validate(answers({ jobs: "six" }), countyNames).jobs).toBe("jobs");
    expect(validate(answers({ quote: "Hello" }), countyNames).name).toBe("quoteName");
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(localDay(new Date(2026, 10, 30, 23, 59))).toBe("2026-11-30");
  });

  it("uses the business's own description for the About line when it has one", () => {
    const r = buildRelease(answers({ description: "Family-run bakery making bread daily" }), rc(), TODAY);
    expect(r.about).toBe("About Smith Bakery: Family-run bakery making bread daily.");
  });
});

describe("send it to: verified data only", () => {
  const all = JSON.parse(read("src/lib/tools/local-pr-angles/verified-all.json")) as { verified: RawItem[] };

  it("the vendored file is the research's all.json, unchanged", () => {
    if (existsSync(RESEARCH)) expect(all).toEqual(JSON.parse(readFileSync(RESEARCH, "utf8")));
  });

  it("every outlet is a verified, unpaid item with the same address; news needs a publishing proof; no Brew", () => {
    const { sendTo } = setup();
    let n = 0;
    for (const county of countyNames) for (const o of sendTo[county]) {
      n++;
      const src = verified[o.id];
      expect(src.status).toBe("verified");
      expect(src.jurisdiction).toBe(county);
      expect(src.paid).not.toBe(true);
      if (src.kind === "news") expect(src.publishingProof).toBeTruthy();
      expect(o.address === src.contact || o.address === src.url, `${o.name}: ${o.address}`).toBe(true);
      expect(o.page).toBe(src.url);
      expect(o.name).not.toMatch(/Baltimore Brew/);
      expect(src.kind === "patch" ? !/help|instructions/i.test(src.org) : ["business-news", "news-tip", "press-release"].includes(src.channelType)).toBe(true);
    }
    expect(n).toBeGreaterThan(60);
  });

  it("Frederick lists the News-Post business reporter, PR Frederick and Frederick Patch", () => {
    const list = outletsFor("Frederick County", verified);
    expect(list[0]).toMatchObject({ name: "The Frederick News-Post", channel: "business-news", address: "rmarshall@newspost.com", href: "mailto:rmarshall@newspost.com" });
    expect(list.some((o) => o.name === "PR Frederick" && o.address === "prweb@cityoffrederickmd.gov")).toBe(true);
    expect(list.at(-1)).toMatchObject({ name: "Frederick Patch", channel: "patch", address: "https://patch.com/maryland/frederick-md" });
  });

  it("no paid item ever appears, and every county gets a list without throwing", () => {
    const paid = new Set(verified.map((x, i) => (x.paid === true ? i : -1)).filter((i) => i >= 0));
    for (const c of countyNames) for (const o of outletsFor(c, verified)) expect(paid.has(o.id)).toBe(false);
  });
});

describe("page", () => {
  it("the tool has its own hero: headline with the mark, seven event tiles, the county select and the Maryland map", async () => {
    expect(await heroFor(doc())).not.toBeNull();
    const html = await renderComponent(Hero, { doc: doc() });
    expect(html).toMatch(/<h1 class="lpa-h1"><mark>Local News Planner:<\/mark> see who in your county shares news like yours<\/h1>/);
    expect(html.match(/name="lpa-hero-event"/g)).toHaveLength(7);
    expect(html.match(/<option value="[^"]+"/g)).toHaveLength(24);
    expect(html.match(/<path d="M[^"]+" data-county=/g)).toHaveLength(24);
    expect(html).toMatch(/data-county="Frederick County" class="lpa-on"/);
    expect(html).toContain('href="#lpa-form"');
  });

  it("renders the sections in the boards' order, with the stories linked and every word from the CMS document", async () => {
    const html = await renderTool(doc());
    const text = textOf(html);
    const order = ["eventsMark", "isNewsMark", "howMark", "formMark", "reportMark", "knowTitle"].map((k) => text.indexOf(words(k)));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const b of BANDS) expect(html).toContain(`href="${words(`band.${b}.href`).replace(/&/g, "&amp;")}"`);
    expect(html.match(/<svg aria-hidden="true" viewBox="0 0 256 256">/g)!.length).toBe(5 + 3 + 13 + 4 + 1);
    expect(text).not.toMatch(/\{\w+\}/);
  });

  it("the form prefills from the hero, pulls from the owner's website or takes it typed in, and hides the release until built", async () => {
    const html = await renderTool(doc());
    expect(html).toMatch(/<select class="lpa-input" name="event"/);
    expect(html).toMatch(/<option value="Frederick County" selected>/);
    expect(html).not.toContain("data-tool-listing");
    expect(html).not.toContain("business-lookup");
    expect(html).toMatch(/<input class="lpa-input" id="lpa-site" type="url"/);
    expect(textOf(/data-lpa-pull[^>]*>[^<]*</.exec(html)![0] + "/")).toContain(words("site.button"));
    expect(textOf(/data-lpa-manual-toggle[^>]*>[^<]*</.exec(html)![0] + "/")).toContain(words("manualToggle"));
    expect(html).toMatch(/<input type="checkbox" name="share" data-lpa-share/);
    for (const n of ["b-name", "b-address", "b-phone", "b-website", "b-type", "b-description", "date", "quote", "hours", "jobs", "email"]) expect(html, n).toContain(`name="${n}"`);
    expect(html).toMatch(/data-lpa-report hidden/);
    const script = read("src/layouts/components/tools/local-pr-angles/Tool.astro");
    expect(script).toContain('"[data-lpa-hero]"');
    expect(script).toContain("window.print()");
    expect(script).toContain("mailtoFor(");
    expect(script).toContain("copyText(");
    expect(script).toMatch(/@media print/);
    expect(script).not.toMatch(/fetch\(/);
    expect(script).toContain("pullSite(");
    expect(script).not.toMatch(/bindListingPicker|business-lookup/);
  });

  it("never shows not-confirmed or fallback wording", async () => {
    const html = await renderTool(doc());
    expect(textOf(html)).not.toMatch(NOT_CONFIRMED);
    for (const c of doc().copy) expect(c.value, c.key).not.toMatch(NOT_CONFIRMED);
  });

  it("fails the build for missing copy, a stray token or a bad story link", async () => {
    await expect(renderTool(withCopy({ "band.opening.title": null }))).rejects.toThrow(/band\.opening\.title/);
    await expect(renderTool(withCopy({ "release.lead.opening": "{business} opens {when}" }))).rejects.toThrow(/uses \{when\}/);
    await expect(renderTool(withCopy({ "band.expert.href": "http://example.com" }))).rejects.toThrow(/band\.expert\.href/);
  });
});

describe("copy and style rules", () => {
  const d = doc();
  const card = JSON.parse(readFileSync(`${CMS_DIR}local-news-planner.card.json`, "utf8"));
  const texts = [d.title, d.description, card.description, ...d.copy.map((c) => c.value), ...(d.sources ?? []).map((s) => s.label)];
  const files = ["Tool.astro", "Hero.astro"].map((f) => read(`src/layouts/components/tools/local-pr-angles/${f}`));

  it("has no em dashes, arrows, emoji, hype words or deadline pegs", () => {
    for (const s of [...texts, ...files]) {
      expect(s).not.toMatch(/—/);
      expect(s).not.toContain("→");
      expect(s).not.toMatch(/\p{Extended_Pictographic}/u);
      for (const w of ["April 15", "June 1", "BEPS", "SDAT", "calendar dates"]) expect(s, w).not.toContain(w);
    }
    for (const s of texts) expect(s, s).not.toMatch(/\b(unlock|empower|seamless|game-?changer|supercharge|elevate|leverage|robust)\w*/i);
  });

  it("credits the Phosphor icons under MIT", () => {
    expect(read("src/lib/tools/local-pr-angles/icons.ts")).toMatch(/Phosphor Icons.*MIT License/);
    expect(files[0]).toMatch(/Phosphor Icons.*MIT License/);
  });

  it("styles with no uppercase, rounded corners or gradients, every rule under the tool's own classes", () => {
    for (const [file, root] of [[files[0], /^(\.lpa\b|body:has\(\.lpa )/], [files[1], /^\.lpa-hero /]] as const) {
      const style = /<style is:global>([^]*?)<\/style>/.exec(file)![1];
      expect(style).not.toMatch(/text-transform\s*:\s*uppercase|border-radius\s*:\s*(?!0)|gradient/);
      const selectors = style.replace(/\/\*[^]*?\*\//g, "").replace(/@media[^{]*\{/g, "").match(/[^{}]+(?=\{)/g)!.map((x) => x.trim()).filter(Boolean);
      for (const sel of selectors) for (const part of sel.split(/,(?![^(]*\))/)) expect(part.trim(), sel).toMatch(root);
    }
  });

  it("keeps the card's ids and link, with descriptions of 70 to 160 characters", () => {
    expect(card._id).toBe("integration-tool-local-news-planner");
    expect(card.link).toBe("/tools/local-news-planner");
    for (const s of [card.description, d.description]) {
      expect(s.length).toBeGreaterThanOrEqual(70);
      expect(s.length).toBeLessThanOrEqual(160);
    }
  });
});
