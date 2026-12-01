/**
 * Google Profile Audit (tool folder local-seo-checks): the copy keys its toolPage document must hold,
 * and the pure logic that turns a scan (src/lib/tools/scan-query.ts) into the words shown. Used by the
 * component at build time and by its script in the browser, so both read the same keys the same way.
 * Layout: the owner's approved boards GPA-00 Form B, GPA-01 Overview A, GPA-02 Checklist A, GPA-03
 * Rank A, GPA-04 Town pages A, GPA-05 Review A and GPA-06 Sources A.
 */
import { formatDate, formatNumber } from "../format";
import type { Check, CheckId, RankPoint, ScanError } from "../scan-query";
import { DATA_CHECKS, LISTING_CHECKS, POST_RECENT_DAYS } from "../scan-query";
import { fill } from "../text";
import { hoursSummary } from "./zips";

/** Keys shown as written: no {tokens} allowed. */
export const PLAIN_KEYS = [
  // form (GPA-00 B)
  "formTitle", "formMark", "formLead", "formAfterHint", "formPickedLead", "tradeHint", "exampleTag", "heroMapLabel", "noScript",
  // what you get (GPA-00b A)
  "wygTitle", "wygMark", "wygLead", "wygMapTitle", "wygMapText", "wygChecksTitle", "wygChecksText", "wygRatingTitle", "wygRatingText", "wygReviews",
  "wygRowsTitle", "wygRowsText", "wygCheck1", "wygCheck2", "wygCheck3", "wygCheck4", "wygCheck5", "wygCheck6", "wygCheck7", "wygCheck8", "bandTop", "bandNear", "bandDeep", "bandNone",
  "businessLabel", "businessPlaceholder", "suggestionsLabel", "businessSearching", "businessNone", "businessError", "businessUnavailable", "businessRateLimited", "businessRequired", "businessChange", "notListed", "notYours",
  "phraseLabel", "phraseHint", "phraseOwn", "runButton", "runBusy", "photoCredit",
  "zipsLabel", "zipsNone", "zipsNoArea", "zipsLoading", "zipsFailed", "zipsHidden", "zipsPickTitle", "zipsPickedOne", "countyLabel", "countyChoose",
  "error.badRequest", "error.notFound", "error.rateLimited", "error.upstreamFailed", "error.notConfigured", "error.network",
  "nameMissing",
  // overview (GPA-01 A)
  "overGapLead", "statMissLabel", "statPagesLabel", "statPagesNone", "statLoading", "overTilesLabel", "tileNone", "tileFailed", "checksStatLabel", "townsStatLabel", "townsStatLabelOne", "townsStatNoSite", "townsStatUnread", "townsStatLoading", "listAnd",
  // checklist (GPA-02 A)
  "checksTitle", "checksMark", "checksLead", "state.pass", "state.fail", "cardCall", "cardDirections", "cardReview", "cardPhotos", "cardHoursNone",
  "check.status.title", "check.status.pass", "check.status.failTemporary", "check.status.failPermanent", "check.status.failFuture", "check.status.failUnknown",
  "check.category.title", "check.category.passNoLabel", "check.category.fail",
  "check.hours.title", "check.hours.pass", "check.hours.fail",
  "check.photos.title", "check.photos.passOne", "check.photos.fail",
  "check.website.title", "check.website.fail",
  "check.reviews.title", "check.reviews.passNoRatingOne", "check.reviews.fail",
  "check.reviewLink.title", "check.reviewLink.pass", "check.reviewLink.fail",
  "check.serviceArea.title", "check.serviceArea.area", "check.serviceArea.storefront",
  "check.posts.title", "check.posts.failNever",
  "check.replies.title",
  // rank (GPA-03 A)
  "mapTitle", "mapMark", "tableTitle", "tableMark", "tableLead", "firmsNote", "rankTitle", "rankLead", "rankNoArea", "mapOff", "mapFailed", "listTitle", "listHomesNone", "listFailed",
  // town pages (GPA-04 A)
  "townsLead", "townNone", "townsNoSite",
  // review (GPA-05 A)
  "reviewTitle", "reviewMark", "reviewLead", "signTitle", "reviewLinkLabel", "copyButton", "reviewOpen", "newTab", "reviewTest", "copyDone", "copyFailed", "qrTooLong", "reviewMissing",
  // sources (GPA-06 A)
  "sourcesLabel", "srcProfile", "srcFirms", "srcHomes", "srcPages", "srcPagesText", "srcMap", "srcMapText",
] as const;

/** Keys with {tokens}, and the only tokens each may use. */
export const TEMPLATES = {
  exTagNone: ["town"],
  mapPlace: ["county"],
  businessPicked: ["name"],
  phraseRequired: ["min", "max"],
  phraseHintTrade: ["trade"],
  formTitlePicked: ["business"],
  runButtonPicked: ["business"],
  zipsTitle: ["count"],
  zipsTitleOne: [],
  zipsNote: ["county", "phrase", "max"],
  zipsNoteNoPhrase: ["county", "max"],
  zipsNoteArea: ["county", "max"],
  zipsAllTitle: ["count"],
  zipsPicked: ["count"],
  zipsPickNote: ["county"],
  zipsAllNote: ["county"],
  zipsAll: ["count"],
  zipsNear: ["count"],
  zipsMax: ["max"],
  scanLoading: ["phrase"],
  scanError: ["reason"],
  overGapTitle: ["name"],
  overGapMark: ["missing", "total"],
  overGapNoneTitle: ["name"],
  overGapNoneMark: ["total"],
  statMiss: ["missing", "total"],
  statMissHomes: ["count"],
  statTop: ["found", "checked"],
  statTopLabel: ["top"],
  statPages: ["found", "total"],
  statHomesAll: ["total"],
  mapFor: ["phrase"],
  colFirmsTrade: ["trade"],
  srcFirmsText: ["name"],
  overTitle: ["name", "top"],
  overMark: ["found", "checked"],
  overMarkOne: ["found"],
  overTitleNoRank: ["name"],
  overLead: ["phrase", "count"],
  overLeadOne: ["phrase"],
  overLeadCounty: ["phrase", "count", "county"],
  overFailed: ["failed"],
  tileNoneNote: ["depth"],
  legendTop: ["top"],
  legendMid: ["from", "depth"],
  legendNone: ["depth"],
  reviewsStat: ["count"],
  reviewsStatOne: [],
  reviewsStatNone: [],
  ratingLabel: ["rating"],
  checksStat: ["passed", "total"],
  townsStat: ["found", "total"],
  townsHave: ["list"],
  townsHaveOne: ["list"],
  townsMissing: ["list"],
  townsMissingOne: ["list"],
  "check.category.pass": ["type"],
  "check.photos.pass": ["count"],
  "check.photos.passMax": ["count"],
  "check.website.pass": ["host"],
  "check.reviews.pass": ["count", "rating"],
  "check.reviews.passNoRating": ["count"],
  "check.reviews.passOne": ["rating"],
  "check.posts.pass": ["date"],
  "check.posts.fail": ["date", "days"],
  "check.replies.pass": ["read"],
  "check.replies.fail": ["replied", "read"],
  rankMark: ["phrase"],
  mapLabel: ["county", "name"],
  mapTop: ["top"],
  mapNear: ["from", "near"],
  mapDeep: ["from", "depth"],
  mapNone: ["depth"],
  mapCounty: ["county"],
  listHomes: ["count"],
  listNoneNote: ["depth"],
  townsTitle: ["found", "total"],
  townsMark: [],
  townsTitleOne: ["found"],
  townsMarkOne: [],
  townSuggest: ["url"],
  townsNoSitemap: ["site"],
  townsFailed: ["site"],
  townsLoading: ["site"],
  qrLabel: ["name"],
  srcProfileText: ["date"],
  srcProfileTextLater: [],
  srcHomesText: ["name"],
} as const;

export type PlainKey = (typeof PLAIN_KEYS)[number];
export type TemplateKey = keyof typeof TEMPLATES;
export type ScanCopy = Record<PlainKey | TemplateKey, string>;

export const COPY_KEYS = [...PLAIN_KEYS, ...(Object.keys(TEMPLATES) as TemplateKey[])];
export const COPY_TOKENS: Record<string, readonly string[]> = { ...Object.fromEntries(PLAIN_KEYS.map((k) => [k, []])), ...TEMPLATES };

/** Highlighted words each title must contain (checked at build time). */
export const MARKS = [["formTitle", "formMark"], ["wygTitle", "wygMark"], ["checksTitle", "checksMark"], ["reviewTitle", "reviewMark"], ["tableTitle", "tableMark"]] as const;

const ERROR_KEY: Record<ScanError | "network", PlainKey> = {
  "bad-request": "error.badRequest",
  "not-found": "error.notFound",
  "rate-limited": "error.rateLimited",
  "upstream-failed": "error.upstreamFailed",
  "not-configured": "error.notConfigured",
  network: "error.network",
};

/**
 * The words for an error code from the route (anything unknown reads as a network failure):
 * the {reason} that fills the scanError message.
 */
export function errorReason(code: unknown, t: ScanCopy): string {
  return t[typeof code === "string" && Object.hasOwn(ERROR_KEY, code) ? ERROR_KEY[code as ScanError] : ERROR_KEY.network];
}

export type CheckView = { id: CheckId; state: Check["state"]; stateLabel: string; title: string; result: string };

const n = (v: number) => formatNumber(v) ?? String(v);

/** One audit row's words: its title and what the listing shows. */
export function checkView(check: Check, t: ScanCopy): CheckView {
  const base = { id: check.id, state: check.state, stateLabel: t[`state.${check.state}`], title: t[`check.${check.id}.title`] };
  const result = ((): string => {
    switch (check.id) {
      case "status":
        if (check.state === "pass") return t["check.status.pass"];
        return t[({ temporary: "check.status.failTemporary", permanent: "check.status.failPermanent", future: "check.status.failFuture", unknown: "check.status.failUnknown" } as const)[check.detail ?? "unknown"]];
      case "category":
        if (check.state === "fail") return t["check.category.fail"];
        return check.label ? fill(t["check.category.pass"], { type: check.label }) : t["check.category.passNoLabel"];
      case "hours":
        if (check.state === "fail") return t["check.hours.fail"];
        return hoursSummary(check.days ?? []) ?? t["check.hours.pass"];
      case "photos": {
        if (check.state === "fail") return t["check.photos.fail"];
        if (check.count === 1 && !check.capped) return t["check.photos.passOne"];
        return fill(t[check.capped ? "check.photos.passMax" : "check.photos.pass"], { count: n(check.count) });
      }
      case "website":
        return check.state === "pass" && check.host ? fill(t["check.website.pass"], { host: check.host }) : t["check.website.fail"];
      case "reviews": {
        if (check.state === "fail") return t["check.reviews.fail"];
        const rating = formatNumber(check.rating, 1);
        if (check.count === 1) return rating ? fill(t["check.reviews.passOne"], { rating }) : t["check.reviews.passNoRatingOne"];
        return rating ? fill(t["check.reviews.pass"], { count: n(check.count), rating }) : fill(t["check.reviews.passNoRating"], { count: n(check.count) });
      }
      case "reviewLink":
        return t[check.state === "pass" ? "check.reviewLink.pass" : "check.reviewLink.fail"];
      case "serviceArea":
        return t[check.kind === "service-area" ? "check.serviceArea.area" : "check.serviceArea.storefront"];
      case "posts": {
        const date = check.latest ? (formatDate(new Date(check.latest)) ?? "") : "";
        if (check.state === "pass") return fill(t["check.posts.pass"], { date });
        return date ? fill(t["check.posts.fail"], { date, days: n(POST_RECENT_DAYS) }) : t["check.posts.failNever"];
      }
      case "replies":
        return check.state === "pass" ? fill(t["check.replies.pass"], { read: n(check.read) }) : fill(t["check.replies.fail"], { replied: n(check.replied), read: n(check.read) });
    }
  })();
  return { ...base, result };
}

/** Passed checks out of those the scan made (shared, in scan-query.ts). */
export { auditCounts } from "../scan-query";

/** Every check id the tool can show, for copy coverage checks. */
export const ALL_CHECKS: readonly CheckId[] = [...DATA_CHECKS, ...LISTING_CHECKS];

/** Counts behind the overview title. */
export function rankCounts(points: readonly Pick<RankPoint, "rank" | "ok">[], top: number): { checked: number; found: number; top3: number; failed: number } {
  const ok = points.filter((p) => p.ok);
  return { checked: ok.length, found: ok.filter((p) => p.rank !== null).length, top3: ok.filter((p) => p.rank !== null && (p.rank as number) <= top).length, failed: points.length - ok.length };
}
