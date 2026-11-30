/**
 * Server-only assembly for the local news plan tool: reads and validates the toolPage copy (every key,
 * with the tokens each may use), checks every step's "why" source is listed in the page's sources, and
 * filters the verified items. The page and the tests both build it here.
 */
import { copy, copyLink, copyList, docName, type ToolPage } from "../content";
import { counties } from "../data";
import { EVENTS, PLAN_TOKENS, SOURCE_KEYS, usableItems, type Item, type PlanCopy, type RawItem } from "./plan";
import all from "./verified-all.json";

/** Page words shown as written. */
export const PLAIN_KEYS = [
  "howTitle", "formEyebrow", "formTitle", "formNote",
  "f.event.label", "f.event.choose", "f.county.label", "f.county.choose", "f.business.label",
  "f.date.label", "f.date.hint", "f.email.label",
  "err.required", "err.email", "err.date", "submitButton", "noScript",
  "planTitle", "whyLabel", "benefitLabel", "howLabel", "copyButton", "openButton", "copied", "copyFailed",
  "draftLabel", "draftHint", "draftCopy", "notConfirmedTitle", "followTitle", "followStop", "lateNote", "membersOnly", "membersUnstated",
  "paidTitle", "paidIntro", "paidLabel", "noneConfirmed",
  "ctaText", "ctaButton", "ctaHref", "sourcesLabel",
] as const;
/** Page templates and the tokens each may use. */
export const TEMPLATE_TOKENS = {
  checkedOn: ["date"],
  ruleLine: ["rule"],
  requestBy: ["date"],
  followLine: ["from", "to"],
  draftWords: ["count"],
  planFor: ["business", "county"],
  errSummary: ["count"],
} as const;

const none = (keys: readonly string[]) => Object.fromEntries(keys.map((k) => [k, [] as const]));
/** The verified items the tool may use (see plan.ts usableItems). */
export const items: Item[] = usableItems((all as { verified: RawItem[] }).verified);

export function buildSetup(doc: ToolPage) {
  const planKeys = Object.keys(PLAN_TOKENS);
  const optional = ["step.ribbon.note", "step.patch.note", "step.ready.note"];
  const t = copy(doc, [...PLAIN_KEYS, ...(Object.keys(TEMPLATE_TOKENS) as (keyof typeof TEMPLATE_TOKENS)[]), ...planKeys.filter((k) => !optional.includes(k))], {
    optional,
    tokens: { ...none(PLAIN_KEYS), ...TEMPLATE_TOKENS, ...PLAN_TOKENS },
  }) as Record<string, string>;
  const how = copyList(doc, "howStep", { min: 3 });

  const sourceUrls = new Set((doc.sources ?? []).map((s) => s.url));
  const planCopy: PlanCopy = Object.fromEntries(planKeys.filter((k) => t[k] !== undefined).map((k) => [k, t[k]]));
  for (const key of SOURCE_KEYS) {
    const url = copyLink(doc, key);
    if (!sourceUrls.has(url)) throw new Error(`${docName(doc)}: copy "${key}" (${url}) must also be listed in the page's sources.`);
    planCopy[key] = url;
  }
  const ctaHref = copyLink(doc, "ctaHref", { allowPath: true });
  const countyNames = counties.map((c) => c.name).sort((a, b) => a.localeCompare(b));
  const events = EVENTS.map((e) => ({ id: e, label: t[`event.${e}.label`] }));
  return { t, how, ctaHref, planCopy, countyNames, events, items };
}
