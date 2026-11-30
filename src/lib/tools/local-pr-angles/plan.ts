/**
 * Local news plan (tool: local-pr-angles). From four answers (what is happening, county, business
 * name, date) it builds a short ordered plan of free routes into local news, each with why it works,
 * the exact contact checked on the organization's own page, an editable draft where something must
 * be written, and the benefit. Paid routes are listed apart and never become a step.
 *
 * The only contacts are the verified items of mi-research's verified/all.json, copied unchanged into
 * ./verified-all.json. `usableItems` keeps those the research allows: status "verified"; news only
 * with a publishing proof; Baltimore Brew left out (its site returned 502 on re-check). Nothing here
 * adds, infers or edits an address, form or rule. Pure and browser-safe: the component hands the
 * usable items to its script, which builds the plan with these same functions.
 */
import { formatDate } from "../format";
import { fill } from "../text";

// ---- the verified items --------------------------------------------------------------------------

export type RawItem = {
  jurisdiction: string;
  kind: string;
  org: string;
  channelType: string;
  url: string;
  contact: string | null;
  quote: string;
  paid: boolean | null;
  publishingProof: string | null;
  fetched: string;
  status: string;
};

/** A verified item as the tool uses it: unchanged fields, plus its index in all.json's "verified" list. */
export type Item = Omit<RawItem, "status" | "publishingProof"> & { id: number; proof: boolean };

export const KINDS = ["news", "chamber", "econdev", "liquor", "patch"] as const;
/** Organizations the research re-checked and dropped. */
export const EXCLUDED_ORGS: readonly RegExp[] = [/^Baltimore Brew\b/];

/**
 * Items whose page shows no way to send news or request an event (a general address, a members'
 * list, a news listing with no instructions, or one staff member's address taken from a release).
 */
export const NOT_A_ROUTE: readonly string[] = [
  "Baltimore County|Towson Chamber of Commerce",
  "Anne Arundel County|Greater Severna Park and Arnold Chamber of Commerce",
  "Howard County|Howard County Chamber of Commerce",
  "Prince George's County|Prince George's County Economic Development Corporation (PGCEDC)",
];

/**
 * Contacts as visitors see them. Some recorded contacts carry the researchers' notes; these show only
 * the phone, email or address the page itself gave (each value appears word for word in the recorded
 * contact; a test checks this). Null means the page itself is the way in (a form on that page).
 */
export const CONTACT_DISPLAY: Readonly<Record<string, string | null>> = {
  "Montgomery County|WTOP": "202-895-5000",
  "Prince George's County|WTOP": "202-895-5000",
  "Frederick County|The Frederick News-Post|calendar": null,
  "Frederick County|Frederick County Chamber of Commerce": "301.662.4164",
  "Washington County|City of Hagerstown Planning & Economic Development": "dped@hagerstownmd.org",
  "Calvert County|Calvert County Chamber of Commerce": null,
  "St. Mary's County|St. Mary's County Department of Economic Development": "ded@stmaryscountymd.gov",
  "Worcester County|Greater Ocean City Chamber of Commerce": "info@oceancity.org",
};
const displayKey = (x: Pick<RawItem, "jurisdiction" | "org" | "channelType">) =>
  [`${x.jurisdiction}|${x.org}|${x.channelType}`, `${x.jurisdiction}|${x.org}`].find((k) => k in CONTACT_DISPLAY);
export const shownContact = (x: Pick<RawItem, "jurisdiction" | "org" | "channelType" | "contact">) => {
  const k = displayKey(x);
  return k ? CONTACT_DISPLAY[k] : x.contact;
};

/**
 * The organization's name as visitors see it: the recorded name without the researchers' notes
 * (anything in parentheses or after a semicolon). Patch town pages are named by their town.
 */
export function shownOrg(org: string, url: string): string {
  const town = /patch\.com\/maryland\/([a-z-]+?)(?:-md)?(?:\/|$)/i.exec(url)?.[1];
  if (/^Patch\b/.test(org) && town) return `${town.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ")} Patch`;
  return org.replace(/\s*\([^)]*\)/g, "").split(";")[0].trim();
}

/** Chamber membership as the chamber's own page states it. */
const MEMBERS_ONLY = /member benefit|members[- ]only|must be a (current |chamber )?member|in your chamber membership|courtesy to members|members portal/i;
export const membership = (i: Pick<RawItem, "kind" | "quote">): "only" | "unstated" | null =>
  i.kind !== "chamber" ? null : MEMBERS_ONLY.test(i.quote) ? "only" : "unstated";

/** The items the tool may use, in all.json order. */
export function usableItems(verified: readonly RawItem[]): Item[] {
  return verified
    .map((x, id) => ({ x, id }))
    .filter(({ x }) => x.status === "verified" && (KINDS as readonly string[]).includes(x.kind))
    .filter(({ x }) => x.kind !== "news" || !!x.publishingProof)
    .filter(({ x }) => !EXCLUDED_ORGS.some((re) => re.test(x.org)))
    .filter(({ x }) => !NOT_A_ROUTE.includes(`${x.jurisdiction}|${x.org}`))
    .map(({ x, id }) => ({
      id, jurisdiction: x.jurisdiction, kind: x.kind, org: x.org, channelType: x.channelType, url: x.url,
      contact: shownContact(x), quote: x.quote,
      // A chamber that needs membership is a step with "members only" shown, not a paid placement.
      paid: x.kind === "chamber" ? null : x.paid,
      fetched: x.fetched, proof: !!x.publishingProof,
    }));
}

/** A statewide outlet: its own record says so (The Daily Record). */
export const isStatewide = (i: Item) => /\bstatewide\b/i.test(i.org);
/** Patch's own help pages (posting instructions), as opposed to a town's Patch page. */
export const isPatchHelp = (i: Item) => i.kind === "patch" && /help|instructions/i.test(`${i.org} ${i.jurisdiction}`);
/** The quote without the researchers' bracketed or parenthetical notes: the organization's own words only. */
export const ownWords = (quote: string) => quote.replace(/\s*\[[^\]]*\]/g, "").replace(/\s*\([^)]*\)/g, "");
/**
 * A route to ask for a ribbon cutting: the channel or page address says so, or the organization's own
 * words invite a request (not a page that merely lists someone else's past ribbon cutting).
 */
const isRibbon = (i: Item) =>
  /ribbon|grand.?opening/i.test(`${i.channelType} ${i.url}`) ||
  /(request|schedule|coordinate|host)\b[^.]{0,60}(ribbon|grand opening)/i.test(ownWords(i.quote));

// ---- dates ---------------------------------------------------------------------------------------

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad = (n: number) => String(n).padStart(2, "0");
export const isIsoDate = (s: string) => {
  const m = ISO.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
};
/** The visitor's calendar day as YYYY-MM-DD. */
export const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** A calendar day plus whole days (negative to go back), never shifted by time zones. */
export function addDays(iso: string, n: number): string {
  const m = ISO.exec(iso);
  if (!m) throw new Error(`Not a calendar date: "${iso}".`);
  const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
/** One follow-up, 3 to 7 days after a written submission (Muck Rack: 50% call one follow-up ideal, 51% say 3 to 7 days). */
export const FOLLOW_UP = { from: 3, to: 7 } as const;
export const followUpWindow = (sentIso: string) => ({ from: addDays(sentIso, FOLLOW_UP.from), to: addDays(sentIso, FOLLOW_UP.to) });

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };

/**
 * The organization's own words about notice or deadlines, as quoted on its page: fragments of the
 * quote that mention notice, weeks to schedule, business days prior or a weekly cutoff. Bracketed
 * research notes are left out. Null when the quote states none.
 */
export function ruleOf(quote: string): string | null {
  const parts = quote
    .split(/\s*(?:\.\.\.|…|\s\/\s)\s*/)
    .map((p) => p.replace(/\s*\[[^\]]*\]/g, "").replace(/\s*\((?:listed|no |latest|links|page)[^)]*\)/gi, "").trim())
    .filter((p) => /notice|weeks? to schedule|business days prior|each week by/i.test(p));
  return parts.length ? parts.join(" ") : null;
}

/** Weeks of notice an organization asks for, read from its quoted rule ("four weeks minimum notice", "at least 6 weeks"). */
export function noticeWeeks(rule: string | null): number | null {
  if (!rule) return null;
  const m = /\b(\d+|one|two|three|four|five|six|seven|eight)\s+weeks?(?:['’]|\b)/i.exec(rule);
  if (!m || !/notice|schedule/i.test(rule)) return null;
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMBER_WORDS[m[1].toLowerCase()];
  return n && n > 0 ? n : null;
}

// ---- events and steps ------------------------------------------------------------------------------

export const EVENTS = ["openingBusiness", "openingLocation", "milestone", "hire", "award", "liquor", "expert"] as const;
export type EventId = (typeof EVENTS)[number];
export const isEvent = (s: string): s is EventId => (EVENTS as readonly string[]).includes(s);
/** Only expert comment may leave the date out. */
export const dateRequired = (e: EventId) => e !== "expert";

export const STEP_KINDS = ["ribbon", "news", "econdev", "patch", "chamberNews", "liquor", "ready", "tip"] as const;
export type StepKind = (typeof STEP_KINDS)[number];

/** The steps for each event, in the order the evidence ranks them (mi-research "Local news tool owner side"). */
export const RECIPES: Record<EventId, readonly StepKind[]> = {
  openingBusiness: ["ribbon", "news", "econdev", "patch"],
  openingLocation: ["ribbon", "news", "econdev", "patch"],
  milestone: ["ribbon", "news", "patch"],
  hire: ["news", "chamberNews", "patch"],
  award: ["news", "chamberNews", "patch"],
  liquor: ["liquor", "ready"],
  expert: ["tip"],
};

/** Which of an outlet's channels a news step prefers, best first. */
const NEWS_RANK: Record<"opening" | "people" | "tip", readonly string[]> = {
  opening: ["business-news", "community", "press-release", "news-tip"],
  people: ["community", "business-news", "press-release", "news-tip"],
  tip: ["news-tip", "press-release"],
};

/** Steps whose route needs something written: these get a draft and start the follow-up clock. */
const WRITTEN: readonly StepKind[] = ["ribbon", "news", "econdev", "patch", "chamberNews", "tip"];

// ---- the plan ---------------------------------------------------------------------------------------

export type PlanInput = { event: string; county: string; business: string; date: string; email: string };
export type InputError = "required" | "email" | "date";
export type InputErrors = Partial<Record<keyof PlanInput, InputError>>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Every reason the answers cannot make a plan, by field; empty when they can. */
export function validateInput(input: Partial<PlanInput>, counties: readonly string[]): InputErrors {
  const out: InputErrors = {};
  const v = (k: keyof PlanInput) => (typeof input[k] === "string" ? input[k]!.trim() : "");
  if (!isEvent(v("event"))) out.event = "required";
  if (!counties.includes(v("county"))) out.county = "required";
  if (!v("business") || v("business").length > 120) out.business = "required";
  const date = v("date");
  if (date) {
    if (!isIsoDate(date)) out.date = "date";
  } else if (!isEvent(v("event")) || dateRequired(v("event") as EventId)) out.date = "required";
  if (!v("email")) out.email = "required";
  else if (!EMAIL.test(v("email")) || v("email").length > 254) out.email = "email";
  return out;
}

export type How = {
  itemId: number;
  org: string;
  /** The channel's label (from copy, by channelType). */
  channel: string;
  /** The contact exactly as the page showed it, or null when the page is the way in. */
  contact: string | null;
  /** What Copy puts on the clipboard: the contact as shown, or the page address. */
  copy: string;
  /** What Open opens: the contact when it is one web address, else the page that was checked. */
  open: string;
  /** The page that was checked, and when. */
  page: string;
  checked: string;
  /** The organization's own words on notice or deadlines, if it gave any. */
  rule: string | null;
  /** The last day to ask, from the quoted notice period and the event date. */
  requestBy: string | null;
  /** True when that day has already passed. */
  late: boolean;
  /** For chambers: "only" when the page says members only, "unstated" when it does not say. */
  members: "only" | "unstated" | null;
};

export type Step = { kind: StepKind; title: string; why: string; source: { label: string; url: string }; benefit: string; note: string | null; how: How[]; draft: string | null };
const usesStatewide = (kind: StepKind, found: readonly Item[]) => (kind === "news" || kind === "tip") && found.length > 0 && found.every(isStatewide);
export type PaidEntry = { org: string; channel: string; copy: string; open: string; page: string; checked: string; note: string };
export type Plan = { event: EventId; county: string; intro: string; steps: Step[]; notConfirmed: string[]; followUp: { from: string; to: string } | null; paid: PaidEntry[] };

/** The channel types in all.json; each has a label in copy, under channel.<camelCase>. */
export const CHANNEL_TYPES = ["news-tip", "press-release", "business-news", "community", "calendar", "letters", "ribbon-cutting", "member-news", "hearing-agendas", "new-applications", "contact"] as const;
export const channelKey = (c: string) => `channel.${c.replace(/-(\w)/g, (_, x: string) => x.toUpperCase())}`;

/** Every template the plan is built from (toolPage copy), with the tokens each may use. */
export const PLAN_TOKENS: Record<string, readonly string[]> = {
  ...Object.fromEntries(EVENTS.flatMap((e) => [[`event.${e}.label`, []], [`event.${e}.intro`, ["business", "county", "date"]], [`event.${e}.occasion`, []]])),
  ...Object.fromEntries(STEP_KINDS.flatMap((k) => [
    [`step.${k}.title`, []], [`step.${k}.why`, []], [`step.${k}.sourceLabel`, []], [`step.${k}.benefit`, []], ...(k === "ready" ? [] : [[`missing.${k}`, ["county"]]]),
  ])),
  "step.ribbon.note": [], "step.patch.note": [], "step.ready.note": [],
  "draft.ribbon": ["business", "county", "date", "occasion"],
  ...Object.fromEntries(["openingBusiness", "openingLocation", "milestone", "hire", "award"].map((e) => [`draft.${e}`, ["business", "county", "date"]])),
  "draft.expert": ["business", "county"],
  ...Object.fromEntries(CHANNEL_TYPES.map((c) => [channelKey(c), []])),
  "paid.noPrice": [], "paid.patchFeatured": [], "statewideNote": ["county"],
};
export type PlanCopy = Record<string, string>;
/** The page of each step's "why" source; must be listed in the page's sources (setup checks). */
export const SOURCE_KEYS = STEP_KINDS.map((k) => `step.${k}.source`);

const channelLabel = (t: PlanCopy, c: string) => t[channelKey(c)] ?? c;
const singleUrl = (s: string | null) => !!s && /^https?:\/\/\S+$/.test(s.trim());
const dateText = (iso: string) => formatDate(iso) ?? iso;

function howOf(i: Item, t: PlanCopy, eventDate: string | null, today: string): How {
  const rule = ruleOf(i.quote);
  const weeks = noticeWeeks(rule);
  const by = weeks && eventDate ? addDays(eventDate, -7 * weeks) : null;
  return {
    itemId: i.id, org: shownOrg(i.org, i.url), channel: channelLabel(t, i.channelType), contact: i.contact,
    copy: i.contact ?? i.url, open: singleUrl(i.contact) ? i.contact!.trim() : i.url, page: i.url, checked: dateText(i.fetched),
    rule, requestBy: by ? dateText(by) : null, late: !!by && by < today, members: membership(i),
  };
}

/** County items of a kind, earned only (never paid: true). */
const earned = (items: readonly Item[], county: string, pred: (i: Item) => boolean) =>
  items.filter((i) => i.paid !== true && i.jurisdiction === county && pred(i));

function bestNews(items: readonly Item[], county: string, rank: readonly string[]): Item[] {
  const pick = (pool: Item[]) => {
    for (const c of rank) {
      const hit = pool.find((i) => i.channelType === c);
      if (hit) return [hit];
    }
    return [];
  };
  const pool = earned(items, county, (i) => i.kind === "news" && !isStatewide(i));
  // A webmaster address is not a newsroom: use it only when the county has nothing else.
  const newsroom = pool.filter((i) => !/^webmaster@/i.test(String(i.contact ?? "")));
  const local = pick(newsroom).length ? pick(newsroom) : pick(pool);
  return local.length ? local : pick(items.filter((i) => i.kind === "news" && i.paid !== true && isStatewide(i)));
}

/** The items behind one step, earned only. */
export function itemsFor(kind: StepKind, event: EventId, items: readonly Item[], county: string): Item[] {
  switch (kind) {
    case "ribbon": {
      const chamber = earned(items, county, (i) => i.kind === "chamber" && isRibbon(i));
      return chamber.length ? chamber : earned(items, county, (i) => i.kind === "econdev" && isRibbon(i));
    }
    case "news":
      return bestNews(items, county, event === "openingBusiness" || event === "openingLocation" ? NEWS_RANK.opening : NEWS_RANK.people);
    case "tip":
      return bestNews(items, county, NEWS_RANK.tip);
    case "econdev": {
      const usedForRibbon = new Set(itemsFor("ribbon", event, items, county).map((i) => i.id));
      return earned(items, county, (i) => i.kind === "econdev" && ["business-news", "press-release"].includes(i.channelType) && !usedForRibbon.has(i.id));
    }
    case "patch": {
      const towns = earned(items, county, (i) => i.kind === "patch" && !isPatchHelp(i)).slice(0, 2);
      const help = items.find((i) => i.kind === "patch" && i.jurisdiction.startsWith("All (") && isPatchHelp(i));
      return towns.length ? [...towns, ...(help ? [help] : [])] : [];
    }
    case "chamberNews":
      // Only a chamber page that itself talks about sharing member news, press releases or a newsletter.
      return earned(items, county, (i) => i.kind === "chamber" && i.channelType !== "contact" && (i.channelType === "member-news" || /news|press release|newsletter/i.test(i.quote)));
    case "liquor":
      return earned(items, county, (i) => i.kind === "liquor");
    case "ready":
      return [];
  }
}

/** Paid routes for the county (and statewide outlets): listed apart, labelled paid, never a step. */
export function paidFor(items: readonly Item[], county: string, t: PlanCopy): PaidEntry[] {
  const money = (q: string) => q.split(/\s*(?:\.\.\.|\s\/\s)\s*/).map((p) => p.replace(/\s*[[(][^\])]*[\])]/g, "").trim()).filter((p) => /\$\d/.test(p));
  const out: PaidEntry[] = items
    .filter((i) => i.paid === true && (i.jurisdiction === county || isStatewide(i)))
    .map((i) => ({
      org: shownOrg(i.org, i.url), channel: channelLabel(t, i.channelType), copy: i.contact ?? i.url, open: singleUrl(i.contact) ? i.contact!.trim() : i.url,
      page: i.url, checked: dateText(i.fetched), note: money(i.quote).join(" ") || t["paid.noPrice"],
    }));
  const help = items.find((i) => i.kind === "patch" && i.jurisdiction.startsWith("All (") && isPatchHelp(i) && /\$\d/.test(i.quote));
  if (help && items.some((i) => i.kind === "patch" && i.jurisdiction === county && !isPatchHelp(i))) {
    const featured = /pay to promote[^(/]*\$\d[^(/]*/i.exec(help.quote)?.[0].trim();
    out.push({ org: "Patch", channel: t["paid.patchFeatured"], copy: help.url, open: help.url, page: help.url, checked: dateText(help.fetched), note: featured ?? t["paid.noPrice"] });
  }
  return out;
}

/**
 * The plan for one answer set. `today` is the visitor's calendar day (YYYY-MM-DD). Throws only on
 * answers that fail validateInput; a county with nothing confirmed for a step gets a plain line saying so.
 */
export function buildPlan(input: PlanInput, items: readonly Item[], t: PlanCopy, today: string): Plan {
  const event = input.event as EventId;
  if (!isEvent(event)) throw new Error(`Unknown event "${input.event}".`);
  const county = input.county;
  const date = input.date && isIsoDate(input.date) ? input.date : null;
  const values = { business: input.business.trim(), county, date: date ? dateText(date) : "", occasion: t[`event.${event}.occasion`] };
  const steps: Step[] = [];
  const notConfirmed: string[] = [];
  for (const kind of RECIPES[event]) {
    const found = itemsFor(kind, event, items, county);
    if (found.length === 0 && kind !== "ready") {
      notConfirmed.push(fill(t[`missing.${kind}`], { county }));
      continue;
    }
    const draftKey = kind === "ribbon" ? "draft.ribbon" : kind === "tip" ? "draft.expert" : WRITTEN.includes(kind) ? `draft.${event}` : null;
    steps.push({
      kind,
      title: t[`step.${kind}.title`],
      why: t[`step.${kind}.why`],
      source: { label: t[`step.${kind}.sourceLabel`], url: t[`step.${kind}.source`] },
      benefit: t[`step.${kind}.benefit`],
      note: usesStatewide(kind, found) ? fill(t["statewideNote"], { county }) : t[`step.${kind}.note`] ?? null,
      how: found.map((i) => {
        const h = howOf(i, t, kind === "ribbon" || kind === "econdev" ? date : null, today);
        return kind === "ribbon" ? { ...h, channel: t["channel.ribbonCutting"] ?? h.channel } : h;
      }),
      draft: draftKey && t[draftKey] ? fill(t[draftKey], values) : null,
    });
  }
  const written = steps.some((s) => s.draft !== null);
  return {
    event, county,
    intro: fill(t[`event.${event}.intro`], values),
    steps, notConfirmed,
    followUp: written ? (({ from, to }) => ({ from: dateText(from), to: dateText(to) }))(followUpWindow(today)) : null,
    paid: paidFor(items, county, t).filter((x) =>
      x.org === "Patch" ? steps.some((st) => st.kind === "patch")
      : /Movers/i.test(x.note) || /Daily Record/i.test(x.org) ? event === "hire" || event === "award"
      : true),
  };
}

/** Words in a draft. */
export const countWords = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
