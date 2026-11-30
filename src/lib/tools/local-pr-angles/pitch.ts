/**
 * Local PR tool (tool: local-pr-angles): one pitch, for one person at one outlet, built around a news peg.
 * Pure and browser-safe, shared by the server render, the browser script and the tests.
 *
 * What the evidence asks of it (mi-research report "Local news coverage for Maryland businesses",
 * "Implications for a free tool"):
 *  - one recipient per pitch, named; never a send list (no function here takes more than one outlet);
 *  - a community-impact sentence that names the town or county, and a named in-house person with times;
 *  - a peg: a dated state deadline, weather "when it happens", or the owner's own news;
 *  - a one-to-one email under about 200 words with the local hook first, no promotional words;
 *  - people news, events and announcements go to the outlet's own pipe, not to a reporter;
 *  - exactly one follow-up, 3 to 7 days later.
 * Nothing here sends anything: the owner copies the text into their own email or the outlet's form.
 */
import { fill } from "../text";
import type { Route } from "./outlets";

// ---- pegs -------------------------------------------------------------------------------------

export const PEG_IDS = ["sdat", "beps", "heat", "cold", "opening", "hiring", "expert", "milestone", "people", "event"] as const;
export type PegId = (typeof PEG_IDS)[number];
/** dated: a fixed state deadline; seasonal: weather, pitched the day it happens; owner: the business's own news. */
export type PegKind = "dated" | "seasonal" | "owner";
/** An extra fact the peg needs from the owner. */
export type PegNeed = "jobs" | "story";
export type PegDef = { kind: PegKind; route: Route; date?: { month: number; day: number }; needs?: PegNeed };

export const PEG_DEFS: Record<PegId, PegDef> = {
  // Form 1 annual report, State Department of Assessments and Taxation: due April 15 (sources in the page).
  sdat: { kind: "dated", route: "news", date: { month: 4, day: 15 } },
  // BEPS benchmarking report to the Maryland Department of the Environment: due June 1 (COMAR 26.28.02.02).
  beps: { kind: "dated", route: "news", date: { month: 6, day: 1 } },
  heat: { kind: "seasonal", route: "news" },
  cold: { kind: "seasonal", route: "news" },
  opening: { kind: "owner", route: "news" },
  hiring: { kind: "owner", route: "news", needs: "jobs" },
  expert: { kind: "owner", route: "news", needs: "story" },
  // An anniversary is an announcement: it goes to the community pipe (report, tool item 9).
  milestone: { kind: "owner", route: "community" },
  people: { kind: "owner", route: "people" },
  event: { kind: "owner", route: "calendar" },
};

/** The tokens each peg's optional pitch line may use. */
export const PEG_LINE_TOKENS: Record<PegId, readonly string[]> = {
  sdat: ["date"], beps: ["date"], heat: [], cold: [], opening: [], hiring: ["jobs", "town"], expert: ["story"], milestone: [], people: [], event: [],
};

export const isPeg = (id: string): id is PegId => (PEG_IDS as readonly string[]).includes(id);

// ---- dates --------------------------------------------------------------------------------------

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad = (n: number) => String(n).padStart(2, "0");
const parts = (iso: string) => {
  const m = ISO.exec(iso);
  if (!m) throw new Error(`Not a calendar date: "${iso}".`);
  return [Number(m[1]), Number(m[2]), Number(m[3])] as const;
};

/** A Date's calendar day where the visitor is, as YYYY-MM-DD. */
export const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** A calendar day plus (or minus) whole days, as YYYY-MM-DD. Never shifted by time zones or clock changes. */
export function addDays(iso: string, n: number): string {
  const [y, m, d] = parts(iso);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** The next time a month and day comes round, today included, as YYYY-MM-DD. */
export function nextDate(month: number, day: number, todayIso: string): string {
  const [y] = parts(todayIso);
  const thisYear = `${y}-${pad(month)}-${pad(day)}`;
  return thisYear >= todayIso ? thisYear : `${y + 1}-${pad(month)}-${pad(day)}`;
}

/** The days to send the one follow-up: 3 to 7 days after the pitch goes out. */
export const FOLLOW_UP = { from: 3, to: 7 } as const;
export function followUpWindow(sentIso: string): { from: string; to: string } {
  return { from: addDays(sentIso, FOLLOW_UP.from), to: addDays(sentIso, FOLLOW_UP.to) };
}

// ---- checks on the words -------------------------------------------------------------------------

/** The length journalists say they want a pitch under (Muck Rack: 69% want under 200 words). */
export const WORD_LIMIT = 200;

/** Words in a text: runs of characters between spaces. */
export function countWords(text: string): number {
  return text.trim() === "" ? 0 : text.trim().split(/\s+/).length;
}

/**
 * Promotional words and phrases that make a pitch read as an advertisement (71% of journalists in
 * Muck Rack's 2026 survey delete overly promotional pitches). Longer phrases are matched first.
 */
export const PROMO_TERMS = [
  "proud to announce", "proud to", "excited", "thrilled", "leading", "industry-leading", "best", "innovative",
  "world-class", "premier", "cutting-edge", "state-of-the-art", "revolutionary", "game-changing", "unparalleled", "#1",
] as const;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const PROMO = new RegExp(
  `(?<![\\w-])(?:${[...PROMO_TERMS].sort((a, b) => b.length - a.length).map(escape).join("|")})(?![\\w-])`,
  "gi",
);

/** The promotional terms in a text, lowercased, each once, in order of first use. */
export function promoFlags(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(PROMO), (m) => m[0].toLowerCase()))];
}

// ---- the form -------------------------------------------------------------------------------------

export const FIELDS = [
  "peg", "outlet", "reporter", "yourName", "business", "headline", "newsLine", "town", "impact",
  "person", "role", "when", "photos", "jobs", "story", "contact",
] as const;
export type Field = (typeof FIELDS)[number];
export const PHOTO_CHOICES = ["photos", "video", "none"] as const;
export type Photos = (typeof PHOTO_CHOICES)[number];

export type PitchInput = {
  peg: string;
  /** The picked outlet's id ("" when none). */
  outlet: string;
  reporter: string;
  yourName: string;
  business: string;
  headline: string;
  newsLine: string;
  town: string;
  impact: string;
  person: string;
  role: string;
  when: string;
  photos: string;
  jobs: string;
  story: string;
  contact: string;
  exclusive: boolean;
};

/** Why a field stops the pitch: left empty, the impact sentence names no place, or the job count is not a number. */
export type FieldError = "required" | "place" | "jobs";
export type Errors = Partial<Record<Field, FieldError>>;

const blank = (s: string | undefined) => !s || s.trim() === "";

/** Short forms of a county's name a sentence may use: "Frederick County" also matches "Frederick". */
export function placeNames(town: string, county: string): string[] {
  const names = [town, county, county.replace(/\s+County$/i, "").replace(/\s+City$/i, "")];
  return [...new Set(names.map((n) => n.trim()).filter((n) => n.length > 1))];
}

/** True when the sentence names the town or the county (whole words, any case). */
export function namesPlace(sentence: string, town: string, county: string): boolean {
  return placeNames(town, county).some((n) => new RegExp(`(?<![\\w])${escape(n)}(?![\\w])`, "i").test(sentence));
}

/** Every reason the pitch cannot be built yet, by field. Empty when it can. */
export function validate(input: PitchInput, county: string): Errors {
  const out: Errors = {};
  const peg = isPeg(input.peg) ? PEG_DEFS[input.peg] : null;
  if (!peg) out.peg = "required";
  if (blank(input.outlet)) out.outlet = "required";
  // A reporter or desk is named only for news; community, people and calendar items go to the outlet's pipe.
  if (peg?.route === "news" && blank(input.reporter)) out.reporter = "required";
  for (const f of ["yourName", "business", "headline", "newsLine", "town", "impact", "person", "role", "when"] as const) {
    if (blank(input[f])) out[f] = "required";
  }
  if (!out.impact && !blank(input.town) && !namesPlace(input.impact, input.town, county)) out.impact = "place";
  if (!(PHOTO_CHOICES as readonly string[]).includes(input.photos)) out.photos = "required";
  if (peg?.needs === "jobs") {
    if (blank(input.jobs)) out.jobs = "required";
    else if (!/^\d{1,6}$/.test(input.jobs.trim().replace(/,/g, "")) || Number(input.jobs.trim().replace(/,/g, "")) < 1) out.jobs = "jobs";
  }
  if (peg?.needs === "story" && blank(input.story)) out.story = "required";
  return out;
}

// ---- building the text --------------------------------------------------------------------------

/** Copy templates the pitch is built from, with the tokens each may use. */
export const PITCH_TOKENS = {
  "pitch.subject": ["town", "headline"],
  "pitch.greeting": ["name"],
  "pitch.person": ["person", "role", "when"],
  "pitch.photos.photos": [],
  "pitch.photos.video": [],
  "pitch.exclusive": ["outlet"],
  "pitch.context": ["fact", "source"],
  "pitch.signoff": ["yourName", "business", "contact"],
  "submit.person": ["person", "role", "when"],
} as const;
export type PitchKey = keyof typeof PITCH_TOKENS;
export const PITCH_KEYS = Object.keys(PITCH_TOKENS) as PitchKey[];
export type PitchCopy = Record<PitchKey, string>;

export type PitchContext = {
  /** The picked county's full name. */
  county: string;
  /** The picked outlet's name. */
  outletName: string;
  /** The peg's own line from copy (unfilled), if it has one. */
  pegLine?: string;
  /** The peg's next date, already formatted, for a dated peg. */
  pegDate?: string;
  /** An optional local figure and its source line. */
  context?: { fact: string; source: string } | null;
};

export type Pitch = { route: Route; subject: string; body: string; words: number; flags: string[] };

/** A sentence as written, with a full stop added when it has no closing mark. */
export function sentence(s: string): string {
  const t = s.trim().replace(/\s+/g, " ");
  return t === "" || /[.!?]["'”’)]?$/.test(t) ? t : `${t}.`;
}

const paragraph = (...lines: Array<string | null | undefined | false>) => lines.filter((l): l is string => !!l && l.trim() !== "").join(" ");

/**
 * The subject and text for one recipient, or the field errors that stop it. A news peg gives a
 * one-to-one email to the named reporter or desk; any other gives a submission for the outlet's
 * community, people-news or calendar pipe (no greeting, no exclusive offer).
 */
export function buildPitch(input: PitchInput, t: PitchCopy, ctx: PitchContext): { ok: true; pitch: Pitch } | { ok: false; errors: Errors } {
  const errors = validate(input, ctx.county);
  if (Object.keys(errors).length) return { ok: false, errors };
  const peg = PEG_DEFS[input.peg as PegId];
  const news = peg.route === "news";
  const town = input.town.trim();
  const jobs = input.jobs.trim().replace(/,/g, "");
  const pegLine = ctx.pegLine ? sentence(fill(ctx.pegLine, Object.fromEntries(PEG_LINE_TOKENS[input.peg as PegId].map((k) => [k, k === "date" ? (ctx.pegDate ?? "") : k === "jobs" ? jobs : k === "town" ? town : input.story.trim()])))) : null;
  const person = { person: input.person.trim(), role: input.role.trim(), when: input.when.trim() };
  const photos = input.photos === "photos" ? t["pitch.photos.photos"] : input.photos === "video" ? t["pitch.photos.video"] : null;

  const blocks = [
    news ? fill(t["pitch.greeting"], { name: input.reporter.trim() }) : null,
    // The local hook comes first: who in which town is affected.
    paragraph(sentence(input.impact), sentence(input.newsLine)),
    paragraph(pegLine, ctx.context ? fill(t["pitch.context"], { fact: ctx.context.fact, source: ctx.context.source }) : null),
    paragraph(
      sentence(fill(t[news ? "pitch.person" : "submit.person"], person)),
      photos,
      news && input.exclusive ? fill(t["pitch.exclusive"], { outlet: ctx.outletName }) : null,
    ),
    fill(t["pitch.signoff"], { yourName: input.yourName.trim(), business: input.business.trim(), contact: input.contact.trim() })
      .split("\n").map((l) => l.trim()).filter(Boolean).join("\n"),
  ];
  const body = blocks.filter((b): b is string => !!b && b.trim() !== "").join("\n\n");
  const subject = fill(t["pitch.subject"], { town, headline: input.headline.trim().replace(/\s+/g, " ") });
  return { ok: true, pitch: { route: peg.route, subject, body, words: countWords(body), flags: promoFlags(`${subject}\n${body}`) } };
}
