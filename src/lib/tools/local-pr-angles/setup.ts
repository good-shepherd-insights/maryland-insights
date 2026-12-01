/**
 * Server-only assembly for the Local News Planner: reads and validates the toolPage copy (every key,
 * with the tokens each may use) and works out, from the verified items, where to send a release in
 * each county. Hero.astro, Tool.astro and the tests all build it here.
 */
import { copy, copyLink, type ToolPage } from "../content";
import { counties } from "../data";
import { EVENTS, RELEASE_TOKENS, outletsFor, type Outlet, type RawItem } from "./release";
import all from "./verified-all.json";

export const verified = (all as { verified: RawItem[] }).verified;

/** Story clippings in the events bands: five, each with a source line, a title and a link. */
export const BANDS = ["opening", "location", "expansion", "liquor", "expert"] as const;
const IS_NEWS = { likely: 5, maybe: 4, not: 4 } as const;
const HOW_STEPS = 4;
const KNOW = 3;

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/** Page words shown as written. */
export const PLAIN_KEYS = [
  "heroCountyLabel", "heroButton",
  "eventsTitle", "eventsMark", "storyRead",
  ...BANDS.flatMap((b) => [`band.${b}.title`, `band.${b}.line`, `band.${b}.action`, `band.${b}.source`, `band.${b}.story`]),
  "isNewsTitle", "isNewsMark", "isNewsLead", "isNewsSources",
  ...(Object.entries(IS_NEWS) as [string, number][]).flatMap(([c, n]) => [`isNews.${c}.title`, ...range(n).flatMap((i) => [`isNews.${c}.i${i}.title`, `isNews.${c}.i${i}.line`])]),
  "howTitle", "howMark", "howSources",
  ...range(HOW_STEPS).flatMap((i) => [`how.s${i}.title`, `how.s${i}.line`]),
  "formTitle", "formMark", "site.label", "site.hint", "site.button",
  "site.loading", "site.found", "site.partial", "site.empty", "site.badAddress", "site.unreadable", "site.rateLimited", "site.failed",
  "manualToggle", "cardEmpty", "cardEmptyNote", "cardManual",
  "card.name", "card.address", "card.phone", "card.website", "card.type", "card.description", "pic.title", "pic.note", "pic.share",
  "checkTitle", "checkNote", "f.event", "f.county", "f.date", "f.dateHint",
  "optTitle", "optNote", "opt.name", "opt.title", "opt.email", "opt.emailHint", "opt.emailPrivacy", "lead.saved", "lead.failed", "opt.quote", "opt.quoteHint", "opt.hours", "opt.jobs", "opt.details", "opt.detailsHint",
  "err.business", "err.required", "err.date", "err.email", "err.jobs", "err.quoteName", "buildButton", "noScript",
  "reportTitle", "reportMark", "letterKind", "photoLabel", "photoButton", "photoRemove",
  "actPdf", "actEmail", "actCopy", "copied", "copyFailed", "sendTitle",
  "send.businessNews", "send.newsTip", "send.pressRelease", "send.patch",
  "knowTitle", ...range(KNOW).flatMap((i) => [`know.k${i}.title`, `know.k${i}.line`]),
] as const;
/** Page templates and the tokens each may use. */
export const TEMPLATE_TOKENS = {
  heroMapLabel: ["county"],
  cardFrom: ["host"],
  errSummary: ["count"],
  sendCounty: ["county"],
} as const;

const none = (keys: readonly string[]) => Object.fromEntries(keys.map((k) => [k, [] as const]));

export function buildSetup(doc: ToolPage) {
  const releaseKeys = Object.keys(RELEASE_TOKENS);
  const t = copy(doc, [...PLAIN_KEYS, ...(Object.keys(TEMPLATE_TOKENS) as (keyof typeof TEMPLATE_TOKENS)[]), ...releaseKeys], {
    tokens: { ...none(PLAIN_KEYS), ...TEMPLATE_TOKENS, ...RELEASE_TOKENS },
  }) as Record<string, string>;
  const stories = Object.fromEntries(BANDS.map((b) => [b, copyLink(doc, `band.${b}.href`)]));
  const countyNames = counties.map((c) => c.name).sort((a, b) => a.localeCompare(b));
  const events = EVENTS.map((id) => ({ id, label: t[`event.${id}`] }));
  const sendTo: Record<string, Outlet[]> = Object.fromEntries(countyNames.map((c) => [c, outletsFor(c, verified)]));
  const releaseCopy = Object.fromEntries(releaseKeys.map((k) => [k, t[k]]));
  return { t, stories, countyNames, events, sendTo, releaseCopy, isNews: IS_NEWS, howSteps: range(HOW_STEPS), know: range(KNOW) };
}

/** The county the hero starts on. */
export const DEFAULT_COUNTY = "Frederick County";
