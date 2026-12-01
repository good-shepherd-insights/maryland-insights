/**
 * Words and numbers the BEPS Covered Building Check shows, shared by the build (Tool.astro) and the browser script so the
 * prerendered example and a visitor's result read the same. Every word is the toolPage's copy.
 */
import { formatNumber } from "../format";
import { fill } from "../text";
import { checkSite, feeSchedule, niceCase, programState, THRESHOLD_SQFT, type Check, type FeeYear, type Program, type Site } from "./help";

/** Copy keys the view needs (resolved by the tool from Sanity, passed to the script as one object). */
export const VIEW_KEYS = [
  "resCoveredMark", "resCoveredRest", "resExcludedMark", "resExcludedRest", "resMontMark", "resMontRest", "resSmallMark", "resSmallRest", "resNoneMark", "resNoneRest", "resUnknownMark", "resUnknownRest",
  "noneText", "recNotListed", "recListed",
  "chkSizeOver", "chkSizeUnder", "chkSizeNone", "chkSizeText", "chkUseCovered", "chkUseCoveredText", "chkUseExempt", "chkUseExemptText", "chkUseExcluded",
  "excl.school", "excl.hospital", "excl.manufacturing", "excl.agricultural", "chkUseUnknown", "chkUseUnknownText", "chkUseNoRow", "chkUseNoRowText",
  "chkCountyOut", "chkCountyOutText", "chkCountyIn", "chkCountyInText", "chkConfirm", "chkConfirmText", "flagSize", "flagSizeText", "mapLabel",
  "dueTitle", "dueTitleGeneric", "dueMark", "dueLead", "dueLeadNoLimit", "dueLeadExempt", "dueLeadExcluded", "dueLeadMont", "dueLeadNoSize", "dueLeadNone", "t4Title", "t4Text", "t5Title", "t5Text", "t45Generic", "t4GenericText", "t5GenericText",
  "outLimitSub", "outOver", "outOverSub", "outUnder", "outUnderSub", "tons", "chartAlt",
  "moneyTitle", "moneyTitleGeneric", "moneyMark", "st.open", "st.closing", "st.closed", "st.notLaunched", "st.rolling",
  "m.grant.next", "m.grant.after", "m.empower.next", "m.empower.after", "m.pace.in", "m.pace.own", "m.pace.none", "m.pace.any", "m.pace.status",
] as const;
export type ViewKey = (typeof VIEW_KEYS)[number];
export type ViewCopy = Record<ViewKey, string>;
/** The {tokens} each templated key may use. */
export const VIEW_TOKENS: Partial<Record<ViewKey, readonly string[]>> = {
  noneText: ["query"], recListed: ["sqft"], chkUseCovered: ["use"], chkUseExempt: ["use"], chkUseExcluded: ["use"], chkUseNoRow: ["use"], flagSize: ["sqft"],
  mapLabel: ["county", "address"], dueTitle: ["address"], dueLead: ["use"], dueLeadExempt: ["use"], t4Title: ["kg"], t4Text: ["tons"], t5Title: ["kg"], t5Text: ["tons"],
  outLimitSub: ["kg"], tons: ["tons"], chartAlt: ["list"], moneyTitle: ["county"],
  "st.open": ["date"], "st.closing": ["date"], "st.closed": ["date"], "m.pace.in": ["county"], "m.pace.own": ["county"], "m.pace.none": ["county"],
};

export const n = (v: number | null | undefined) => formatNumber(v ?? null) ?? "";
/** Tons with one decimal under 100 ("14.3"), whole above. */
export const tonsText = (t: number) => (t >= 100 ? n(Math.round(t)) : (Math.round(t * 10) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 }));
export const money = (dollars: number) => `$${n(dollars)}`;
/** "7211 Bank Ct" (street only) and "7211 Bank Ct, Frederick 21703". */
export const streetOf = (s: Site) => niceCase(s.address) || s.ubid || "";
export const placeOf = (s: Site) => [niceCase(s.address), [niceCase(s.city), s.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");

export type Line = { title: string; text: string; tone: "ok" | "warn" | "no" | "info" };
export type Result = { check: Check; head: { mark: string; rest: string }; checks: Line[]; flag: Line | null; sizeShare: number | null };

/** The heading, the four checks and any data flag for one listed building. */
export function resultOf(site: Site, t: ViewCopy): Result {
  const check = checkSite(site);
  const use = site.use && !/^unknown$/i.test(site.use) ? site.use : "";
  const head =
    check.verdict === "montgomery" ? { mark: t.resMontMark, rest: t.resMontRest }
    : check.verdict === "excluded" ? { mark: t.resExcludedMark, rest: t.resExcludedRest }
    : check.verdict === "small" ? { mark: t.resSmallMark, rest: t.resSmallRest }
    : check.verdict === "unknown" ? { mark: t.resUnknownMark, rest: t.resUnknownRest }
    : { mark: t.resCoveredMark, rest: t.resCoveredRest };
  const size: Line =
    site.sqft === null || !(site.sqft > 0) ? { title: t.chkSizeNone, text: t.chkSizeText, tone: "warn" }
    : site.sqft >= THRESHOLD_SQFT ? { title: t.chkSizeOver, text: t.chkSizeText, tone: "ok" }
    : { title: t.chkSizeUnder, text: t.chkSizeText, tone: "warn" };
  const useLine: Line =
    check.exclusion ? { title: fill(t.chkUseExcluded, { use }), text: t[`excl.${check.exclusion}`], tone: "no" }
    : !use ? { title: t.chkUseUnknown, text: t.chkUseUnknownText, tone: "warn" }
    : check.type && check.limits === null ? { title: fill(t.chkUseExempt, { use }), text: t.chkUseExemptText, tone: "ok" }
    : check.flags.includes("noRow") ? { title: fill(t.chkUseNoRow, { use }), text: t.chkUseNoRowText, tone: "warn" }
    : { title: fill(t.chkUseCovered, { use }), text: t.chkUseCoveredText, tone: "ok" };
  const county: Line = check.verdict === "montgomery" ? { title: t.chkCountyIn, text: t.chkCountyInText, tone: "info" } : { title: t.chkCountyOut, text: t.chkCountyOutText, tone: "ok" };
  const confirm: Line = { title: t.chkConfirm, text: t.chkConfirmText, tone: "info" };
  const flag = check.flags.includes("implausibleSize") ? { title: fill(t.flagSize, { sqft: n(site.sqft) }), text: t.flagSizeText, tone: "warn" as const } : null;
  const sizeShare = site.sqft && site.sqft > 0 && !flag ? Math.min(1, THRESHOLD_SQFT / Math.max(site.sqft, THRESHOLD_SQFT)) : null;
  return { check, head, checks: [size, useLine, county, confirm], flag, sizeShare };
}

/** The timeline's lead and its two limit steps for a building: its own limits only when they apply and can be trusted. */
export function limitSteps(site: Site, check: Check, t: ViewCopy): { lead: string; s4: { title: string; text: string }; s5: { title: string; text: string } } {
  const general = { s4: { title: t.t45Generic, text: t.t4GenericText }, s5: { title: t.t45Generic, text: t.t5GenericText } };
  if (check.verdict === "montgomery") return { lead: t.dueLeadMont, ...general };
  if (check.verdict === "excluded") return { lead: t.dueLeadExcluded, ...general };
  if (check.type && check.limits === null) return { lead: fill(t.dueLeadExempt, { use: check.type }), ...general };
  if (!check.limits) return { lead: t.dueLeadNoLimit, ...general };
  if (!site.sqft || site.sqft <= 0 || check.flags.includes("implausibleSize")) return { lead: t.dueLeadNoSize, ...general };
  const [a, b] = check.limits;
  return {
    lead: fill(t.dueLead, { use: check.type ?? "" }),
    s4: { title: fill(t.t4Title, { kg: String(a) }), text: fill(t.t4Text, { tons: tonsText((a * site.sqft) / 1000) }) },
    s5: { title: fill(t.t5Title, { kg: String(b) }), text: fill(t.t5Text, { tons: tonsText((b * site.sqft) / 1000) }) },
  };
}

/** The fee table for the cost section. */
export function costOf(limits: readonly [number, number], sqft: number, tons: number): { years: FeeYear[]; first: FeeYear; max: number } {
  const years = feeSchedule(limits, sqft, tons);
  return { years, first: years[0], max: Math.max(1, ...years.map((y) => y.fee)) };
}

const SHORT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
const LONG = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });

/** A funding row's status words on a date. */
export function statusOf(p: Program, now: number, t: ViewCopy): { state: ReturnType<typeof programState>; label: string } {
  const state = programState(p, now);
  const end = p.closes ? Date.parse(p.closes) : 0;
  const label =
    state === "notLaunched" ? t["st.notLaunched"]
    : state === "rolling" ? t["st.rolling"]
    : state === "closed" ? fill(t["st.closed"], { date: LONG.format(end) })
    : state === "closing" ? fill(t["st.closing"], { date: SHORT.format(end) })
    : fill(t["st.open"], { date: SHORT.format(end) });
  return { state, label };
}
