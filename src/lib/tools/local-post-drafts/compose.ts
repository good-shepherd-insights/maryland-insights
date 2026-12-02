/**
 * Google Post Generator (tool folder local-post-drafts): one ready-to-post Google post at a time, of
 * the type the owner picks (news = Update, deal = Offer, event = Event), from one-tap ideas for the
 * trade of the picked Google listing. Nothing is left blank: the business, town, address and dates fill
 * in. Pure: the page script and the tests share it; the words are the toolPage copy, the figures come
 * from figuresOf() in ./posts.
 *
 * Google's rules this follows (Business Profile Help 7342169, 7662907, 7213077):
 * - An Update has a description and an optional button; it has no title field, so the draft's first
 *   line carries the headline.
 * - An Offer needs a title and dates; Google adds its own "View offer" button, so none is suggested.
 *   Hotels cannot post offers.
 * - An Event needs a title and start and end dates; without times it shows as lasting 24 hours.
 * - Buttons on Updates and Events: Book, Order online, Buy, Learn more, Sign up, Call now. Call now
 *   uses the profile's verified number, so drafts never put a phone number in the text.
 * - No character limit is stated on any Google page, so the drafts show a count and no limit.
 */
import { tradeOf } from "../local-seo-checks/trades";
import { localDay, pad } from "../format";
import { fill, tokensOf } from "../text";
import { charCount, figuresOf, type DraftArea, type DraftPlace, type Figures } from "./posts";

/** How a trade's drafts read: home services speak to homeowners about their homes. */
export type Family = "home" | "book" | "pro" | "order" | "local";
/** Google's post buttons the tool suggests (API names BOOK, ORDER, LEARN_MORE, CALL). */
export type Button = "call" | "book" | "order" | "learn";

const FAMILY: Record<string, Family> = {
  roofing: "home", plumbing: "home", electrical: "home", hvac: "home", landscaping: "home", contractor: "home",
  painting: "home", cleaning: "home", pest: "home", locksmith: "home", moving: "home",
  dentist: "book", salon: "book", barber: "book", chiropractor: "book", vet: "book", gym: "book", auto: "book",
  lawyer: "pro", accounting: "pro", insurance: "pro", realEstate: "pro",
  restaurant: "order", bakery: "order", florist: "order",
};

/** The family of a Google listing, from its type code or type label; "local" when unknown. */
export function familyOf(primaryType: string | null | undefined, label: string | null | undefined): Family {
  const trade = tradeOf(primaryType, label);
  return (trade && FAMILY[trade]) || "local";
}

/** The button an Update suggests: Call now for home services, professional services and unknown trades, Book for appointments, Order online for food and flowers. */
export function updateButton(family: Family): Button {
  return family === "book" ? "book" : family === "order" ? "order" : "call";
}

/** The button an Event suggests: Learn more when there is a website to send people to, else Call now. */
export function eventButton(website: string | null | undefined): Button {
  return website ? "learn" : "call";
}

/** True for a listing Google treats as lodging, which cannot post offers. */
export function isLodging(primaryType: string | null | undefined, label: string | null | undefined): boolean {
  return /\b(hotel|motel|lodging|inn|resort|bed and breakfast)\b/.test(`${primaryType ?? ""} ${label ?? ""}`.replace(/_/g, " ").toLowerCase());
}

/** The trade as a draft says it, with its article: "a roofing contractor", "an electrician". */
export function tradePhrase(label: string | null | undefined, fallback: string): string {
  const name = (label ?? "").trim().toLowerCase();
  const words = name && name.length <= 60 ? name : fallback;
  return `${/^[aeiou]/.test(words) ? "an" : "a"} ${words}`;
}

/** Who a template is for: one family, or every trade. */
export type Audience = Family | "all";
export const AUDIENCES: readonly Audience[] = ["home", "book", "pro", "order", "local", "all"];
export const FAMILIES: readonly Family[] = ["home", "book", "pro", "order", "local"];

/** The templates, from copy. Each list is tried in order; the first whose figures all exist is used. */
export type ComposeTemplates = {
  /** Updates: a headline and a body, for one family or for "all" trades. */
  updates: Array<{ title: string; body: string; for: Audience }>;
  offers: Array<{ body: string; for: Audience }>;
  /**
   * One-tap ideas, by post type and by trade id or family (a trade's own list wins over its family's):
   * news ideas carry a text whose first line is the headline; deal ideas are offer titles whose text
   * comes from the offer templates; event ideas carry an event name and text.
   */
  ideas: Record<Kind, Record<string, Idea[]>>;
  /** The first news idea is the local post the update templates write; this is its button label. */
  newsLocalLabel: string;
  /**
   * Trade lines, keyed by trade id (../local-seo-checks/trades) with a family fallback:
   * promise = what the business does for the customer, in one plain sentence;
   * headline = a short title ("Roof checks and repairs").
   * next = the step that matches the post's button (call, book, order, learn), "offer" for offers and
   * "eventCall" for an Event whose button is Call now.
   */
  promise: Record<string, string>;
  headline: Record<string, string>;
  next: Record<Button | "offer" | "eventCall", string>;
  /** Used when no figure is available for the ZIP Code. */
  plain: { updateTitle: string; update: string; offer: string };
  /** An event's place when the Google listing shows no address: "our place in {town}". */
  placeFallback: string;
  /** Stands in for the town when the ZIP Code has no name: "the {zip} area". */
  townFallback: string;
  tradeFallback: string;
};

export type ComposeInput = {
  zip: string;
  town: string | null;
  county: string;
  place: DraftPlace;
  area: DraftArea;
  family: Family;
  /** Google's type label ("Roofing Contractor"). */
  label: string | null;
  /** Google's type code ("roofing_contractor"), for the trade's own lines. */
  primaryType?: string | null;
  /** The listing's website: an Event suggests Learn more only when there is one. */
  website?: string | null;
  /** The listing's street address, for an event's place; null when Google shows none. */
  address?: string | null;
};

/** A post type: news is Google's Update, a deal its Offer. */
export type Kind = "news" | "offer" | "event";
export const KINDS: readonly Kind[] = ["news", "offer", "event"];
/** Start and end values for a post's date inputs. */
export type Dates = { start: string; end: string };
/** What each post type has, from Google's rules above. The page, its script and the build checks read it; nothing branches on a kind. */
export type PostSpec = {
  /** Google shows a title field (offers, events); an Update's headline is its text's first line. */
  title: boolean;
  /** Its ideas carry their own text; a deal's text comes from the offer templates. */
  text: boolean;
  /** Its ideas start with the local post (composeDrafts), so copy need not give every family its own. */
  local: boolean;
  /** Its start and end inputs, their defaults and what the preview shows (the end date or the range); null when it has none. */
  dates: { input: "date" | "datetime-local"; shows: "ends" | "range"; defaults: (today: Date) => Dates } | null;
  /** The button it suggests; null where Google adds its own (an Offer's View offer). */
  button: ((family: Family, website: string | null | undefined) => Button) | null;
  /** Lodging may post it: Google bars hotels from offers. */
  lodging: boolean;
};
/** One idea as written in copy: a button label and, for news and events, a text template. */
export type Idea = { label: string; text: string };
/** One idea filled in for a business: the button label, the title Google shows (offers and events) and the text. */
export type ReadyIdea = { label: string; title: string; text: string };

export type Drafts = {
  update: { title: string; body: string; text: string; figure: boolean };
};

/** A listing address as a post says it: Google's trailing ", USA" dropped; "" when there is none. */
export const placeOf = (address: string | null | undefined) => (address ?? "").trim().replace(/,\s*(USA|United States)$/i, "");

/** Every token value the templates may use. */
export function valuesFor(input: ComposeInput, t: ComposeTemplates): Record<string, string | null> {
  const figures: Figures = figuresOf(input.place, input.area);
  const trade = tradeOf(input.primaryType, input.label);
  const line = (m: Record<string, string>) => (trade && m[trade]) || m[input.family];
  return {
    promise: line(t.promise),
    headline: line(t.headline),
    nextStep: t.next[updateButton(input.family)],
    nextOffer: t.next.offer,
    // An Event's Call now is for questions, not for booking a visit.
    nextEvent: eventButton(input.website) === "call" ? t.next.eventCall : t.next[eventButton(input.website)],
    town: input.town?.trim() || fill(t.townFallback, { zip: input.zip }),
    zip: input.zip,
    county: input.county,
    aTrade: tradePhrase(input.label, t.tradeFallback),
    deal: null,
    place: placeOf(input.address) || fill(t.placeFallback, { town: input.town?.trim() || fill(t.townFallback, { zip: input.zip }) }),
    ...figures,
  };
}

/** Tokens the templates may use. */
export const COMPOSE_TOKENS = ["town", "zip", "county", "aTrade", "deal", "place", "promise", "headline", "nextStep", "nextOffer", "nextEvent", "pre1980Share", "countyPre1980Share", "ownerShare", "homes", "income"] as const;
const FIGURES = ["pre1980Share", "countyPre1980Share", "ownerShare", "homes", "income"];

const pctOf = (s: string | null | undefined) => (s ? Number.parseInt(s, 10) : Number.NaN);
/**
 * True when every token the texts use has a value. A text that states the ZIP Code's older-homes share
 * is used only when that share is higher than the county's: a share at or below the county's is not
 * news about the town, and leading a post with it would be a weak or misleading angle.
 */
const ready = (texts: string[], v: Record<string, string | null>) =>
  texts.every((x) => tokensOf(x).every((k) => typeof v[k] === "string")) &&
  (!texts.some((x) => tokensOf(x).includes("pre1980Share")) || pctOf(v.pre1980Share) > pctOf(v.countyPre1980Share));
const fillAll = (x: string, v: Record<string, string | null>) => fill(x, Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string")));
const fits = (f: Audience, family: Family) => f === "all" || f === family;
const hasFigure = (texts: string[]) => texts.some((x) => tokensOf(x).some((k) => FIGURES.includes(k)));

/** The local news post for one business: the update templates, on a notable Census figure where there is one. */
export function composeDrafts(input: ComposeInput, t: ComposeTemplates): Drafts {
  const v = valuesFor(input, t);
  const u = t.updates.find((x) => fits(x.for, input.family) && ready([x.title, x.body], v));
  const title = fillAll(u ? u.title : t.plain.updateTitle, v);
  const body = fillAll(u ? u.body : t.plain.update, v);
  return { update: { title, body, text: `${title}\n\n${body}`, figure: !!u && hasFigure([u.title, u.body]) } };
}

/** The idea list for a post type: the trade's own, else its family's, else the "local" list. */
export function ideaList(kind: Kind, input: Pick<ComposeInput, "family" | "label" | "primaryType">, t: ComposeTemplates): Idea[] {
  const trade = tradeOf(input.primaryType, input.label);
  const lists = t.ideas[kind];
  return (trade && lists[trade]) || lists[input.family] || lists.local || [];
}

/** An offer's text for a deal title: the offer templates (on a notable figure where there is one), else the plain offer. */
export function offerText(deal: string, input: ComposeInput, t: ComposeTemplates): string {
  const v = { ...valuesFor(input, t), deal };
  const o = t.offers.find((x) => fits(x.for, input.family) && ready([x.body], v));
  return fillAll(o ? o.body : t.plain.offer, v);
}

/**
 * Every idea for one post type, filled in for this business and ready to post. News starts with the
 * local post (composeDrafts); an idea whose text needs a value this business lacks is left out.
 */
export function ideasFor(kind: Kind, input: ComposeInput, t: ComposeTemplates): ReadyIdea[] {
  const v = valuesFor(input, t);
  const spec = POSTS[kind];
  const own = ideaList(kind, input, t)
    .filter((i) => ready(spec.text ? [i.label, i.text] : [i.label], v))
    .map((i) => {
      const label = fillAll(i.label, v);
      return { label, title: spec.title ? label : "", text: spec.text ? fillAll(i.text, v) : offerText(label, input, t) };
    });
  return spec.local ? [{ label: fillAll(t.newsLocalLabel, v), title: "", text: composeDrafts(input, t).update.text }, ...own] : own;
}

/** An offer runs from today through this many days from today unless the owner changes it. */
export const OFFER_DAYS = 30;
/** An event's default day (Date.getDay(): 6 is Saturday) and hours, as datetime-local times. */
export const EVENT_DEFAULT = { weekday: 6, start: "10:00", end: "14:00" } as const;
const plusDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** An offer's default dates: today to OFFER_DAYS from today, as date-input values. */
export function offerDates(today: Date): Dates {
  return { start: localDay(today), end: localDay(plusDays(today, OFFER_DAYS)) };
}
/** An event's default time: the next EVENT_DEFAULT weekday (a week out when it is today), at its hours, as datetime-local values. */
export function nextEventDay(today: Date): Dates {
  const day = localDay(plusDays(today, (EVENT_DEFAULT.weekday - today.getDay() + 7) % 7 || 7));
  return { start: `${day}T${EVENT_DEFAULT.start}`, end: `${day}T${EVENT_DEFAULT.end}` };
}

export const POSTS: Record<Kind, PostSpec> = {
  news: { title: false, text: true, local: true, dates: null, button: (family) => updateButton(family), lodging: true },
  offer: { title: true, text: false, local: false, dates: { input: "date", shows: "ends", defaults: offerDates }, button: null, lodging: false },
  event: { title: true, text: true, local: false, dates: { input: "datetime-local", shows: "range", defaults: nextEventDay }, button: (_, website) => eventButton(website), lodging: true },
};

/** An Update's preview: the first line of a text with more than one is its headline, the rest its body. */
export function headOf(text: string): { head: string; body: string } {
  const lines = text.split("\n");
  return lines.length > 1 ? { head: lines[0], body: lines.slice(1).join("\n").trim() } : { head: "", body: text };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const parse = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(v.trim());
  return m ? { d: new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])), h: m[4] === undefined ? null : Number(m[4]), min: m[5] === undefined ? 0 : Number(m[5]) } : null;
};
const clock = (h: number, min: number) => `${h % 12 || 12}${min ? `:${pad(min)}` : ""} ${h < 12 ? "a.m." : "p.m."}`;
/** A date as Google's preview reads: "Dec 2, 2026"; with a time "Sat, Dec 5, 10 a.m."; "" when unset or unreadable. */
export function showDate(v: string): string {
  const p = parse(v);
  if (!p) return "";
  const day = `${MONTHS[p.d.getMonth()]} ${p.d.getDate()}`;
  return p.h === null ? `${day}, ${p.d.getFullYear()}` : `${DAYS[p.d.getDay()]}, ${day}, ${clock(p.h, p.min)}`;
}
/**
 * A start and end ready for a "{start} to {end}" line: on one day the end is only its time
 * ("Sat, Dec 5, 10 a.m." to "2 p.m."), else both dates in full; null when either is unset.
 */
export function showRange(start: string, end: string): { start: string; end: string } | null {
  const a = parse(start);
  const b = parse(end);
  if (!a || !b) return null;
  if (a.h !== null && b.h !== null && a.d.getTime() === b.d.getTime()) return { start: showDate(start), end: clock(b.h, b.min) };
  return { start: showDate(start), end: showDate(end) };
}
/** A start and end as one line ("{start} to {end}"), or the one that is set; "" when neither. */
export function rangeText(start: string, end: string, rangeLine: string): string {
  const r = showRange(start, end);
  return r ? fill(rangeLine, r) : showDate(start) || showDate(end);
}
/** What a post's preview shows under its title (POSTS[kind].dates.shows): an offer's end, an event's range; "" for none. */
export function previewWhen(kind: Kind, d: Dates, line: { endsLine: string; rangeLine: string }): string {
  const shows = POSTS[kind].dates?.shows;
  if (shows === "range") return rangeText(d.start, d.end, line.rangeLine);
  return shows === "ends" && showDate(d.end) ? fill(line.endsLine, { date: showDate(d.end) }) : "";
}

/** "{count} characters", with the count as a person counts. */
export const countText = (text: string, line: string, format: (n: number) => string) => fill(line, { count: format(charCount(text)) });

/** One post as plain text for the clipboard and the email: its kind, its title and dates, its text, its button. */
export type PostOut = { kind: string; title?: string; when?: string; coupon?: string; terms?: string; text: string; button?: string };
export function postText(p: PostOut): string {
  return [p.kind, p.title ?? "", p.when ?? "", p.coupon ?? "", p.terms ?? "", "", p.text, p.button ?? ""].filter((line, i, all) => line !== "" || (i > 0 && all[i - 1] !== "")).join("\n").trim();
}

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
export const isEmail = (s: string) => EMAIL.test(s.trim());

/** A mailto link to the visitor's own address with the posts as the body; it opens their email app, nothing is sent from the site. */
export function mailtoPosts(to: string, subject: string, body: string): string {
  const address = isEmail(to) ? to.trim() : "";
  return `mailto:${encodeURIComponent(address).replace(/%40/g, "@")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
