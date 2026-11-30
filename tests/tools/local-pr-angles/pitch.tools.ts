import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ToolPage } from "../../../src/lib/tools/content";
import { counties, countyByFips } from "../../../src/lib/tools/data";
import {
  CHANNEL_TYPES, ROUTES, STATUSES, directoryProblems, isEmail, isHttps, isThin, outletDirectory, outletsFor, rowView,
  type Directory, type RowLabels,
} from "../../../src/lib/tools/local-pr-angles/outlets";
import {
  FOLLOW_UP, PEG_DEFS, PEG_IDS, PROMO_TERMS, WORD_LIMIT, addDays, buildPitch, countWords, followUpWindow, localDay,
  namesPlace, nextDate, promoFlags, validate, type PitchContext, type PitchInput,
} from "../../../src/lib/tools/local-pr-angles/pitch";
import { buildSetup } from "../../../src/lib/tools/local-pr-angles/setup";
import { CMS_DIR, fixture, renderTool, textOf } from "../harness";

const SLUG = "local-pr-angles";
const doc = () => fixture(SLUG);
const words = (k: string) => doc().copy.find((c) => c.key === k)!.value;
const built = () => buildSetup(doc());
const pitchCopy = () => built().pitchCopy;
const withCopy = (changes: Record<string, string | null>, base: ToolPage = doc()): ToolPage => {
  const kept = base.copy.filter((c) => !(c.key in changes) || changes[c.key] !== null).map((c) => (c.key in changes ? { ...c, value: changes[c.key]! } : c));
  const added = Object.entries(changes).filter(([k, v]) => v !== null && !base.copy.some((c) => c.key === k)).map(([key, value], i) => ({ _key: `x${i}`, key, value: value! }));
  return { ...base, copy: [...kept, ...added] };
};
const FRED = "021";
const fredName = countyByFips(FRED)!.name;

/** A complete news pitch for The Frederick News-Post. */
const good = (over: Partial<PitchInput> = {}): PitchInput => ({
  peg: "hiring", outlet: "frederick-news-post", reporter: "Ryan Marshall", yourName: "Dana Smith", business: "Smith Heating",
  headline: "Smith Heating adds 12 jobs", newsLine: "We are hiring 12 technicians this spring at our shop on Market Street", town: "Frederick",
  impact: "Twelve families in Frederick will have a new full-time paycheck by April", person: "Dana Smith", role: "owner",
  when: "weekdays from 8 a.m. to noon", photos: "photos", jobs: "12", story: "", contact: "301-555-0100", exclusive: false,
  ...over,
});
const ctx = (over: Partial<PitchContext> = {}): PitchContext => ({ county: fredName, outletName: "The Frederick News-Post", ...over });

describe("required fields", () => {
  const empty: PitchInput = {
    peg: "", outlet: "", reporter: "", yourName: "", business: "", headline: "", newsLine: "", town: "", impact: "",
    person: "", role: "", when: "", photos: "", jobs: "", story: "", contact: "", exclusive: false,
  };

  it("an empty form names every required part and builds nothing", () => {
    const e = validate(empty, fredName);
    for (const f of ["peg", "outlet", "yourName", "business", "headline", "newsLine", "town", "impact", "person", "role", "when", "photos"] as const) expect(e[f], f).toBe("required");
    expect(e.contact).toBeUndefined();
    const r = buildPitch(empty, pitchCopy(), ctx());
    expect(r.ok).toBe(false);
  });

  it("a complete form builds, and each missing required part alone stops it", () => {
    expect(validate(good(), fredName)).toEqual({});
    expect(buildPitch(good(), pitchCopy(), ctx()).ok).toBe(true);
    for (const f of ["outlet", "reporter", "yourName", "business", "headline", "newsLine", "town", "impact", "person", "role", "when", "photos"] as const) {
      const r = buildPitch(good({ [f]: "   " }), pitchCopy(), ctx());
      expect(r.ok, f).toBe(false);
      if (!r.ok) expect(r.errors[f], f).toBe("required");
    }
    expect(validate(good({ photos: "lots" }), fredName).photos).toBe("required");
    expect(validate(good({ peg: "press-release" }), fredName).peg).toBe("required");
  });

  it("the community-impact sentence must name the town or the county", () => {
    expect(validate(good({ impact: "Twelve families will have a new paycheck" }), fredName).impact).toBe("place");
    expect(validate(good({ impact: "Twelve families in Frederick County will have a new paycheck" }), fredName).impact).toBeUndefined();
    expect(validate(good({ town: "Walkersville", impact: "Twelve families across frederick will have a new paycheck" }), fredName).impact).toBeUndefined();
    expect(validate(good({ town: "Walkersville", impact: "Twelve Walkersville families get a new paycheck" }), fredName).impact).toBeUndefined();
    // Whole words only: "Frederickson" is not Frederick.
    expect(namesPlace("The Frederickson family", "Thurmont", fredName)).toBe(false);
    expect(namesPlace("People in Baltimore lose power", "Hampden", "Baltimore City")).toBe(true);
  });

  it("a reporter or desk is required for news only", () => {
    for (const peg of PEG_IDS) {
      const e = validate(good({ peg, reporter: "", jobs: "12", story: "the county's new budget" }), fredName);
      expect(e.reporter === "required", peg).toBe(PEG_DEFS[peg].route === "news");
    }
  });

  it("hiring needs a whole number of jobs; responding to the news needs the story", () => {
    expect(validate(good({ jobs: "" }), fredName).jobs).toBe("required");
    for (const bad of ["twelve", "0", "-3", "4.5"]) expect(validate(good({ jobs: bad }), fredName).jobs, bad).toBe("jobs");
    expect(validate(good({ jobs: "1,200" }), fredName).jobs).toBeUndefined();
    expect(validate(good({ peg: "opening", jobs: "" }), fredName).jobs).toBeUndefined();
    expect(validate(good({ peg: "expert", story: "" }), fredName).story).toBe("required");
    expect(validate(good({ peg: "expert", story: "The News-Post's March 3 story on the heat wave" }), fredName)).toEqual({});
  });
});

describe("the pitch text", () => {
  const build = (over: Partial<PitchInput> = {}, c: Partial<PitchContext> = {}) => {
    const input = good(over);
    const pegLine = built().pegs.find((p) => p.id === input.peg)?.line;
    const r = buildPitch(input, pitchCopy(), ctx({ pegLine, ...c }));
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    return r.pitch;
  };

  it("is addressed to the one named reporter and opens with the local hook", () => {
    const p = build();
    const lines = p.body.split("\n");
    expect(lines[0]).toBe("Hello Ryan Marshall,");
    expect(lines[2].startsWith("Twelve families in Frederick will have a new full-time paycheck by April.")).toBe(true);
    expect(p.subject).toBe("Frederick: Smith Heating adds 12 jobs");
    expect(p.body).toContain("Dana Smith, owner, can talk with you weekdays from 8 a.m. to noon.");
    expect(p.body).toContain("That is 12 jobs in Frederick.");
    expect(p.body).toContain("301-555-0100");
    expect(p.body).not.toMatch(/\{\w+\}/);
  });

  it("counts words live and stays under the limit with plain input; the template itself has no sales words", () => {
    const p = build();
    expect(p.words).toBe(countWords(p.body));
    expect(p.words).toBeLessThan(WORD_LIMIT);
    expect(p.flags).toEqual([]);
    expect(countWords("")).toBe(0);
    expect(countWords("  one\ntwo   three\n\n")).toBe(3);
    expect(WORD_LIMIT).toBe(200);
  });

  it("flags promotional words in what the owner wrote, the required ones included", () => {
    for (const w of ["proud to announce", "leading", "best", "innovative", "excited"]) expect(PROMO_TERMS).toContain(w);
    const p = build({ newsLine: "We are proud to announce Frederick's best, most innovative shop. We're excited!" });
    expect(p.flags).toEqual(["proud to announce", "best", "innovative", "excited"]);
    expect(promoFlags("The LEADING cause; a #1 seller")).toEqual(["leading", "#1"]);
    // Whole words only.
    expect(promoFlags("misleading, bestow, excitedly, proudly")).toEqual([]);
  });

  it("puts a dated peg's date and an optional figure with its source line in the pitch", () => {
    const sdat = built().pegs.find((p) => p.id === "sdat")!;
    const p = build({ peg: "sdat", jobs: "" }, { pegLine: sdat.line, pegDate: "April 15, 2027", context: { fact: "Census Bureau estimates show 40% of homes.", source: "U.S. Census Bureau, table B25034" } });
    expect(p.body).toContain("April 15, 2027");
    expect(p.body).toContain("Census Bureau estimates show 40% of homes. Source: U.S. Census Bureau, table B25034.");
  });

  it("offers an exclusive only when asked, and only in a news pitch", () => {
    expect(build().body).not.toContain("first and have not sent it");
    expect(build({ exclusive: true }).body).toContain("I am offering this story to The Frederick News-Post first and have not sent it to any other outlet.");
    const community = build({ peg: "milestone", exclusive: true, reporter: "" });
    expect(community.body).not.toContain("offering this story");
  });

  it("a community, people or calendar item is a submission, not a letter to a reporter", () => {
    for (const peg of ["milestone", "people", "event"] as const) {
      const p = build({ peg, reporter: "" });
      expect(p.route).toBe(PEG_DEFS[peg].route);
      expect(p.body).not.toMatch(/^Hello/);
      expect(p.body.startsWith("Twelve families in Frederick")).toBe(true);
      expect(p.body).toContain("For questions, contact Dana Smith, owner, weekdays from 8 a.m. to noon.");
    }
    expect(build().route).toBe("news");
  });

  it("drops an empty contact line instead of leaving a blank", () => {
    const p = build({ contact: "" });
    expect(p.body.endsWith("Thank you,\nDana Smith\nSmith Heating")).toBe(true);
  });
});

describe("routing", () => {
  const fred = (route: (typeof ROUTES)[number]) => outletsFor(FRED, route);

  it("each peg routes news to reporters and announcements, people news and events to their own pipes", () => {
    expect(PEG_IDS.filter((p) => PEG_DEFS[p].route === "news")).toEqual(["sdat", "beps", "heat", "cold", "opening", "hiring", "expert"]);
    expect(PEG_DEFS.milestone.route).toBe("community");
    expect(PEG_DEFS.people.route).toBe("people");
    expect(PEG_DEFS.event.route).toBe("calendar");
  });

  it("news lists only news channels, the business reporter first", () => {
    const fnp = fred("news").find((m) => m.outlet.id === "frederick-news-post")!;
    expect(fnp.channels.map((c) => c.type)).toEqual(["businessDesk", "newsTip", "pressRelease"]);
    for (const m of fred("news")) for (const c of m.channels) expect(["businessDesk", "newsTip", "pressRelease"]).toContain(c.type);
  });

  it("community, people and calendar items go to those channels, falling back to community news only where an outlet has none", () => {
    const community = fred("community");
    expect(community.map((m) => m.outlet.id)).toEqual(["frederick-news-post"]);
    expect(community[0].channels.map((c) => c.email)).toEqual(["community@newspost.com"]);

    const people = fred("people");
    const byId = Object.fromEntries(people.map((m) => [m.outlet.id, m.channels.map((c) => c.type)]));
    expect(byId["daily-record"]).toEqual(["people"]);
    expect(byId["frederick-news-post"]).toEqual(["community"]);

    const calendar = Object.fromEntries(fred("calendar").map((m) => [m.outlet.id, m.channels.map((c) => c.type)]));
    expect(calendar["frederick-news-post"]).toEqual(["calendar"]);
    expect(calendar["daily-record"]).toEqual(["calendar"]);

    // Patch is self-serve: community and calendar, never a reporter pitch.
    const patch = outletDirectory.outlets.filter((o) => o.kind === "patch");
    expect(patch.length).toBeGreaterThan(0);
    for (const o of patch) for (const c of o.channels) expect(["community", "calendar"]).toContain(c.type);
  });

  it("lists local outlets before regional and statewide ones, and never the same outlet twice", () => {
    for (const c of counties) {
      for (const r of ROUTES) {
        const list = outletsFor(c.fips, r);
        const order = { local: 0, regional: 1, statewide: 2 } as const;
        for (let i = 1; i < list.length; i++) expect(order[list[i - 1].outlet.scope]).toBeLessThanOrEqual(order[list[i].outlet.scope]);
        expect(new Set(list.map((m) => m.outlet.id)).size).toBe(list.length);
      }
    }
  });

  it("thin-coverage counties, Caroline and Prince George's among them, get regional papers, TV and statewide outlets", () => {
    for (const f of ["011", "033"]) expect(isThin(f)).toBe(true);
    const caroline = outletsFor("011", "news").map((m) => m.outlet.id);
    expect(caroline).toEqual(expect.arrayContaining(["star-democrat", "wboc-16", "daily-record"]));
    expect(isThin(FRED)).toBe(false);
  });
});

describe("follow-up and dates", () => {
  it("the one follow-up falls 3 to 7 days after sending, across month and year ends", () => {
    expect(FOLLOW_UP).toEqual({ from: 3, to: 7 });
    expect(followUpWindow("2026-11-30")).toEqual({ from: "2026-12-03", to: "2026-12-07" });
    expect(followUpWindow("2026-12-29")).toEqual({ from: "2027-01-01", to: "2027-01-05" });
    expect(followUpWindow("2028-02-26")).toEqual({ from: "2028-02-29", to: "2028-03-04" });
    // A clock change (March 8, 2026 in Maryland) shifts nothing.
    expect(followUpWindow("2026-03-06")).toEqual({ from: "2026-03-09", to: "2026-03-13" });
    expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
    expect(() => addDays("Nov 30", 3)).toThrow();
  });

  it("a dated peg's next date is this year's until it passes, then next year's", () => {
    expect(nextDate(4, 15, "2026-11-30")).toBe("2027-04-15");
    expect(nextDate(4, 15, "2027-04-15")).toBe("2027-04-15");
    expect(nextDate(6, 1, "2027-04-16")).toBe("2027-06-01");
    expect(localDay(new Date(2026, 10, 30, 23, 59))).toBe("2026-11-30");
  });
});

describe("dated pegs", () => {
  it("SDAT and BEPS carry their dates, an official source listed in the page's sources, and the trades they fit", () => {
    const { pegs } = built();
    const urls = doc().sources!.map((s) => s.url);
    for (const p of pegs.filter((x) => x.kind === "dated")) {
      expect(isHttps(p.source), p.id).toBe(true);
      expect(urls).toContain(p.source);
      expect(p.trades.length).toBeGreaterThan(0);
      expect(p.date).toBeDefined();
      expect(p.line).toContain("{date}");
    }
    expect(PEG_DEFS.sdat.date).toEqual({ month: 4, day: 15 });
    expect(PEG_DEFS.beps.date).toEqual({ month: 6, day: 1 });
    expect(words("peg.sdat.detail")).toContain("April 15");
    expect(words("peg.beps.detail")).toContain("June 1");
    expect(new URL(pegs.find((p) => p.id === "sdat")!.source!).hostname).toBe("dat.maryland.gov");
    expect(new URL(pegs.find((p) => p.id === "beps")!.source!).hostname).toBe("regs.maryland.gov");
    // Weather pegs fit heating and cooling; the owner's own news fits every trade.
    for (const id of ["heat", "cold"]) expect(pegs.find((p) => p.id === id)!.trades).toEqual(["1"]);
    for (const p of pegs.filter((x) => x.kind === "owner")) expect(p.trades).toEqual([]);
  });
});

describe("outlet directory", () => {
  const fips = counties.map((c) => c.fips);

  it("has no problems: valid ids, kinds, statuses, months and https URLs or emails", () => {
    expect(directoryProblems(outletDirectory, fips)).toEqual([]);
    expect(outletDirectory.outlets.length).toBeGreaterThanOrEqual(20);
    for (const o of outletDirectory.outlets) {
      expect(STATUSES).toContain(o.status);
      expect(o.lastChecked).toBe("2026-11");
      expect(isHttps(o.sourceUrl)).toBe(true);
      for (const c of o.channels) {
        expect(CHANNEL_TYPES).toContain(c.type);
        expect(c.email ? isEmail(c.email) : isHttps(c.url), `${o.id} ${c.label}`).toBe(true);
      }
    }
  });

  it("catches a duplicate id, a bad address, a bad county and a missing status", () => {
    const o = outletDirectory.outlets[0];
    const bad: Directory = {
      ...outletDirectory,
      outlets: [o, { ...o, counties: ["999"], status: "maybe" as any, lastChecked: "Nov 2026", channels: [{ type: "newsTip", label: "x", email: "not-an-email" }, { type: "newsTip", label: "y", url: "http://example.com" }, { type: "fax" as any, label: "z" }] }],
    };
    const problems = directoryProblems(bad, fips).join("\n");
    for (const p of ["appears twice", '"999" is not a Maryland county', 'unknown status "maybe"', 'lastChecked "Nov 2026"', '"not-an-email" is not an email', '"http://example.com" is not an https URL', 'unknown type "fax"', "needs exactly one of email or url"]) expect(problems).toContain(p);
  });

  it("every Maryland county and Baltimore City has at least one outlet, and at least one for news", () => {
    expect(fips).toHaveLength(24);
    expect(fips).toContain("510");
    for (const f of fips) {
      expect(outletDirectory.outlets.some((o) => o.counties.includes(f)), f).toBe(true);
      expect(outletsFor(f, "news").length, f).toBeGreaterThan(0);
    }
  });

  it("leaves out what the research found dead, parked or wrong, and flags what it could not confirm", () => {
    const all = JSON.stringify(outletDirectory.outlets);
    for (const gone of ["cbs4denver", "themocoshow.com", "oceancitytoday.net", "thedagger.com", "Bay Weekly", "Laurel Leader", "Bowie Blade", "Brunswick Citizen"]) expect(all).not.toContain(gone);
    const unverified = outletDirectory.outlets.filter((o) => o.status === "unverified").map((o) => o.id);
    expect(unverified).toEqual(expect.arrayContaining(["herald-mail", "cumberland-times-news"]));
    const labels: RowLabels = { status: { confirmed: "C", contactPage: "P", unverified: "U" }, channel: Object.fromEntries(CHANNEL_TYPES.map((c) => [c, c])) as RowLabels["channel"], checkedOn: "{status}, {date}" };
    for (const m of outletsFor("043", "news")) expect(rowView(m, labels, (s) => s).warn).toBe(m.outlet.status === "unverified");
  });

  it("names paid options only as warnings, never as a channel", () => {
    const all = JSON.stringify(outletDirectory.outlets.flatMap((o) => o.channels));
    expect(all).not.toMatch(/commercial|BTM Business Connect|feature it/i);
  });
});

describe("copy rules", () => {
  const d = doc();
  const texts = [
    d.title, d.description, ...d.copy.map((c) => c.value), ...(d.sources ?? []).map((s) => s.label), ...(d.faqs ?? []).flatMap((f) => [f.question, f.answer]),
    JSON.parse(readFileSync(`${CMS_DIR}local-pr-angles.card.json`, "utf8")).description,
    ...outletDirectory.outlets.flatMap((o) => [o.name, o.covers, o.notes ?? "", ...(o.rules ?? []), ...o.channels.flatMap((c) => [c.label, ...(c.rules ?? [])])]),
  ];
  const component = readFileSync(new URL("../../../src/layouts/components/tools/local-pr-angles/Tool.astro", import.meta.url), "utf8");
  const HYPE = /\b(unlock|empower|seamless|game-?changer|supercharge|elevate|leverage|robust)\w*/i;

  it("has no em dashes, arrows, emoji or hype words, in copy, outlet data or markup", () => {
    for (const s of [...texts, component]) {
      expect(s).not.toMatch(/—/);
      expect(s).not.toContain("→");
      expect(s).not.toMatch(/\p{Extended_Pictographic}/u);
    }
    for (const s of texts) expect(s, s).not.toMatch(HYPE);
  });

  it("headings are statements, not questions, and the hero lead runs about 40 words", () => {
    for (const c of d.copy.filter((c) => /(Title|heroTitle|Eyebrow|\.label)$/.test(c.key))) expect(c.value, c.key).not.toMatch(/\?\s*$/);
    const n = countWords(words("heroLead"));
    expect(n).toBeGreaterThanOrEqual(35);
    expect(n).toBeLessThanOrEqual(45);
  });

  it("spells out SDAT, BEPS and MDE the first time the tool uses them", () => {
    const order = PEG_IDS.flatMap((id) => [words(`peg.${id}.label`), words(`peg.${id}.detail`)]).join(" ");
    for (const a of ["SDAT", "BEPS", "MDE"]) expect(order.indexOf(a), a).toBe(order.indexOf(`(${a})`) + 1);
  });

  it("makes no coverage, pickup-rate or ranking promises, and quotes Google's current wording only", () => {
    const all = texts.join("\n");
    expect(all).not.toMatch(/links, articles, and directories/);
    expect(all).not.toMatch(/pick-?up rate|guarantee[ds]? (coverage|placement)|rank(s|ing)? higher|boost your (seo|ranking)/i);
    expect(all).toContain("based on info like how many websites link to your business and how many reviews you have");
    expect(all).toContain("press releases distributed on other sites");
    const urls = d.sources!.map((s) => s.url);
    expect(urls).toContain("https://support.google.com/business/answer/7091?hl=en");
    expect(urls).toContain("https://developers.google.com/search/docs/essentials/spam-policies");
  });

  it("labels the survey figures as surveys by PR-software companies, and every source is https", () => {
    const faq = d.faqs!.find((f) => f.question.startsWith("What should a pitch include"))!.answer;
    expect(faq).toMatch(/survey of journalists by a PR-software company/);
    expect(words("outAi")).toContain("53%");
    expect(words("outStop")).toContain("46%");
    for (const s of d.sources!) expect(isHttps(s.url), s.url).toBe(true);
    for (const k of ["outletIntro", "f.impact.hint"]) expect(words(k)).toContain("Muck Rack");
  });

  it("opens the FAQs with the basics, in order", () => {
    const q = d.faqs!.map((f) => f.question);
    expect(q.slice(0, 6)).toEqual([
      "What does this tool do?", "Why does local news coverage help a business?", "How do I choose the outlet?",
      "What should a pitch include?", "When and how should I follow up?", "What does it cost?",
    ]);
    expect(d.faqs![5].answer).toMatch(/free/);
  });

  it("styles with no uppercase letter-spaced labels, rounded corners or gradients", () => {
    const style = /<style is:global>([^]*?)<\/style>/.exec(component)![1];
    expect(style).not.toMatch(/text-transform\s*:\s*uppercase|border-radius\s*:\s*(?!0)|gradient/);
    // Global so script-built rows are styled, so every rule sits under the tool's root class.
    const selectors = style.replace(/\/\*[^]*?\*\//g, "").replace(/@media[^{]*\{/g, "").match(/[^{}]+(?=\{)/g)!.map((x) => x.trim()).filter(Boolean);
    expect(selectors.length).toBeGreaterThan(20);
    for (const sel of selectors) for (const part of sel.split(/,(?![^(]*\))/)) expect(part.trim(), sel).toMatch(/^\.lpa /);
  });

  it("keeps the card's ids and link, with a 70 to 160 character description", () => {
    const card = JSON.parse(readFileSync(`${CMS_DIR}local-pr-angles.card.json`, "utf8"));
    expect(card._id).toBe("integration-tool-local-pr-angles");
    expect(card.link).toBe("/tools/local-pr-angles");
    expect(card.title).toBe(d.title);
    expect(card.description.length).toBeGreaterThanOrEqual(70);
    expect(card.description.length).toBeLessThanOrEqual(160);
    expect(d.description.length).toBeGreaterThanOrEqual(70);
    expect(d.description.length).toBeLessThanOrEqual(160);
  });
});

describe("render", () => {
  it("renders the four steps, the pegs, the first county's news outlets and the form from the CMS document", async () => {
    const html = await renderTool(SLUG);
    const text = textOf(html);
    for (const k of ["pickTitle", "pegTitle", "outletTitle", "formTitle", "outTitle", "buildButton", "rulesTitle", "ctaText", "sourcesLabel", "outAi", "outStop", "f.impact.label", "f.person.label"]) expect(text, k).toContain(words(k));
    for (const p of built().pegs) expect(text).toContain(p.label);
    // Allegany County (001) is first: thin coverage, and its news outlets.
    const first = counties[0];
    expect(isThin(first.fips)).toBe(true);
    for (const m of outletsFor(first.fips, "news")) expect(text).toContain(m.outlet.name);
    expect(html).toMatch(/<p class="lpa-thin" data-lpa-thin>/);
    expect(text).not.toMatch(/\{\w+\}/);
    expect(html).toContain('data-tool-props="lpa"');
    expect(html).toContain('aria-busy="false"');
    expect(html).toContain('class="tl-table tl-table-stack lpa-table"');
    for (const s of doc().sources!) expect(html).toContain(s.url.replace(/&/g, "&amp;"));
  });

  it("offers one outlet at a time: radios, never a multi-select or checkbox list, and nothing that sends", async () => {
    const html = await renderTool(SLUG);
    const outletInputs = html.match(/<input[^>]*name="lpa-outlet"[^>]*>/g)!;
    expect(outletInputs.length).toBeGreaterThan(0);
    for (const i of outletInputs) expect(i).toContain('type="radio"');
    expect(html).not.toMatch(/<select[^>]*multiple/);
    expect(html).not.toMatch(/type="checkbox"[^>]*name="lpa-outlet"/);
    expect(html).not.toMatch(/<form[^>]*action=/);
    expect(html).not.toMatch(/fetch\(\s*["'`]\/api/);
  });

  it("warns on an unverified outlet in the table", async () => {
    const html = await renderTool(SLUG);
    // Cumberland Times-News (Allegany) could not be confirmed.
    const row = /<tr data-outlet="cumberland-times-news"[^]*?<\/tr>/.exec(html)![0];
    expect(textOf(row)).toContain(words("unverifiedWarn"));
    const confirmed = /<tr data-outlet="daily-record"[^]*?<\/tr>/.exec(html)![0];
    expect(textOf(confirmed)).not.toContain(words("unverifiedWarn"));
  });

  it("fails the build for missing copy, a stray token, a peg source not in sources, a bad trade list or a bad link", async () => {
    await expect(renderTool(withCopy({ "peg.hiring.label": null }))).rejects.toThrow(/missing copy: .*peg\.hiring\.label/);
    await expect(renderTool(withCopy({ "pitch.greeting": "Hi {name} in {county}," }))).rejects.toThrow(/uses \{county\}/);
    await expect(renderTool(withCopy({ "peg.sdat.source": "https://example.com/sdat" }))).rejects.toThrow(/must also be listed in the page's sources/);
    await expect(renderTool(withCopy({ "peg.sdat.source": null }))).rejects.toThrow(/peg\.sdat\.source/);
    await expect(renderTool(withCopy({ "peg.beps.trades": "1, 99" }))).rejects.toThrow(/peg\.beps\.trades/);
    await expect(renderTool(withCopy({ "peg.opening.trades": "1" }))).rejects.toThrow(/peg\.opening\.trades/);
    await expect(renderTool(withCopy({ "config.minHomes": "lots" }))).rejects.toThrow(/config\.minHomes/);
    await expect(renderTool(withCopy({ trade1Angles: "roofs" }))).rejects.toThrow(/trade1Angles/);
    await expect(renderTool(withCopy({ ctaHref: "http://example.com" }))).rejects.toThrow(/ctaHref/);
    await expect(renderTool(withCopy({ rule2: null, rule3: null, rule4: null, rule5: null, rule6: null }))).rejects.toThrow(/rule/);
  });
});
