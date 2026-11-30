import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ToolPage } from "../../../src/lib/tools/content";
import { counties } from "../../../src/lib/tools/data";
import {
  EVENTS, FOLLOW_UP, RECIPES, addDays, buildPlan, channelKey, countWords, followUpWindow, isIsoDate, localDay,
  noticeWeeks, ruleOf, usableItems, validateInput, type PlanInput, type RawItem,
} from "../../../src/lib/tools/local-pr-angles/plan";
import { buildSetup, items } from "../../../src/lib/tools/local-pr-angles/setup";
import { CMS_DIR, fixture, renderTool, textOf } from "../harness";

const SLUG = "local-news-planner";
const doc = () => fixture(SLUG);
const words = (k: string) => doc().copy.find((c) => c.key === k)!.value;
const setup = () => buildSetup(doc());
const ROOT = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, ROOT), "utf8");
const vendored = JSON.parse(read("src/lib/tools/local-pr-angles/verified-all.json")) as { verified: RawItem[]; unverified: unknown[] };
const RESEARCH = "/home/dev/Projects/mi-research/verified/all.json";
const countyNames = counties.map((c) => c.name);
const TODAY = "2026-11-30";
const withCopy = (changes: Record<string, string | null>): ToolPage => {
  const d = doc();
  const kept = d.copy.filter((c) => !(c.key in changes) || changes[c.key] !== null).map((c) => (c.key in changes ? { ...c, value: changes[c.key]! } : c));
  return { ...d, copy: kept };
};
const input = (over: Partial<PlanInput> = {}): PlanInput => ({ event: "openingBusiness", county: "Frederick County", business: "Smith Bakery", date: "2027-03-15", email: "owner@example.com", ...over });
const plan = (over: Partial<PlanInput> = {}) => buildPlan(input(over), items, setup().planCopy, TODAY);

describe("verified data only", () => {
  it("the vendored file is the research's all.json, unchanged", () => {
    if (existsSync(RESEARCH)) expect(vendored).toEqual(JSON.parse(readFileSync(RESEARCH, "utf8")));
    expect(vendored.verified.length).toBeGreaterThan(150);
  });

  it("every item the tool uses is a verified item of all.json with the same values", () => {
    expect(items.length).toBeGreaterThan(100);
    for (const i of items) {
      const src = vendored.verified[i.id];
      expect(src.status).toBe("verified");
      for (const k of ["jurisdiction", "kind", "org", "channelType", "url", "quote", "fetched"] as const) expect(i[k], `${i.org} ${k}`).toEqual(src[k]);
      // The shown contact is the recorded one, or a part of it word for word (researcher notes removed).
      if (i.contact !== null) expect(String(src.contact), `${i.org} contact`).toContain(i.contact);
      // Chambers are never paid placements; every other item keeps its recorded paid value.
      expect(i.paid, `${i.org} paid`).toEqual(i.kind === "chamber" ? null : src.paid);
    }
  });

  it("news items all have a publishing proof; Baltimore Brew and unverified items are left out", () => {
    for (const i of items.filter((x) => x.kind === "news")) expect(vendored.verified[i.id].publishingProof, i.org).toBeTruthy();
    expect(items.some((i) => /Baltimore Brew/.test(i.org))).toBe(false);
    const dropped = vendored.verified.filter((x) => x.kind === "news" && !x.publishingProof);
    expect(dropped.length).toBeGreaterThan(0);
    expect(usableItems([{ ...vendored.verified[0], status: "unverified" }])).toEqual([]);
  });

  it("every contact, link and page in every plan comes from all.json verified, unchanged", () => {
    const contacts = new Set(vendored.verified.flatMap((x) => [x.contact, x.url].filter(Boolean) as string[]));
    for (const event of EVENTS) for (const county of countyNames) {
      const p = plan({ event, county, date: event === "expert" ? "" : "2027-03-15" });
      for (const s of p.steps) for (const h of s.how) {
        expect(contacts.has(h.page)).toBe(true);
        const rec = vendored.verified[h.itemId];
        expect(contacts.has(h.copy) || String(rec.contact).includes(h.copy), `${h.org} copy`).toBe(true);
        expect(contacts.has(h.open), `${h.org} open`).toBe(true);
        if (h.contact) expect(String(rec.contact)).toContain(h.contact);
      }
      for (const x of p.paid) expect(contacts.has(x.page)).toBe(true);
    }
  });
});

describe("plans", () => {
  it("every event in every county gives a plan or an honest not-confirmed line, without throwing", () => {
    for (const event of EVENTS) for (const county of countyNames) {
      const p = plan({ event, county, date: event === "expert" ? "" : "2027-03-15" });
      const kinds = RECIPES[event].filter((k) => k !== "ready");
      expect(p.steps.filter((s) => s.kind !== "ready").length + p.notConfirmed.length, `${event} ${county}`).toBe(kinds.length);
      for (const line of p.notConfirmed) expect(line).toContain(county);
      for (const s of p.steps) {
        expect(s.kind === "ready" || s.how.length > 0).toBe(true);
        for (const f of [s.title, s.why, s.benefit, s.draft ?? ""]) expect(f).not.toMatch(/\{\w+\}/);
      }
    }
  });

  it("no paid item is ever an earned step; paid items are listed apart, labelled paid", () => {
    const paidIds = new Set(items.filter((i) => i.paid === true).map((i) => i.id));
    expect(paidIds.size).toBeGreaterThan(0);
    for (const event of EVENTS) for (const county of countyNames) {
      const p = plan({ event, county, date: "2027-03-15" });
      for (const s of p.steps) for (const h of s.how) expect(paidIds.has(h.itemId), `${county} ${h.org}`).toBe(false);
    }
    const city = plan({ event: "hire", county: "Baltimore City" });
    expect(city.paid.some((x) => /Daily Record/.test(x.org) && /\$300/.test(x.note))).toBe(true);
    const calvert = plan({ county: "Calvert County" });
    expect(calvert.paid.some((x) => /TheBayNet/.test(x.org))).toBe(true);
    expect(calvert.paid.some((x) => x.org === "Patch" && /\$2 per day/.test(x.note))).toBe(true);
  });

  it("openings put the ribbon cutting first, then the paper, county news and Patch, labelled as a community post", () => {
    const p = plan();
    expect(p.steps.map((s) => s.kind)).toEqual(["ribbon", "news", "econdev", "patch"]);
    expect(p.steps[0].how[0].org).toMatch(/Frederick County Chamber/);
    expect(p.steps[1].how[0].contact).toBe("rmarshall@newspost.com");
    expect(p.steps[3].title).toMatch(/free, appears as a community post, not news coverage/);
    for (const s of p.steps) expect(countWords(s.draft ?? "")).toBeLessThan(150);
    expect(p.steps[1].draft!.match(/\[/g)!.length).toBe(1);
  });

  it("liquor licenses show the board's page and the Banner and Fishbowl evidence; expert comment gets a news tip and a 3-sentence note", () => {
    const liquor = plan({ event: "liquor", county: "Baltimore City" });
    expect(liquor.steps[0].kind).toBe("liquor");
    expect(liquor.steps[0].how.every((h) => h.page.includes("baltimorecity.gov/llb"))).toBe(true);
    expect(liquor.steps[0].why).toMatch(/Banner/);
    expect(liquor.steps[0].why).toMatch(/Fishbowl/);
    expect(plan({ event: "liquor", county: "Washington County" }).notConfirmed[0]).toMatch(/not confirmed a liquor board page for Washington County/);
    const expert = plan({ event: "expert", county: "Talbot County", date: "" });
    expect(expert.steps[0].kind).toBe("tip");
    expect(expert.steps[0].draft!.split(/(?<=\.)\s+/).length).toBe(3);
  });

  it("a county with nothing confirmed for a kind says so and shows nothing in its place", () => {
    const garrett = plan({ event: "hire", county: "Garrett County" });
    // No Garrett news outlet passed verification; the statewide Daily Record stands in, never a guess.
    expect(garrett.steps[0].how[0].org).toBe("The Daily Record");
    expect(garrett.steps[0].note).toMatch(/could not confirm a news channel at a local paper for Garrett County/);
    // A page that only lists someone else's past ribbon cutting is not a way to request one.
    expect(plan({ county: "St. Mary's County" }).steps.some((st) => st.kind === "ribbon")).toBe(false);
    expect(plan({ county: "Washington County" }).steps[0].how[0].org).toMatch(/Washington County Chamber/);
    const somerset = plan({ county: "Somerset County" });
    expect(somerset.notConfirmed.some((l) => /ribbon cutting/.test(l))).toBe(true);
  });
});

describe("dates", () => {
  it("reads notice periods from the organization's own quoted words", () => {
    const q = (org: RegExp) => items.find((i) => org.test(i.org))!.quote;
    expect(noticeWeeks(ruleOf(q(/Greater Ocean City/)))).toBe(4);
    expect(noticeWeeks(ruleOf(q(/Talbot County Chamber/)))).toBe(2);
    expect(noticeWeeks(ruleOf(q(/City of Hagerstown/)))).toBe(6);
    expect(ruleOf(q(/Greater Ocean City/))).toBe("Please allow four weeks minimum notice in advance for promoting ribbon cuttings.");
    expect(ruleOf(q(/Salisbury Area Chamber/))).not.toContain("[");
    expect(noticeWeeks(null)).toBeNull();
    expect(noticeWeeks("Editorial submissions: 2 business days prior, 5 p.m.")).toBeNull();
  });

  it("computes the request-by date from the notice period and flags one already past", () => {
    const oc = plan({ county: "Worcester County", date: "2027-03-15" }).steps[0].how.find((h) => /Ocean City/.test(h.org))!;
    expect(oc.requestBy).toBe("February 15, 2027");
    expect(oc.late).toBe(false);
    const soon = plan({ county: "Worcester County", date: "2026-12-10" }).steps[0].how.find((h) => /Ocean City/.test(h.org))!;
    expect(soon.requestBy).toBe("November 12, 2026");
    expect(soon.late).toBe(true);
    const hagerstown = plan({ county: "Washington County", date: "2027-03-15" });
    // The City of Hagerstown asks for at least 6 weeks.
    expect(hagerstown.steps.flatMap((s) => s.how).some((h) => /Hagerstown Planning/.test(h.org) && h.requestBy === "February 1, 2027")).toBe(true);
  });

  it("sets one follow-up 3 to 7 days after a written item, across month and year ends", () => {
    expect(FOLLOW_UP).toEqual({ from: 3, to: 7 });
    expect(followUpWindow("2026-12-29")).toEqual({ from: "2027-01-01", to: "2027-01-05" });
    expect(followUpWindow("2028-02-26")).toEqual({ from: "2028-02-29", to: "2028-03-04" });
    expect(plan().followUp).toEqual({ from: "December 3, 2026", to: "December 7, 2026" });
    expect(plan({ event: "liquor", county: "Baltimore City" }).followUp).toBeNull();
    expect(addDays("2026-03-06", 3)).toBe("2026-03-09");
    expect(localDay(new Date(2026, 10, 30, 23, 59))).toBe("2026-11-30");
    expect(isIsoDate("2027-02-30")).toBe(false);
  });
});

describe("answers and the endpoint", () => {
  it("requires the event, county, business, email and (except for expert comment) the date", () => {
    expect(validateInput(input(), countyNames)).toEqual({});
    expect(validateInput({}, countyNames)).toEqual({ event: "required", county: "required", business: "required", date: "required", email: "required" });
    expect(validateInput(input({ email: "not-an-email" }), countyNames).email).toBe("email");
    expect(validateInput(input({ county: "Atlantis County" }), countyNames).county).toBe("required");
    expect(validateInput(input({ date: "" }), countyNames).date).toBe("required");
    expect(validateInput(input({ event: "expert", date: "" }), countyNames)).toEqual({});
    expect(validateInput(input({ date: "2027-13-01" }), countyNames).date).toBe("date");
  });

  it("POST /api/pr-plan validates and answers 202, and sends nothing anywhere", async () => {
    const src = read("src/pages/api/pr-plan.ts");
    expect(src).toMatch(/DELIVERY IS NOT CONNECTED/);
    const code = src.replace(/\/\*[^]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/fetch\(|https?:\/\/|\bcrm\b|nodemailer|sendmail|writeFile|import\.meta\.env/i);
    const { POST } = await import("../../../src/pages/api/pr-plan");
    const call = (body: string) => POST({ request: new Request("https://site.test/api/pr-plan", { method: "POST", body }), clientAddress: `10.0.0.${Math.random()}` } as any);
    const real = globalThis.fetch;
    let fetched = 0;
    globalThis.fetch = (async () => { fetched++; return new Response(); }) as any;
    try {
      expect((await call(JSON.stringify(input()))).status).toBe(202);
      expect((await call(JSON.stringify(input({ email: "" })))).status).toBe(400);
      expect((await call("not json")).status).toBe(400);
      expect(fetched).toBe(0);
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe("page", () => {
  it("renders the how-it-works, the five fields and an email field of type email, with no plan until submit", async () => {
    const html = await renderTool(SLUG);
    const text = textOf(html);
    for (const k of ["howTitle", "howStep1", "howStep2", "howStep3", "formTitle", "f.event.label", "f.county.label", "f.business.label", "f.date.label", "f.email.label", "submitButton"]) expect(text, k).toContain(words(k));
    expect(html).toMatch(/<input[^>]*name="email"[^>]*type="email"[^>]*required|<input[^>]*type="email"[^>]*name="email"/);
    expect(html.match(/<(input|select|textarea)\b[^>]*name="/g)!.length).toBe(5);
    for (const e of EVENTS) expect(text).toContain(words(`event.${e}.label`));
    for (const c of countyNames) expect(text).toContain(c);
    expect(html).toMatch(/data-lpa-plan hidden/);
    expect(text).not.toMatch(/\{\w+\}/);
    for (const s of doc().sources!) expect(html).toContain(s.url);
  });

  it("fails the build for missing copy, a stray token, or a step source not in the page's sources", async () => {
    await expect(renderTool(withCopy({ "step.news.title": null }))).rejects.toThrow(/step\.news\.title/);
    await expect(renderTool(withCopy({ "draft.ribbon": "Hello {name}" }))).rejects.toThrow(/uses \{name\}/);
    await expect(renderTool(withCopy({ "step.tip.source": "https://example.com/x" }))).rejects.toThrow(/must also be listed in the page's sources/);
    await expect(renderTool(withCopy({ ctaHref: "http://example.com" }))).rejects.toThrow(/ctaHref/);
  });
});

describe("copy rules", () => {
  const d = doc();
  const card = JSON.parse(readFileSync(`${CMS_DIR}local-news-planner.card.json`, "utf8"));
  const texts = [d.title, d.description, card.description, ...d.copy.map((c) => c.value), ...(d.sources ?? []).map((s) => s.label), ...(d.faqs ?? []).flatMap((f) => [f.question, f.answer])];
  const component = read("src/layouts/components/tools/local-pr-angles/Tool.astro");

  it("has no deadline pegs: no April 15, June 1, BEPS, SDAT, heat wave or calendar dates", async () => {
    const html = await renderTool(SLUG);
    for (const s of [...texts, component, textOf(html)]) for (const w of ["April 15", "June 1", "BEPS", "SDAT", "heat wave", "calendar dates"]) expect(s.toLowerCase(), w).not.toContain(w.toLowerCase());
  });

  it("has no em dashes, arrows, emoji, hype words or question headings", () => {
    for (const s of [...texts, component]) {
      expect(s).not.toMatch(/—/);
      expect(s).not.toContain("→");
      expect(s).not.toMatch(/\p{Extended_Pictographic}/u);
    }
    for (const s of texts) expect(s, s).not.toMatch(/\b(unlock|empower|seamless|game-?changer|supercharge|elevate|leverage|robust)\w*/i);
    for (const c of d.copy.filter((c) => /(Title|title|Eyebrow|heroMark)$/.test(c.key))) expect(c.value, c.key).not.toMatch(/\?\s*$/);
    const n = countWords(words("heroLead"));
    expect(n).toBeGreaterThanOrEqual(35);
    expect(n).toBeLessThanOrEqual(45);
  });

  it("promises no coverage or rankings, quotes Google's current wording, and never promises an email", () => {
    const all = texts.join("\n");
    expect(all).toContain("based on info like how many websites link to your business and how many reviews you have");
    expect(all).toContain("press releases distributed on other sites");
    expect(all).not.toMatch(/links, articles, and directories|guarantee[ds]? coverage|rank(s|ing)? higher|boost your (seo|ranking)/i);
    expect(all).not.toMatch(/we('ll| will) (email|send) you|check your (inbox|email)|sent to your (inbox|email)/i);
    expect(words("f.email.label")).toBe("Your email");
  });

  it("opens the FAQs with the basics, in order", () => {
    expect(d.faqs!.slice(0, 6).map((f) => f.question)).toEqual([
      "What does this tool do?", "Why does local news coverage help a business?", "Which routes are free and which are paid?",
      "How did you check the contacts?", "What if my county has no confirmed contact?", "Does it cost anything?",
    ]);
  });

  it("labels every channel type in the data, and styles with no uppercase, rounding or gradients, all under .lpa", () => {
    for (const i of items) expect(d.copy.some((c) => c.key === channelKey(i.channelType)), i.channelType).toBe(true);
    const style = /<style is:global>([^]*?)<\/style>/.exec(component)![1];
    expect(style).not.toMatch(/text-transform\s*:\s*uppercase|border-radius|gradient/);
    const selectors = style.replace(/\/\*[^]*?\*\//g, "").replace(/@media[^{]*\{/g, "").match(/[^{}]+(?=\{)/g)!.map((x) => x.trim()).filter(Boolean);
    for (const sel of selectors) for (const part of sel.split(/,(?![^(]*\))/)) expect(part.trim(), sel).toMatch(/^\.lpa /);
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


describe("contacts shown to visitors", () => {
  it("every cleaned contact is word for word in the recorded contact, and no researcher note is shown", async () => {
    const { CONTACT_DISPLAY, usableItems } = await import("@/lib/tools/local-pr-angles/plan");
    const raw = (await import("@/lib/tools/local-pr-angles/verified-all.json")).default.verified as any[];
    for (const [key, shown] of Object.entries(CONTACT_DISPLAY)) {
      const [j, org, ch] = key.split("|");
      const rec = raw.find((x) => x.jurisdiction === j && x.org === org && (!ch || x.channelType === ch));
      expect(rec, key).toBeTruthy();
      if (shown !== null) expect(String(rec.contact)).toContain(shown);
    }
    for (const i of usableItems(raw)) {
      expect(String(i.contact ?? ""), `${i.jurisdiction} ${i.org}`).not.toMatch(/\(|\)|\[|\]|shown|protected|general|from homepage|named in/i);
    }
  });
  it("chambers are never paid placements and say whether membership is needed", async () => {
    const { usableItems, membership } = await import("@/lib/tools/local-pr-angles/plan");
    const raw = (await import("@/lib/tools/local-pr-angles/verified-all.json")).default.verified as any[];
    const ch = usableItems(raw).filter((i) => i.kind === "chamber");
    expect(ch.every((i) => i.paid !== true)).toBe(true);
    const fred = ch.find((i) => i.org === "Frederick County Chamber of Commerce")!;
    expect(membership(fred)).toBe("only");
    expect(ch.some((i) => i.org === "Howard County Chamber of Commerce")).toBe(false);
  });
});

describe("names and member news shown to visitors", () => {
  it("no organization name carries research notes", () => {
    for (const event of EVENTS) for (const county of countyNames) {
      const p = plan({ event, county, date: event === "expert" ? "" : "2027-03-15" });
      for (const s of p.steps) for (const h of s.how) expect(h.org, h.org).not.toMatch(/[();]|https?:|page title/i);
      for (const x of p.paid) expect(x.org).not.toMatch(/[();]|https?:/i);
    }
  });
  it("member news uses only chamber pages that talk about sharing news", () => {
    const g = plan({ event: "hire", county: "Garrett County" });
    expect(g.steps.some((s) => s.kind === "chamberNews")).toBe(false);
  });
});
