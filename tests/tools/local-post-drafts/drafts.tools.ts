import { describe, expect, it } from "vitest";
import { countyPayload } from "../../../src/lib/tools/county";
import { counties, countyByFips, zipByCode } from "../../../src/lib/tools/data";
import {
  composeDrafts,
  eventButton,
  familyOf,
  isEmail,
  isLodging,
  mailtoPosts,
  postText,
  tradePhrase,
  updateButton,
  valuesFor,
  type ComposeInput,
} from "../../../src/lib/tools/local-post-drafts/compose";
import { charCount, figuresOf, MIN_HOMES } from "../../../src/lib/tools/local-post-drafts/posts";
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
    expect(familyOf("bakery", "Bakery")).toBe("order");
    expect(familyOf(null, "Lighting Contractor")).toBe("local");
    expect(familyOf(null, null)).toBe("local");
  });

  it("suggests Google's buttons by purpose: Call now, Book, Order online; Learn more for events with a website", () => {
    expect(updateButton("home")).toBe("call");
    expect(updateButton("local")).toBe("call");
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

describe("drafts", () => {
  const t = () => templatesOf(doc());

  it("writes all three types for a Thurmont roofer, each on a real Census figure", () => {
    const d = composeDrafts(input("21788", "home"), t());
    const f = figuresOf(zipByCode("21788")!, frederick);
    expect(f.pre1980Share).not.toBeNull();
    expect(d.update.figure && d.offer.figure && d.event.figure).toBe(true);
    expect(d.update.text.split("\n")[0]).toBe(d.update.title);
    expect(d.update.body).toContain(f.pre1980Share!);
    expect(d.update.body).toContain(words("promiseRoofing"));
    expect(d.update.body).toContain(words("nextCall"));
    expect(d.offer.body).toContain(words("fillDeal"));
    expect(d.event.body).toContain(words("fillPlace"));
    for (const x of [d.update.text, d.offer.body, d.event.body]) expect(x).not.toMatch(TOKEN);
  });

  it("compares a ZIP Code's older homes with the county's only when the ZIP Code's share is higher", () => {
    const tt = t();
    const f = figuresOf(zipByCode("21755")!, frederick);
    expect(Number.parseInt(f.pre1980Share!, 10)).toBeLessThanOrEqual(Number.parseInt(f.countyPre1980Share!, 10));
    const jefferson = composeDrafts({ ...input("21755", "home"), town: "Jefferson" }, tt);
    // Jefferson's share is not above the county's, so no draft leads with it.
    for (const x of [jefferson.update.text, jefferson.offer.body, jefferson.event.body]) expect(x).not.toContain(f.pre1980Share!);
    expect(jefferson.update.title).toBe("Roof checks and repairs in Jefferson");
    const thurmont = composeDrafts(input("21788", "home"), tt);
    expect(thurmont.update.title).toBe("Many Thurmont homes were built before 1980");
  });

  it("does not speak to homeowners about their homes for a salon or bakery, and uses the trade's own line", () => {
    for (const fam of ["book", "order", "local"] as const) {
      const d = composeDrafts(input("21788", fam, "Hair salon"), t());
      for (const x of [d.update.text, d.offer.body, d.event.body]) expect(x).not.toMatch(/built before 1980|homeowners|\d+ homes/);
    }
    const salon = composeDrafts({ ...input("21788", "book", "Hair salon"), primaryType: "hair_salon" }, t());
    expect(salon.update.title).toBe("Hair appointments in Thurmont");
    expect(salon.update.body).toBe(`${words("promiseSalon")} ${words("nextBook")}`);
    const bakery = composeDrafts({ ...input("21788", "order", "Bakery"), primaryType: "bakery" }, t());
    expect(bakery.update.body).toContain(words("nextOrder"));
  });

  it("ends each post with the step its button takes", () => {
    const d = composeDrafts(input("21788", "home"), t());
    expect(d.offer.body.endsWith(words("nextOffer"))).toBe(true);
    expect(d.event.body.endsWith(words("nextEventCall"))).toBe(true);
    const site = composeDrafts({ ...input("21788", "home"), website: "https://example.com" }, t());
    expect(site.event.body.endsWith(words("nextLearn"))).toBe(true);
  });

  it("falls back to the family's line for a trade with none of its own", () => {
    const d = composeDrafts({ ...input("21788", "local", "Lighting Contractor"), primaryType: null }, t());
    expect(d.update.body).toContain(words("promiseLocal"));
    expect(d.update.title).toBe(`${words("headlineLocal")} in Thurmont`);
  });

  it("reads like a person, not a report: no em dashes, phone numbers, survey citations or 'ZIP Code area'", () => {
    const tt = t();
    for (const fam of ["home", "book", "order", "local"] as const) {
      for (const zip of ["21755", "21788", "21701"]) {
        const d = composeDrafts(input(zip, fam), tt);
        for (const x of [d.update.text, d.offer.body, d.event.body]) {
          expect(x).not.toMatch(/\u2014|according to|ZIP Code area|\(\d{3}\)|\d{3}-\d{4}|!!/);
        }
      }
    }
  });

  it("falls back to the plain drafts, with no figure, when the ZIP Code has none", () => {
    const d = composeDrafts({ ...input("99999", "home"), place: { zip: "99999", homes: null }, area: { name: frederick.name, homes: null } }, t());
    expect(d.update.figure || d.offer.figure || d.event.figure).toBe(false);
    for (const x of [d.update.text, d.offer.body, d.event.body]) expect(x).not.toMatch(TOKEN);
    expect(d.update.body).not.toMatch(/\d+%/);
  });

  it("fills every template with no leftover token for every Maryland ZIP Code and family", () => {
    const tt = t();
    for (const county of counties) {
      const p = countyPayload(county.fips);
      for (const z of p.zips.filter((x) => !x.partial)) {
        for (const fam of ["home", "book", "order", "local"] as const) {
          const d = composeDrafts({ zip: z.zip, town: null, county: p.county.name, place: z, area: p.county, family: fam, label: null }, tt);
          for (const x of [d.update.text, d.offer.body, d.event.body]) expect(x, `${z.zip} ${fam}`).not.toMatch(TOKEN);
          if ((z.homes?.units ?? 0) >= MIN_HOMES && fam === "home") expect(d.update.figure, z.zip).toBe(true);
        }
      }
    }
  });

  it("uses the town fallback when the ZIP Code has no name", () => {
    const v = valuesFor({ ...input("21788", "home"), town: null }, t());
    expect(v.town).toBe("the 21788 area");
  });

  it("counts characters as a person does", () => {
    expect(charCount("café")).toBe(4);
    expect(charCount("👍 ok")).toBe(4);
  });
});

describe("copy and email", () => {
  it("lays a post out as plain text with its title, dates, coupon and button", () => {
    const s = postText({ kind: "Offer", title: "10% off", when: "Dec 1 to Dec 31", coupon: "Coupon code: SAVE10", text: "For Thurmont homeowners." });
    expect(s).toBe("Offer\n10% off\nDec 1 to Dec 31\nCoupon code: SAVE10\n\nFor Thurmont homeowners.");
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
    expect(() => templatesOf(withCopy({ offer1: "For {town}: {deal}." }))).toThrow(/figure token/);
  });
  it("fails for a bad audience or a stray template key", () => {
    expect(() => templatesOf(withCopy({ event1For: "everyone" }))).toThrow(/must be one of/);
    expect(() => templatesOf(withCopy({ promiseLocal: null }))).toThrow(/promiseLocal/);
    expect(() => templatesOf(withCopy({ headlineHome: "Hi {town}" }))).toThrow(/town/);
    expect(() => templatesOf(withCopy({ offer9Fro: "home" }))).toThrow(/do not belong/);
  });
});

describe("render", () => {
  it("renders every approved section with the tool's name in the h1 and no leftover tokens", async () => {
    const html = await renderTool(SLUG);
    const text = textOf(html);
    expect(/<h1[^>]*>([^]*?)<\/h1>/.exec(html)![1]).toMatch(/Google <mark[^>]*>Post Generator<\/mark>/);
    for (const k of ["formLead", "businessLabel", "formAfterHint", "writeButton", "wygTitle", "postsLead", "emailLead", "emailNote", "stepsLead", "step1", "step8", "nextLead", "rejectTitle", "whyStatText", "whyStatSource", "whyDontText", "sourcesLabel"]) expect(text, k).toContain(words(k));
    expect(text).not.toMatch(TOKEN);
    expect(text).not.toMatch(/business\.google\.com|lasts six months|1,500/);
    for (const s of doc().sources!) expect(html).toContain(`href="${s.url}"`);
    expect(html).toContain('data-tool-props="lpd"');
  });

  it("hides the drafts and email until the owner writes their posts, and shows the Google Maps logo with the lookup", async () => {
    const html = await renderTool(SLUG);
    expect(html).toMatch(/<section[^>]*hidden[^>]*data-lpd-results/);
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
