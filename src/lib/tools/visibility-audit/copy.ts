/**
 * Tool 07, visibility audit: the copy keys its toolPage document must hold, the {tokens} each may use,
 * and the typed record the component and its script share. Pure: no DOM, network or data files.
 */
import { DATA_CHECKS, LISTING_CHECKS } from "../scan-query";
import { tradeKey } from "../text";

/**
 * The tool offers every County Business Patterns industry in the data (data.ts `industries`; the page
 * reads them, this module stays data-free). Each needs a label (tradeKey) and a search phrase (phraseKey).
 */
export { tradeKey };
export const phraseKey = <N extends string>(naics: N) => `phrase${naics}` as const;
/** The copy keys every offered trade needs. */
export const tradeCopyKeys = (trades: readonly string[]): TradeKey[] => [...trades.map(tradeKey), ...trades.map(phraseKey)];
export type TradeKey = `trade${string}` | `phrase${string}`;
const checkIds = [...DATA_CHECKS, ...LISTING_CHECKS] as const;
type CheckKey = `check.${(typeof checkIds)[number]}`;

/** Keys shown as written: no {tokens} allowed. */
export const PLAIN_KEYS = [
  "formEyebrow", "formTitle", "formLead", "noScript",
  "listingLabel", "listingHint", "listingListLabel", "listingSearching", "listingNone", "listingError",
  "listingUnavailable", "listingRateLimited", "listingChange", "listingDetailsError", "errListing",
  "siteLabel", "siteHint", "tradeLabel", "zipsLabel", "runLabel", "runBusy", "auditLoading", "auditDone",
  "errZipsEmpty", "errZipsInvalid", "errSite",
  "youEyebrow", "youTitle", "youLabel", "youMissing", "rowChecks", "rowRank", "rowReviews", "rowPages",
  "noListing", "noSite", "scanLoading", "scanError", "scanRateLimited", "scanNotConfigured", "scanNotFound", "scanBadRequest",
  "siteRateLimited",
  "checksTitle", "checkPass", "checkFail", "checkSignin",
  "marketEyebrow", "marketTitle", "statsLabel", "statHomes", "statPre1980", "statOwner", "statMissing",
  "barsTitle",
  "tableTitle", "colZip", "colRank", "colPage", "colHomes", "colPre1980", "colOwner", "colFirms",
  "cellMissing", "cellLoading", "cellFailed", "firmsNone", "rankNone", "rankFailed", "rankSkipped", "pageNone", "pageSkipped", "pageFailed",
  "placesTitle", "placesFound", "placesMissing", "placesEmpty", "sitemapTruncated",
  "sourcesLabel", "liveNote",
  ...checkIds.map((id) => `check.${id}` as CheckKey),
] as const;
export const OPTIONAL_KEYS = ["ctaTitle", "ctaLabel", "ctaHref"] as const;

/** Keys with {tokens}, and the only tokens each may use. */
export const TEMPLATES = {
  zipsHint: ["max"],
  errZipsTooMany: ["max"],
  errZipsUnknown: ["zips"],
  listingPicked: ["name"],
  rowChecksValue: ["passed", "total"],
  rowRankValue: ["rank"],
  rowRankNote: ["found", "checked"],
  rowRankNone: ["depth"],
  rowReviewsValue: ["count"],
  rowReviewsRating: ["rating"],
  rowPagesValue: ["found", "total"],
  siteLoading: ["site"],
  siteError: ["site"],
  siteNotFound: ["site"],
  siteBadRequest: ["site"],
  statFirms: ["trade"],
  statOwnerNote: ["share"],
  sumPartial: ["count"],
  firmsPartial: ["count"],
  marketLoading: ["county"],
  marketError: ["county"],
  countyLine: ["firms", "trade", "county", "homes", "perFirm"],
  countyLineNoFirms: ["trade", "county"],
  tableCaption: ["trade"],
  rankAt: ["rank"],
  placesLead: ["site", "pages", "sitemaps"],
  fetched: ["date"],
} as const;

export type PlainKey = (typeof PLAIN_KEYS)[number];
export type TemplateKey = keyof typeof TEMPLATES;
export type OptionalKey = (typeof OPTIONAL_KEYS)[number];
export type VisibilityCopy = Record<PlainKey | TemplateKey | TradeKey, string> & Partial<Record<OptionalKey, string>>;

export const COPY_KEYS = [...PLAIN_KEYS, ...(Object.keys(TEMPLATES) as TemplateKey[])];
export const COPY_TOKENS: Record<string, readonly string[]> = { ...Object.fromEntries([...PLAIN_KEYS, ...OPTIONAL_KEYS].map((k) => [k, []])), ...TEMPLATES };

/** Keys only the page itself shows; the script is handed every other key. */
export const PAGE_ONLY = ["formEyebrow", "formTitle", "formLead", "noScript", "sourcesLabel", "fetched", "ctaTitle", "ctaLabel", "ctaHref"] as const satisfies ReadonlyArray<PlainKey | TemplateKey | OptionalKey>;
export type ScriptCopy = Omit<VisibilityCopy, (typeof PAGE_ONLY)[number]>;

/** The words the browser script needs, typed, so a misspelt key fails the type check. */
export function scriptCopy(t: VisibilityCopy): ScriptCopy {
  const skip = new Set<string>(PAGE_ONLY);
  return Object.fromEntries(Object.entries(t).filter(([k]) => !skip.has(k))) as ScriptCopy;
}
