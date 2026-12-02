import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { countyPayload } from "../../../src/lib/tools/county";
import { counties, countyByFips, zipByCode } from "../../../src/lib/tools/data";
import {
  EVENT_DEFAULT,
  FAMILIES,
  KINDS,
  OFFER_DAYS,
  POSTS,
  composeDrafts,
  headOf,
  eventButton,
  familyOf,
  ideaList,
  ideasFor,
  isEmail,
  isLodging,
  mailtoPosts,
  nextEventDay,
  offerDates,
  postText,
  previewWhen,
  rangeText,
  showDate,
  showRange,
  tradePhrase,
  updateButton,
  valuesFor,
  type ComposeInput,
} from "../../../src/lib/tools/local-post-drafts/compose";
import { charCount, figuresOf } from "../../../src/lib/tools/local-post-drafts/posts";
import { templatesOf } from "../../../src/lib/tools/local-post-drafts/templates";
import type { ToolPage } from "../../../src/lib/tools/content";
import { fixture, renderTool, textOf } from "../harness";

const SLUG = "google-post-generator";
const doc = () => fixture(SLUG);
const words = (k: string) => doc().copy.find((c) => c.key === k)!.value;
const withCopy = (changes: Record<string, string | null>): ToolPage => {
  const d = doc();
  const kept = d.copy.filter((c) => !(c.key in changes) || changes[c.key] !== null).map((c) => (c.key in changes ? { ...c, value: changes[c.key]! } : c));
  const added = Object.entries(changes).filter(([k, v]) => v !== null && !d.copy.some((c) => c.key === k)).map(([key, value], i) => ({ _key: `x${i}`, key, value: value! }));
  return { ...d, copy: [...kept, ...added] };
};
const TOKEN = /\{\w+\}/;
const frederick = countyByFips("021")!;
const input = (zip: string, family: ComposeInput["family"], label: string | null = "Roofing Contractor"): ComposeInput => ({
  zip,
  town: "Thurmont",
  county: frederick.name,
  place: zipByCode(zip) ?? { zip, homes: null },
  area: frederick,
  family,
  label,
});

describe("trades and buttons", () => {
  it("sorts a Google listing into a family from its type code or label", () => {
    expect(familyOf("roofing_contractor", "Roofing Contractor")).toBe("home");
    expect(familyOf(null, "HVAC contractor")).toBe("home");
    expect(familyOf("hair_salon", "Hair salon")).toBe("book");
    expect(familyOf("dentist", null)).toBe("book");
    expect(familyOf("lawyer", "Lawyer")).toBe("pro");
    expect(familyOf("car_repair", "Car repair")).toBe("book");
    expect(familyOf("bakery", "Bakery")).toBe("order");
    expect(familyOf(null, "Lighting Contractor")).toBe("local");
    expect(familyOf(null, null)).toBe("local");
  });

  it("suggests Google's buttons by purpose: Call now, Book, Order online; Learn more for events with a website", () => {
    expect(updateButton("home")).toBe("call");
    expect(updateButton("local")).toBe("call");
    expect(updateButton("pro")).toBe("call");
    expect(updateButton("book")).toBe("book");
    expect(updateButton("order")).toBe("order");
    expect(eventButton("https://example.com")).toBe("learn");
    expect(eventButton(null)).toBe("call");
  });

  it("knows lodging cannot post offers", () => {
    expect(isLodging("hotel", "Hotel")).toBe(true);
    expect(isLodging("bed_and_breakfast", null)).toBe(true);
    expect(isLodging("roofing_contractor", "Roofing Contractor")).toBe(false);
  });

  it("names the trade with the right article", () => {
    expect(tradePhrase("Roofing Contractor", "local business")).toBe("a roofing contractor");
    expect(tradePhrase("Electrician", "local business")).toBe("an electrician");
    expect(tradePhrase(null, "local business")).toBe("a local business");
  });
});

const BRACKET = /\[[^\]]*\]/;
const FAMILY_TYPES: Record<string, [string | null, string | null]> = { home: ["plumber", "Plumber"], book: ["hair_salon", "Hair salon"], pro: ["lawyer", "Lawyer"], order: ["bakery", "Bakery"], local: [null, "Lighting Contractor"] };

describe("the local news post", () => {
  const t = () => templatesOf(doc());

  it("writes a Thurmont roofer's news on its notable older-homes figure, headline first", () => {
    const d = composeDrafts({ ...input("21788", "home"), primaryType: "roofing_contractor" }, t());
    const f = figuresOf(zipByCode("21788")!, frederick);
    expect(d.update.figure).toBe(true);
    expect(d.update.text.split("\n")[0]).toBe(d.update.title);
    expect(d.update.body).toContain(f.pre1980Share!);
    expect(d.update.body).toContain(words("promiseRoofing"));
    expect(d.update.body).toContain(words("nextCall"));
  });

  it("states a ZIP Code's older homes only when its share is above the county's", () => {
    const tt = t();
    const f = figuresOf(zipByCode("21755")!, frederick);
    expect(Number.parseInt(f.pre1980Share!, 10)).toBeLessThanOrEqual(Number.parseInt(f.countyPre1980Share!, 10));
    const jefferson = { ...input("21755", "home"), town: "Jefferson", primaryType: "roofing_contractor" };
    for (const k of KINDS) for (const i of ideasFor(k, jefferson, tt)) expect(i.text, `${k} ${i.label}`).not.toContain(f.pre1980Share!);
    expect(composeDrafts(jefferson, tt).update.title).toBe("Roof checks and repairs in Jefferson");
    expect(composeDrafts({ ...input("21788", "home"), primaryType: "roofing_contractor" }, tt).update.title).toBe("Many Thurmont homes were built before 1980");
  });

  it("does not speak to homeowners about their homes for appointments, professional services, food or unknown trades", () => {
    for (const fam of ["book", "pro", "order", "local"] as const) {
      const [type, label] = FAMILY_TYPES[fam];
      for (const k of KINDS) for (const i of ideasFor(k, { ...input("21788", fam, label), primaryType: type }, t())) expect(i.text, `${fam} ${k}`).not.toMatch(/built before 1980|homeowners|\d+ homes/);
    }
  });

  it("falls back to the plain news, with no figure, when the ZIP Code has none", () => {
    const d = composeDrafts({ ...input("99999", "home"), place: { zip: "99999", homes: null }, area: { name: frederick.name, homes: null } }, t());
    expect(d.update.figure).toBe(false);
    expect(d.update.text).not.toMatch(TOKEN);
    expect(d.update.body).not.toMatch(/\d+%/);
  });

  it("uses the town fallback when the ZIP Code has no name", () => {
    expect(valuesFor({ ...input("21788", "home"), town: null }, t()).town).toBe("the 21788 area");
  });

  it("counts characters as a person does", () => {
    expect(charCount("café")).toBe(4);
    expect(charCount("👍 ok")).toBe(4);
  });
});

describe("one-tap ideas", () => {
  const t = () => templatesOf(doc());
  const roofer = (): ComposeInput => ({ ...input("21755", "home"), town: "Jefferson", primaryType: "roofing_contractor", address: "3636 Glenoble Ct, Jefferson, MD 21755", website: null });

  it("gives every family news, deal and event ideas, with a trade's own list ahead of its family's", () => {
    const tt = t();
    for (const fam of FAMILIES) for (const k of ["offer", "event"] as const) expect(tt.ideas[k][fam]?.length, `${k} ${fam}`).toBeGreaterThan(0);
    expect(ideaList("offer", { family: "home", label: "Roofing Contractor", primaryType: "roofing_contractor" }, tt).map((i) => i.label)).toEqual(["Free roof inspection", "Free written estimate", "Gutter cleaning with any roof repair", "Photo report of your roof"]);
    expect(ideaList("offer", { family: "home", label: "Plumber", primaryType: "plumber" }, tt)[0].label).toBe("Free estimate");
    expect(ideaList("event", { family: "pro", label: "Lawyer", primaryType: "lawyer" }, tt)[0].label).toBe("Free workshop");
  });

  it("fills a roofer's deal, news and event with no typing: title, text, place", () => {
    const tt = t();
    const [deal] = ideasFor("offer", roofer(), tt);
    expect(deal.title).toBe("Free roof inspection");
    expect(deal.text).toBe(`Free roof inspection for homes in Jefferson. ${words("promiseRoofing")} ${words("nextOffer")}`);
    const news = ideasFor("news", roofer(), tt);
    expect(news[0].label).toBe("Roof checks and repairs in Jefferson");
    expect(news.map((n) => n.label)).toContain("Storm damage checks");
    const [event] = ideasFor("event", roofer(), tt);
    expect(event.title).toBe("Free homeowner roof Q&A");
    expect(event.text).toContain("3636 Glenoble Ct, Jefferson, MD 21755");
    expect(event.text.endsWith(words("nextEventCall"))).toBe(true);
    expect(ideasFor("event", { ...roofer(), website: "https://example.com" }, tt)[0].text.endsWith(words("nextLearn"))).toBe(true);
  });

  it("drops Google's trailing country from the address a post names", () => {
    const [event] = ideasFor("event", { ...roofer(), address: "3636 Glenoble Ct, Jefferson, MD 21755, USA" }, t());
    expect(event.text).toContain("at 3636 Glenoble Ct, Jefferson, MD 21755.");
  });

  it("names a sensible place, never a blank, when the listing hides its address", () => {
    const [event] = ideasFor("event", { ...roofer(), address: null }, t());
    expect(event.text).toContain("our place in Jefferson");
  });

  it("leaves no [bracket], token or phone number in any idea, for every family, type and Maryland ZIP Code", () => {
    const tt = t();
    for (const county of counties) {
      const p = countyPayload(county.fips);
      for (const z of p.zips.filter((x) => !x.partial)) {
        for (const fam of FAMILIES) {
          const [type, label] = FAMILY_TYPES[fam];
          const inp: ComposeInput = { zip: z.zip, town: null, county: p.county.name, place: z, area: p.county, family: fam, label, primaryType: type, address: null };
          for (const k of KINDS) {
            const list = ideasFor(k, inp, tt);
            expect(list.length, `${z.zip} ${fam} ${k}`).toBeGreaterThan(0);
            for (const i of list) {
              for (const x of [i.label, i.title, i.text]) {
                expect(x, `${z.zip} ${fam} ${k}`).not.toMatch(TOKEN);
                expect(x, `${z.zip} ${fam} ${k}`).not.toMatch(BRACKET);
                expect(x).not.toMatch(/\u2014|according to|ZIP Code area|\(\d{3}\)|\d{3}-\d{4}|!!/);
              }
            }
          }
        }
      }
    }
  }, 60_000);

  it("sets a deal to today through 30 days and an event to next Saturday, 10 a.m. to 2 p.m.", () => {
    expect(offerDates(new Date(2026, 11, 2))).toEqual({ start: "2026-12-02", end: "2027-01-01" });
    expect(nextEventDay(new Date(2026, 11, 2))).toEqual({ start: "2026-12-05T10:00", end: "2026-12-05T14:00" });
    expect(nextEventDay(new Date(2026, 11, 5))).toEqual({ start: "2026-12-12T10:00", end: "2026-12-12T14:00" });
    expect(nextEventDay(new Date(2026, 11, 6)).start).toBe("2026-12-12T10:00");
    // The defaults are the named constants, not numbers inside the functions.
    expect([OFFER_DAYS, EVENT_DEFAULT]).toEqual([30, { weekday: 6, start: "10:00", end: "14:00" }]);
    expect(offerDates(new Date(2026, 1, 27)).end).toBe("2026-03-29");
    expect(POSTS.offer.dates?.defaults).toBe(offerDates);
    expect(POSTS.event.dates?.defaults).toBe(nextEventDay);
    expect(POSTS.news.dates).toBeNull();
  });

  it("shows each type's dates as its preview does: an offer's end, an event's range, news none", () => {
    const line = { endsLine: "Ends {date}", rangeLine: "{start} to {end}" };
    expect(previewWhen("offer", offerDates(new Date(2026, 11, 2)), line)).toBe("Ends Jan 1, 2027");
    expect(previewWhen("event", nextEventDay(new Date(2026, 11, 2)), line)).toBe("Sat, Dec 5, 10 a.m. to 2 p.m.");
    expect(previewWhen("news", { start: "2026-12-02", end: "2027-01-01" }, line)).toBe("");
    expect(previewWhen("offer", { start: "2026-12-02", end: "" }, line)).toBe("");
    expect(rangeText("2026-12-02", "2027-01-01", line.rangeLine)).toBe("Dec 2, 2026 to Jan 1, 2027");
    expect(rangeText("", "2027-01-01", line.rangeLine)).toBe("Jan 1, 2027");
    expect(rangeText("", "", line.rangeLine)).toBe("");
  });

  it("reads an Update's headline from its first line only when there is more than one", () => {
    expect(headOf("Roof checks\n\nWe check roofs.")).toEqual({ head: "Roof checks", body: "We check roofs." });
    expect(headOf("One line")).toEqual({ head: "", body: "One line" });
  });

  it("takes every per-type rule from POSTS: titles, own text, the local post, buttons, lodging", () => {
    const tt = t();
    for (const k of KINDS) {
      const ideas = ideasFor(k, roofer(), tt);
      expect(ideas.every((i) => (i.title !== "") === POSTS[k].title), k).toBe(true);
      expect(ideas[0].text === composeDrafts(roofer(), tt).update.text, k).toBe(POSTS[k].local);
    }
    expect(POSTS.news.button?.("book", null)).toBe("book");
    expect(POSTS.event.button?.("home", "https://x.com")).toBe("learn");
    expect(POSTS.offer.button).toBeNull();
    expect(KINDS.filter((k) => !POSTS[k].lodging)).toEqual(["offer"]);
  });

  it("names a new event place in the idea, so changing Where needs no find-and-replace", () => {
    const tt = t();
    const [moved] = ideasFor("event", { ...roofer(), address: "Jefferson Fire Hall, Jefferson, MD" }, tt);
    expect(moved.text).toContain("Jefferson Fire Hall, Jefferson, MD");
    expect(moved.text).not.toContain("3636 Glenoble Ct");
    expect(moved.title).toBe(ideasFor("event", roofer(), tt)[0].title);
  });

  it("shows dates the way the preview reads them", () => {
    expect(showDate("2027-01-01")).toBe("Jan 1, 2027");
    expect(showDate("2026-12-05T10:00")).toBe("Sat, Dec 5, 10 a.m.");
    expect(showDate("2026-12-05T13:30")).toBe("Sat, Dec 5, 1:30 p.m.");
    expect(showDate("")).toBe("");
    expect(showRange("2026-12-05T10:00", "2026-12-05T14:00")).toEqual({ start: "Sat, Dec 5, 10 a.m.", end: "2 p.m." });
    expect(showRange("2026-12-02", "2027-01-01")).toEqual({ start: "Dec 2, 2026", end: "Jan 1, 2027" });
    expect(showRange("", "2027-01-01")).toBeNull();
  });
});

describe("copy and email", () => {
  it("lays a post out as plain text with its title, dates, coupon, terms and button", () => {
    const s = postText({ kind: "Offer", title: "10% off", when: "Dec 1 to Dec 31", coupon: "Coupon code: SAVE10", terms: "Terms: One per home.", text: "For Thurmont homeowners." });
    expect(s).toBe("Offer\n10% off\nDec 1 to Dec 31\nCoupon code: SAVE10\nTerms: One per home.\n\nFor Thurmont homeowners.");
    expect(postText({ kind: "Update", text: "Line one\n\nBody", button: "Suggested button: Call now" })).toBe("Update\n\nLine one\n\nBody\nSuggested button: Call now");
  });

  it("emails only to a valid address of the visitor's own, through their email app", () => {
    expect(isEmail("you@shop.com")).toBe(true);
    expect(isEmail("you@shop")).toBe(false);
    const m = mailtoPosts("you@shop.com", "Your Google posts", "Update\nHello & bye");
    expect(m.startsWith("mailto:you@shop.com?subject=Your%20Google%20posts&body=")).toBe(true);
    expect(decodeURIComponent(m.split("body=")[1])).toBe("Update\nHello & bye");
    expect(mailtoPosts("bad", "s", "b").startsWith("mailto:?")).toBe(true);
  });
});

describe("build validation", () => {
  it("fails for a template token the code does not supply, or a numbered template with no figure", () => {
    expect(() => templatesOf(withCopy({ update1: "Hi {nope} {homes}" }))).toThrow(/nope/);
    expect(() => templatesOf(withCopy({ update1: "For {town}: {promise}." }))).toThrow(/figure token/);
  });
  it("fails for a bad audience or a stray template key", () => {
    expect(() => templatesOf(withCopy({ offer1For: "everyone" }))).toThrow(/must be one of/);
    expect(() => templatesOf(withCopy({ "idea.offer.pro.n1": null, "idea.offer.pro.n2": null, "idea.offer.pro.n3": null }))).toThrow(/idea\.offer\.pro\.n1/);
    expect(() => templatesOf(withCopy({ "idea.event.home.n1.text": null }))).toThrow(/idea\.event\.home\.n1\.text/);
    expect(() => templatesOf(withCopy({ "idea.offer.home.n1.text": "x" }))).toThrow(/takes no \.text/);
    expect(() => templatesOf(withCopy({ "idea.deal.home.n1": "x" }))).toThrow(/are not idea/);
    expect(() => templatesOf(withCopy({ promiseLocal: null }))).toThrow(/promiseLocal/);
    expect(() => templatesOf(withCopy({ headlineHome: "Hi {town}" }))).toThrow(/town/);
    expect(() => templatesOf(withCopy({ offer9Fro: "home" }))).toThrow(/do not belong/);
  });
  it("asks every family for ideas only for types that do not start with the local post", () => {
    const noNews = Object.fromEntries(doc().copy.filter((c) => c.key.startsWith("idea.news.")).map((c) => [c.key, null]));
    expect(templatesOf(withCopy(noNews)).ideas.news).toEqual({});
    expect(ideasFor("news", input("21788", "home"), templatesOf(withCopy(noNews))).length).toBe(1);
    const noEvents = Object.fromEntries(doc().copy.filter((c) => c.key.startsWith("idea.event.home.")).map((c) => [c.key, null]));
    expect(() => templatesOf(withCopy(noEvents))).toThrow(/idea\.event\.home\.n1/);
  });
});

describe("one panel per post type, no copies", () => {
  const read = (f: string) => readFileSync(f, "utf8");
  const tool = "src/layouts/components/tools/local-post-drafts/Tool.astro";
  const files = [tool, "src/lib/tools/local-post-drafts/page.ts", "src/lib/tools/local-post-drafts/compose.ts", "src/lib/tools/local-post-drafts/templates.ts"];

  it("draws every panel, choice and example from KINDS with the same fields and ids", async () => {
    const html = await renderTool(SLUG);
    for (const k of KINDS) {
      const panel = new RegExp(`data-lpd-panel="${k}"[^]*?(?=data-lpd-panel=|data-lpd-figures)`).exec(html)![0];
      for (const part of ["data-lpd-ideas", "data-lpd-ideas-hint", "data-lpd-text", "data-lpd-count", "data-lpd-copy", "data-lpd-copied"]) expect(panel, `${k} ${part}`).toContain(part);
      expect(panel.includes('data-lpd-field="title"'), k).toBe(POSTS[k].title);
      expect(panel.includes('data-lpd-field="start"'), k).toBe(!!POSTS[k].dates);
      expect(panel.includes(`type="${POSTS[k].dates?.input}"`), k).toBe(!!POSTS[k].dates);
      expect(panel.includes("data-lpd-suggest"), k).toBe(POSTS[k].button !== null);
      expect(panel.includes("data-lpd-blocked"), k).toBe(!POSTS[k].lodging);
      expect(html).toContain(`data-lpd-choose="${k}"`);
      expect(html).toContain(`data-pv="${k}"`);
    }
    expect(html.match(/data-lpd-panel=/g)).toHaveLength(KINDS.length);
    expect(html).toContain('id="lpd-event-where"');
    expect(html).toContain('id="lpd-offer-coupon"');
  });

  it("declares KINDS once, branches on no kind by name, and keeps the dead copy key out", () => {
    for (const f of files) {
      if (!f.endsWith("compose.ts")) expect(read(f), f).not.toMatch(/KINDS\s*(:[^=]*)?=/);
      expect(read(f), f).not.toMatch(/kind === "(news|offer|event)"|k === "(news|offer|event)"|as unknown as/);
    }
    expect(read(tool)).not.toMatch(/"today"/);
    expect(doc().copy.some((c) => c.key === "today")).toBe(false);
    expect(read(tool).split("\n").length).toBeLessThan(500);
  });

  it("takes shared helpers from shared modules, not from other tools", () => {
    for (const f of files) expect(read(f), f).not.toMatch(/local-pr-angles|tradePlural[^\n]*from "[^"]*trades"|padStart/);
    expect(read(files[1])).not.toMatch(/local-seo-checks/);
    expect(read("src/lib/tools/local-pr-angles/release.ts")).not.toMatch(/padStart|localDay =/);
    expect(read("src/lib/tools/local-seo-checks/trades.ts")).not.toMatch(/tradePlural/);
  });
});

describe("render", () => {
  it("renders every approved section with the tool's name in the h1 and no leftover tokens", async () => {
    const html = await renderTool(SLUG);
    const text = textOf(html);
    expect(/<h1[^>]*>([^]*?)<\/h1>/.exec(html)![1]).toMatch(/Google <mark[^>]*>Post Generator<\/mark>/);
    for (const k of ["formLead", "businessLabel", "formAfterHint", "writeButton", "wygTitle", "chooseTitle", "chooseNewsText", "chooseDealText", "chooseEventText", "postDealLead", "postNewsLead", "postEventLead", "dealDatesNote", "eventDatesNote", "addCode", "newsTitleNote", "emailLead", "emailNote", "stepsLead", "step1", "step8", "nextLead", "rejectTitle", "whyStatText", "whyStatSource", "whyDontText", "sourcesLabel"]) expect(text, k).toContain(words(k));
    expect(text).toContain("Write my post");
    expect(text).toContain("Email me this post");
    expect(html).not.toMatch(/\[(your deal|event name|end date|date and time|place|what the deal is)\]/);
    expect(text).not.toMatch(TOKEN);
    expect(text).not.toMatch(/business\.google\.com|lasts six months|1,500/);
    for (const s of doc().sources!) expect(html).toContain(`href="${s.url}"`);
    expect(html).toContain('data-tool-props="lpd"');
  });

  it("hides the choice, the post and email until the owner writes, and shows the Google Maps logo with the lookup", async () => {
    const html = await renderTool(SLUG);
    expect(html).toMatch(/<section[^>]*hidden[^>]*data-lpd-choose-sec/);
    expect(html).toMatch(/<section[^>]*hidden[^>]*data-lpd-results/);
    // One post at a time: news shows first, the deal and event wait behind their choice buttons.
    expect(html).toMatch(/data-lpd-choose="news"[^>]*>|aria-pressed="true"[^>]*data-lpd-choose="news"/);
    expect(html).toMatch(/hidden[^>]*data-lpd-panel="offer"/);
    expect(html).toMatch(/hidden[^>]*data-lpd-panel="event"/);
    expect(html).toMatch(/<section[^>]*hidden[^>]*data-lpd-email-sec/);
    expect(html).toMatch(/alt="Google Maps"/);
  });

  it("tags the example previews and states the example's real Thurmont figure", async () => {
    const html = await renderTool(SLUG);
    const text = textOf(html);
    expect(text).toContain(words("exampleTag"));
    expect(text).toContain(figuresOf(zipByCode("21788")!, frederick).pre1980Share!);
  });
});
