/**
 * Local SEO checks (tool 05): the copy keys its toolPage document must hold, and the pure logic
 * that turns a scan (src/lib/tools/scan-query.ts) into the words shown. Used by the component at
 * build time and by its script in the browser, so both read the same keys the same way.
 */
import { formatNumber } from "../format";
import type { Check, CheckId, RankPoint, ScanError } from "../scan-query";
import { DATA_CHECKS, SIGNIN_CHECKS, rankBand } from "../scan-query";
import { fill } from "../text";

/** Keys shown as written: no {tokens} allowed. */
export const PLAIN_KEYS = [
  "formEyebrow", "formTitle", "formIntro", "noScript",
  "businessLabel", "businessHint", "suggestionsLabel", "businessSearching", "businessNone", "businessError", "businessUnavailable", "businessRateLimited", "businessRequired",
  "phraseLabel", "phraseHint", "zipsLabel", "zipsInvalid", "runButton", "runBusy",
  "error.badRequest", "error.notFound", "error.rateLimited", "error.upstreamFailed", "error.notConfigured", "error.network",
  "resultEyebrow", "nameMissing",
  "auditTitle", "auditIntro", "state.pass", "state.fail", "state.signin",
  "check.status.title", "check.status.rule", "check.status.pass", "check.status.failTemporary", "check.status.failPermanent", "check.status.failFuture", "check.status.failUnknown",
  "check.category.title", "check.category.rule", "check.category.passNoLabel", "check.category.fail",
  "check.hours.title", "check.hours.rule", "check.hours.pass", "check.hours.fail",
  "check.photos.title", "check.photos.rule", "check.photos.fail", "check.photos.passOne",
  "check.website.title", "check.website.rule", "check.website.fail",
  "check.reviews.title", "check.reviews.rule", "check.reviews.fail", "check.reviews.passNoRatingOne",
  "check.reviewLink.title", "check.reviewLink.rule", "check.reviewLink.pass", "check.reviewLink.fail",
  "check.serviceArea.title", "check.serviceArea.rule", "check.serviceArea.signin",
  "check.posts.title", "check.posts.rule", "check.posts.signin",
  "check.replies.title", "check.replies.rule", "check.replies.signin",
  "rankTitle", "rankIntro", "rankNoArea", "rankHow", "rankArea.zipsOne",
  "table.zip", "table.county", "table.households", "table.rank", "table.home",
  "rank.failed", "householdsMissing",
  "reviewTitle", "reviewIntro", "reviewLinkLabel", "reviewOpen", "copyButton", "copyDone", "copyFailed", "qrCaption", "qrTooLong", "reviewMissing",
  "sourcesLabel",
] as const;

/** Keys with {tokens}, and the only tokens each may use. */
export const TEMPLATES = {
  businessPicked: ["name"],
  phraseRequired: ["min", "max"],
  zipsHint: ["max"],
  zipsTooMany: ["max"],
  scanLoading: ["phrase"],
  scanError: ["reason"],
  resultTitle: ["name"],
  auditSummary: ["passed", "total"],
  "check.category.pass": ["type"],
  "check.photos.pass": ["count"],
  "check.photos.passMax": ["count"],
  "check.website.pass": ["host"],
  "check.reviews.pass": ["count", "rating"],
  "check.reviews.passNoRating": ["count"],
  "check.reviews.passOne": ["rating"],
  "rankArea.listing": ["county"],
  "rankArea.county": ["county"],
  "rankArea.zips": ["count"],
  rankSummary: ["found", "checked", "top3", "top", "phrase"],
  rankSummaryOne: ["found", "top3", "top", "phrase"],
  rankLegend: ["top"],
  rankFailedNote: ["failed"],
  "table.caption": ["phrase"],
  "rank.position": ["rank"],
  "rank.none": ["depth"],
  qrLabel: ["name"],
  sourcesFetched: ["date"],
  liveSource: ["date"],
} as const;

export type PlainKey = (typeof PLAIN_KEYS)[number];
export type TemplateKey = keyof typeof TEMPLATES;
export type ScanCopy = Record<PlainKey | TemplateKey, string>;

export const COPY_KEYS = [...PLAIN_KEYS, ...(Object.keys(TEMPLATES) as TemplateKey[])];
export const COPY_TOKENS: Record<string, readonly string[]> = { ...Object.fromEntries(PLAIN_KEYS.map((k) => [k, []])), ...TEMPLATES };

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

export type CheckView = { id: CheckId; state: Check["state"]; stateLabel: string; title: string; rule: string; result: string };

/** One audit row's words. */
export function checkView(check: Check, t: ScanCopy): CheckView {
  const base = { id: check.id, state: check.state, stateLabel: t[`state.${check.state}`], title: t[`check.${check.id}.title`], rule: t[`check.${check.id}.rule`] };
  const result = ((): string => {
    switch (check.id) {
      case "status":
        if (check.state === "pass") return t["check.status.pass"];
        return t[({ temporary: "check.status.failTemporary", permanent: "check.status.failPermanent", future: "check.status.failFuture", unknown: "check.status.failUnknown" } as const)[check.detail ?? "unknown"]];
      case "category":
        if (check.state === "fail") return t["check.category.fail"];
        return check.label ? fill(t["check.category.pass"], { type: check.label }) : t["check.category.passNoLabel"];
      case "hours":
        return t[check.state === "pass" ? "check.hours.pass" : "check.hours.fail"];
      case "photos": {
        if (check.state === "fail") return t["check.photos.fail"];
        if (check.count === 1 && !check.capped) return t["check.photos.passOne"];
        const count = formatNumber(check.count) ?? String(check.count);
        return fill(t[check.capped ? "check.photos.passMax" : "check.photos.pass"], { count });
      }
      case "website":
        return check.state === "pass" && check.host ? fill(t["check.website.pass"], { host: check.host }) : t["check.website.fail"];
      case "reviews": {
        if (check.state === "fail") return t["check.reviews.fail"];
        const count = formatNumber(check.count) ?? String(check.count);
        const rating = formatNumber(check.rating, 1);
        if (check.count === 1) return rating ? fill(t["check.reviews.passOne"], { rating }) : t["check.reviews.passNoRatingOne"];
        return rating ? fill(t["check.reviews.pass"], { count, rating }) : fill(t["check.reviews.passNoRating"], { count });
      }
      case "reviewLink":
        return t[check.state === "pass" ? "check.reviewLink.pass" : "check.reviewLink.fail"];
      default:
        return t[`check.${check.id}.signin`];
    }
  })();
  return { ...base, result };
}

/** Passed checks out of those the public listing can answer. */
export function auditCounts(checks: readonly Check[]): { passed: number; total: number } {
  const data = checks.filter((c) => c.state !== "signin");
  return { passed: data.filter((c) => c.state === "pass").length, total: data.length };
}

/** A rank cell's words. */
export function rankText(point: Pick<RankPoint, "rank" | "ok">, depth: number, t: ScanCopy): string {
  const band = rankBand(point);
  if (band === "failed") return t["rank.failed"];
  if (band === "none") return fill(t["rank.none"], { depth: formatNumber(depth) ?? String(depth) });
  return fill(t["rank.position"], { rank: formatNumber(point.rank) ?? String(point.rank) });
}

/** Where the search points came from, in words. */
export function rankAreaText(rank: { area: "zips" | "county" | "listing" | null; points: readonly unknown[]; countyName: string | null }, t: ScanCopy): string {
  if (rank.area === "zips") return rank.points.length === 1 ? t["rankArea.zipsOne"] : fill(t["rankArea.zips"], { count: formatNumber(rank.points.length) ?? String(rank.points.length) });
  return fill(t[rank.area === "county" ? "rankArea.county" : "rankArea.listing"], { county: rank.countyName ?? "" });
}

/**
 * The error code for a failed answer from /api/tool-scan: the route's own code when its body has one,
 * otherwise Google or the host failing (a 504 timeout page, a 502 HTML page). Only a request that never
 * got an answer is a network error (the caller throws "network" for that).
 */
export function scanFailure(status: number, body: unknown): ScanError {
  const code = body && typeof body === "object" ? (body as { error?: unknown }).error : undefined;
  if (typeof code === "string" && Object.hasOwn(ERROR_KEY, code) && code !== "network") return code as ScanError;
  if (status === 429) return "rate-limited";
  if (status === 400) return "bad-request";
  return "upstream-failed";
}

/** Every check id the tool can show, for copy coverage checks. */
export const ALL_CHECKS: readonly CheckId[] = [...DATA_CHECKS, ...SIGNIN_CHECKS];
