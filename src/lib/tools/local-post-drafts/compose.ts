/**
 * Google Post Generator (tool folder local-post-drafts): three drafts for one business, one of each
 * post type Google offers (Update, Offer, Event), each built on a real Census figure for the ZIP Code
 * of the picked Google listing. Pure: the page script and the tests share it; the words are the
 * toolPage copy, the figures come from figuresOf() in ./posts.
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
import { fill, tokensOf } from "../text";
import { charCount, figuresOf, type DraftArea, type DraftPlace, type Figures } from "./posts";

/** How a trade's drafts read: home services speak to homeowners about their homes. */
export type Family = "home" | "book" | "order" | "local";
/** Google's post buttons the tool suggests (API names BOOK, ORDER, LEARN_MORE, CALL). */
export type Button = "call" | "book" | "order" | "learn";

const FAMILY: Record<string, Family> = {
  roofing: "home", plumbing: "home", electrical: "home", hvac: "home", landscaping: "home", contractor: "home",
  painting: "home", cleaning: "home", pest: "home", locksmith: "home", moving: "home",
  dentist: "book", salon: "book", barber: "book", chiropractor: "book", vet: "book", gym: "book",
  lawyer: "book", accounting: "book", insurance: "book", realEstate: "book",
  restaurant: "order", bakery: "order", florist: "order",
};

/** The family of a Google listing, from its type code or type label; "local" when unknown. */
export function familyOf(primaryType: string | null | undefined, label: string | null | undefined): Family {
  const trade = tradeOf(primaryType, label);
  return (trade && FAMILY[trade]) || "local";
}

/** The button an Update suggests: Call now for home services and unknown trades, Book for appointments, Order online for food and flowers. */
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
export const AUDIENCES: readonly Audience[] = ["home", "book", "order", "local", "all"];

/** The templates, from copy. Each list is tried in order; the first whose figures all exist is used. */
export type ComposeTemplates = {
  /** Updates: a headline and a body, for one family or for "all" trades. */
  updates: Array<{ title: string; body: string; for: Audience }>;
  offers: Array<{ body: string; for: Audience }>;
  events: Array<{ body: string; for: Audience }>;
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
  plain: { updateTitle: string; update: string; offer: string; event: string };
  /** Fill-ins the owner replaces: "[what the deal is]", "[place]". */
  fillDeal: string;
  fillPlace: string;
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
};

export type Drafts = {
  update: { title: string; body: string; text: string; figure: boolean };
  offer: { body: string; figure: boolean };
  event: { body: string; figure: boolean };
};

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
    deal: t.fillDeal,
    place: t.fillPlace,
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

/** The three drafts for one business. */
export function composeDrafts(input: ComposeInput, t: ComposeTemplates): Drafts {
  const v = valuesFor(input, t);
  const u = t.updates.find((x) => fits(x.for, input.family) && ready([x.title, x.body], v));
  const o = t.offers.find((x) => fits(x.for, input.family) && ready([x.body], v));
  const e = t.events.find((x) => fits(x.for, input.family) && ready([x.body], v));
  const title = fillAll(u ? u.title : t.plain.updateTitle, v);
  const body = fillAll(u ? u.body : t.plain.update, v);
  return {
    update: { title, body, text: `${title}\n\n${body}`, figure: !!u && hasFigure([u.title, u.body]) },
    offer: { body: fillAll(o ? o.body : t.plain.offer, v), figure: !!o && hasFigure([o.body]) },
    event: { body: fillAll(e ? e.body : t.plain.event, v), figure: !!e && hasFigure([e.body]) },
  };
}

/** "{count} characters", with the count as a person counts. */
export const countText = (text: string, line: string, format: (n: number) => string) => fill(line, { count: format(charCount(text)) });

/** One post as plain text for the clipboard and the email: its kind, its title and dates, its text, its button. */
export type PostOut = { kind: string; title?: string; when?: string; coupon?: string; text: string; button?: string };
export function postText(p: PostOut): string {
  return [p.kind, p.title ?? "", p.when ?? "", p.coupon ?? "", "", p.text, p.button ?? ""].filter((line, i, all) => line !== "" || (i > 0 && all[i - 1] !== "")).join("\n").trim();
}

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
export const isEmail = (s: string) => EMAIL.test(s.trim());

/** A mailto link to the visitor's own address with the posts as the body; it opens their email app, nothing is sent from the site. */
export function mailtoPosts(to: string, subject: string, body: string): string {
  const address = isEmail(to) ? to.trim() : "";
  return `mailto:${encodeURIComponent(address).replace(/%40/g, "@")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
