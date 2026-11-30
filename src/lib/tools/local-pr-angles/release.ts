/**
 * Local News Planner (tool folder: local-pr-angles). Builds a one-page news release from the visitor's
 * own answers, and lists where to send it in their county.
 *
 * The release states only what the visitor gave: business name, address, phone, website and type (from
 * their own website or typed in), what is happening, the date, and the optional fields they fill
 * (name, title, email, a quote, hours, jobs, one more fact). Nothing is invented: a missing optional
 * field leaves its line out. Every word around the answers is toolPage copy.
 *
 * "Send it to" comes only from the verified items of mi-research's verified/all.json, copied unchanged
 * into ./verified-all.json: business-news, news-tip and press-release channels for the county, and the
 * county's Patch town pages. Never paid items, never news outlets without a publishing proof, never
 * Baltimore Brew (its site returned 502 on re-check). Addresses are shown exactly as the page showed them.
 * Pure and browser-safe: the component and its script share these functions.
 */
import { formatDate } from "../format";
import { fill } from "../text";

// ---- events ----------------------------------------------------------------------------------------

/** The seven things that can be happening, in the hero's order. */
export const EVENTS = ["opening", "location", "hire", "award", "milestone", "liquor", "expert"] as const;
export type EventId = (typeof EVENTS)[number];
export const isEvent = (s: string): s is EventId => (EVENTS as readonly string[]).includes(s);
/** Commenting on local news is the one event with no date. */
export const dateRequired = (e: EventId) => e !== "expert";

// ---- verified outlets ---------------------------------------------------------------------------------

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

export const SEND_CHANNELS = ["business-news", "news-tip", "press-release"] as const;
const EXCLUDED_ORGS: readonly RegExp[] = [/^Baltimore Brew\b/];
const isPatchHelp = (i: RawItem) => i.kind === "patch" && /help|instructions/i.test(`${i.org} ${i.jurisdiction}`);
const KIND_ORDER: Record<string, number> = { news: 0, econdev: 1, chamber: 2, patch: 3 };
const CHANNEL_ORDER: Record<string, number> = { "business-news": 0, "news-tip": 1, "press-release": 2, community: 3 };

/** One place to send the release, as the page shows it. `id` is the item's index in all.json "verified". */
export type Outlet = {
  id: number;
  /** The organization, without the research notes in parentheses or after a semicolon. */
  name: string;
  /** "business-news", "news-tip", "press-release" or "patch". */
  channel: string;
  /** The contact exactly as the organization's page showed it, or its page address. */
  address: string;
  /** Where the address links: a mailto for a lone email, the contact for a lone web address, else the checked page. */
  href: string;
  /** The page that was checked, and the day. */
  page: string;
  fetched: string;
};

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const URL_ONLY = /^https?:\/\/\S+$/;

/** A display name: Patch town pages read "Frederick Patch"; others drop the research notes. */
export function outletName(i: Pick<RawItem, "org" | "kind" | "url">): string {
  if (i.kind === "patch") {
    const slug = /patch\.com\/maryland\/([a-z0-9-]+)/.exec(i.url)?.[1];
    if (slug) return `${slug.replace(/-md$/, "").split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ")} Patch`;
  }
  return i.org.split(/\s*[(;]/)[0].trim();
}

/** Where to send a release in a county, from the verified items only. */
export function outletsFor(county: string, verified: readonly RawItem[]): Outlet[] {
  const seen = new Set<string>();
  return verified
    .map((item, id) => ({ item, id }))
    .filter(({ item }) => item.status === "verified" && item.jurisdiction === county && item.paid !== true)
    .filter(({ item }) => !EXCLUDED_ORGS.some((re) => re.test(item.org)))
    .filter(({ item }) => (item.kind === "news" ? !!item.publishingProof : true))
    .filter(({ item }) =>
      item.kind === "patch" ? !isPatchHelp(item) : ["news", "econdev", "chamber"].includes(item.kind) && (SEND_CHANNELS as readonly string[]).includes(item.channelType),
    )
    .sort((a, b) => (KIND_ORDER[a.item.kind] - KIND_ORDER[b.item.kind]) || (CHANNEL_ORDER[a.item.channelType] ?? 9) - (CHANNEL_ORDER[b.item.channelType] ?? 9) || a.id - b.id)
    .map(({ item, id }) => {
      const contact = item.contact?.trim() || null;
      const address = item.kind === "patch" ? item.url : (contact ?? item.url);
      const href = contact && EMAIL.test(contact) ? `mailto:${contact}` : contact && URL_ONLY.test(contact) ? contact : item.url;
      return { id, name: outletName(item), channel: item.kind === "patch" ? "patch" : item.channelType, address, href: item.kind === "patch" ? item.url : href, page: item.url, fetched: item.fetched };
    })
    .filter((o) => {
      const key = `${o.name}|${o.address}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

// ---- answers ----------------------------------------------------------------------------------------------

export type ReleaseInput = {
  event: string;
  county: string;
  business: string;
  address: string;
  phone: string;
  website: string;
  category: string;
  /** The business's own description of itself, from its website or typed in. */
  description: string;
  /** YYYY-MM-DD; may be empty for commenting on local news. */
  date: string;
  name: string;
  title: string;
  email: string;
  quote: string;
  hours: string;
  jobs: string;
  details: string;
};
export const EMPTY_INPUT: ReleaseInput = {
  event: "", county: "", business: "", address: "", phone: "", website: "", category: "", description: "", date: "",
  name: "", title: "", email: "", quote: "", hours: "", jobs: "", details: "",
};
export type InputError = "business" | "required" | "date" | "email" | "jobs" | "quoteName";
export type Errors = Partial<Record<keyof ReleaseInput, InputError>>;

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
export function isIsoDate(s: string): boolean {
  const m = ISO.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
const pad = (n: number) => String(n).padStart(2, "0");
/** The visitor's calendar day as YYYY-MM-DD. */
export const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Every reason the answers cannot make a release yet, by field. Empty when they can. */
export function validate(input: ReleaseInput, counties: readonly string[]): Errors {
  const out: Errors = {};
  const v = (k: keyof ReleaseInput) => input[k].trim();
  if (!v("business")) out.business = "business";
  else if (!v("address")) out.address = "required";
  if (!isEvent(v("event"))) out.event = "required";
  if (!counties.includes(v("county"))) out.county = "required";
  if (v("date")) {
    if (!isIsoDate(v("date"))) out.date = "date";
  } else if (!isEvent(v("event")) || dateRequired(v("event") as EventId)) out.date = "required";
  if (v("email") && !EMAIL.test(v("email"))) out.email = "email";
  if (v("jobs") && !/^\d{1,5}$/.test(v("jobs").replace(/,/g, ""))) out.jobs = "jobs";
  if (v("quote") && !v("name")) out.name = "quoteName";
  return out;
}

// ---- the release --------------------------------------------------------------------------------------------

/** Copy templates the release is built from, with the tokens each may use. */
export const RELEASE_TOKENS: Record<string, readonly string[]> = {
  ...Object.fromEntries(EVENTS.flatMap((e) => [
    [`event.${e}`, []],
    [`release.headline.${e}`, ["business", "town", "county", "date"]],
    [`release.lead.${e}`, ["business", "address", "town", "county", "date"]],
  ])),
  "release.subhead": ["category", "address"],
  "release.dateline": ["town", "date"],
  "release.jobs": ["business", "jobs"],
  "release.hours": ["business", "hours"],
  "release.quote": ["quote", "who"],
  "release.about": ["business", "category", "town"],
  "release.aboutPlain": ["business", "town"],
  "release.aboutDescription": ["business", "description"],
  "release.state": [],
  "fact.what": [], "fact.when": [], "fact.where": [], "fact.hours": [], "fact.jobs": [], "fact.type": [], "fact.contact": [],
};
export type ReleaseCopy = Record<string, string>;

export type Fact = { label: string; lines: string[] };
export type Release = {
  /** Letterhead. */
  business: string;
  address: string;
  headline: string;
  subhead: string | null;
  /** "FREDERICK, Md., Dec 1, 2026." */
  dateline: string;
  /** Body paragraphs; the first follows the dateline. */
  paragraphs: string[];
  about: string;
  facts: Fact[];
};

/** The town in an address: the part before the state ("..., Frederick, MD 21701, USA"), or the county. */
export function townOf(address: string, county: string, state = "MD"): string {
  const parts = address.split(",").map((p) => p.trim()).filter(Boolean).filter((p) => !/^(USA|United States)$/i.test(p));
  const at = parts.findIndex((p) => new RegExp(`^(${state}|Maryland)\\b`, "i").test(p));
  if (at > 0) return parts[at - 1];
  if (parts.length > 1 && !/\d/.test(parts[parts.length - 1])) return parts[parts.length - 1];
  return county.replace(/\s+County$/, "");
}

const sentence = (s: string) => {
  const t = s.trim().replace(/\s+/g, " ");
  return t === "" || /[.!?]["'”’)]?$/.test(t) ? t : `${t}.`;
};
const longDate = (iso: string) => (isIsoDate(iso) ? new Intl.DateTimeFormat("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`)) : "");
const shortDate = (iso: string) => (isIsoDate(iso) ? new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`)) : "");

/** The release for valid answers (see validate). `today` is the release date, YYYY-MM-DD. */
export function buildRelease(input: ReleaseInput, t: ReleaseCopy, today: string): Release {
  const event = input.event as EventId;
  if (!isEvent(event)) throw new Error(`Unknown event "${input.event}".`);
  const v = Object.fromEntries(Object.entries(input).map(([k, x]) => [k, x.trim().replace(/\s+/g, " ")])) as ReleaseInput;
  const town = townOf(v.address, v.county);
  const values = { business: v.business, address: v.address, town, county: v.county, date: longDate(v.date) };
  const paragraphs: string[] = [];
  const lead = fill(t[`release.lead.${event}`], values);
  const extra = [v.details ? sentence(v.details) : "", v.jobs ? fill(t["release.jobs"], { business: v.business, jobs: v.jobs }) : "", v.hours ? fill(t["release.hours"], { business: v.business, hours: v.hours.replace(/\.$/, "") }) : ""].filter(Boolean);
  paragraphs.push(lead);
  if (extra.length) paragraphs.push(extra.join(" "));
  if (v.quote && v.name) {
    const who = v.title ? `${v.name}, ${v.title}` : v.name;
    paragraphs.push(fill(t["release.quote"], { quote: v.quote.replace(/^["“]|["”]$/g, "").replace(/[.!,]+$/, ""), who }));
  }
  const contact = [[v.name, v.title].filter(Boolean).join(", "), v.phone, v.email, v.website].filter(Boolean);
  const facts: Fact[] = [
    { label: t["fact.what"], lines: [t[`event.${event}`]] },
    ...(v.date ? [{ label: t["fact.when"], lines: [longDate(v.date)] }] : []),
    { label: t["fact.where"], lines: [v.address] },
    ...(v.hours ? [{ label: t["fact.hours"], lines: [v.hours] }] : []),
    ...(v.jobs ? [{ label: t["fact.jobs"], lines: [v.jobs] }] : []),
    ...(v.category ? [{ label: t["fact.type"], lines: [v.category] }] : []),
    ...(contact.length ? [{ label: t["fact.contact"], lines: contact }] : []),
  ];
  return {
    business: v.business,
    address: v.address,
    headline: fill(t[`release.headline.${event}`], { ...values, date: shortDate(v.date) }).replace(/\s+$/, ""),
    subhead: v.category ? fill(t["release.subhead"], { category: v.category, address: v.address }) : null,
    dateline: fill(t["release.dateline"], { town: town.toUpperCase(), date: formatDate(today, "short") ?? today }),
    paragraphs,
    about: v.description ? fill(t["release.aboutDescription"], { business: v.business, description: sentence(v.description) }) : v.category ? fill(t["release.about"], { business: v.business, category: v.category, town }) : fill(t["release.aboutPlain"], { business: v.business, town }),
    facts,
  };
}

/** The release as plain text, for the clipboard and the email body. */
export function releaseText(r: Release, t: ReleaseCopy): string {
  const [first, ...rest] = r.paragraphs;
  return [
    r.business, r.address, "", t["release.state"], "", r.headline, ...(r.subhead ? [r.subhead] : []), "",
    `${r.dateline} ${first}`, ...rest.flatMap((p) => ["", p]), "",
    ...r.facts.map((f) => `${f.label}: ${f.lines.join(", ")}`), "",
    r.about, "", "###",
  ].join("\n");
}

/** A mailto link to the visitor's own address (or none), with the release as the body. */
export function mailtoFor(to: string, r: Release, t: ReleaseCopy): string {
  const address = EMAIL.test(to.trim()) ? to.trim() : "";
  return `mailto:${encodeURIComponent(address).replace(/%40/g, "@")}?subject=${encodeURIComponent(r.headline)}&body=${encodeURIComponent(releaseText(r, t))}`;
}

/** Words in a text. */
export const countWords = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
