/**
 * Tool 07, visibility audit: the copy keys its toolPage document must hold, the {tokens} each may use,
 * and the typed record the component and its script share. Pure: no DOM, network or data files.
 */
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

/** Keys shown as written: no {tokens} allowed. Layout: boards LSA-01 Hero A, LSA-01b What you get A,
 * LSA-02 Gaps A, LSA-03 ZIP table A, LSA-04 Market A and LSA-05 Close A. */
export const PLAIN_KEYS = [
  // hero and form
  "formTitle", "formMark", "formLead", "formAfterHint", "noScript", "exampleTag", "heroMapLabel",
  "listingLabel", "listingPlaceholder", "listingListLabel", "listingSearching", "listingNone", "listingError",
  "listingUnavailable", "listingRateLimited", "listingChange", "listingDetailsError", "errListing", "notListed", "notYours",
  "siteLabel", "siteHint", "tradeLabel", "zipsLabel", "runLabel", "runBusy", "auditLoading", "auditDone",
  "errZipsEmpty", "errZipsInvalid", "errSite",
  "legendBoth", "legendMaps", "legendPage", "legendNone", "legendOff",
  // what you get
  "wygTitle", "wygMark", "wygLead", "wygMapTitle", "wygMapText", "wygMissTitle", "wygMissText", "wygMissLabel", "wygRowsTitle", "wygRowsText",
  "colMapsShort", "colPageShort", "yes", "no",
  // gaps, table, market
  "gapsLead", "gapsMapLabel",
  "noSite", "scanLoading", "scanError", "scanRateLimited", "scanNotConfigured", "scanNotFound", "scanBadRequest", "siteRateLimited",
  "tableTitle", "tableMark", "tableLead", "colZip", "colRank", "colPage", "colHomes", "colPre1980", "colOwner", "colFirms",
  "cellMissing", "cellLoading", "cellFailed", "firmsNone", "rankNone", "rankFailed", "pageNone", "pageFailed",
  "marketTitle", "marketMark", "statHomes", "statPre1980", "statOwner", "statFirmsNote", "statFirmsUnpublished", "statMissing", "barsTitle",
  // close
  "ctaTitle", "ctaMark", "ctaLine", "ctaLabel", "ctaHref",
  "sourcesLabel",
] as const;
export const OPTIONAL_KEYS = [] as const;

/** Keys with {tokens}, and the only tokens each may use. */
export const TEMPLATES = {
  formTitlePicked: ["business"],
  runPicked: ["business"],
  zipsAutoHint: ["count", "max"],
  errZipsTooMany: ["max"],
  errZipsUnknown: ["zips"],
  listingPicked: ["name"],
  legendCount: ["label", "count"],
  gapsTitle: ["missing", "total"],
  gapsMark: ["missing", "total"],
  gapsTitleNone: ["total"],
  gapsMarkNone: ["total"],
  gapsOutside: ["list", "county"],
  siteLoading: ["site"],
  siteError: ["site"],
  siteNotFound: ["site"],
  siteBadRequest: ["site"],
  statFirms: ["trade"],
  statPre1980Note: ["count"],
  sumPartial: ["count"],
  firmsPartial: ["count"],
  marketLoading: ["county"],
  marketError: ["county"],
  rankAt: ["rank"],
  tagNone: ["town"],
  fetched: ["date"],
} as const;

export type PlainKey = (typeof PLAIN_KEYS)[number];
export type TemplateKey = keyof typeof TEMPLATES;
export type OptionalKey = (typeof OPTIONAL_KEYS)[number];
export type VisibilityCopy = Record<PlainKey | TemplateKey | TradeKey, string>;

export const COPY_KEYS = [...PLAIN_KEYS, ...(Object.keys(TEMPLATES) as TemplateKey[])];
export const COPY_TOKENS: Record<string, readonly string[]> = { ...Object.fromEntries(PLAIN_KEYS.map((k) => [k, []])), ...TEMPLATES };

/** Keys only the page itself shows; the script is handed every other key. */
export const PAGE_ONLY = ["noScript", "sourcesLabel", "fetched", "ctaTitle", "ctaMark", "ctaLine", "ctaLabel", "ctaHref", "wygTitle", "wygMark", "wygLead", "wygMapTitle", "wygMapText", "wygMissTitle", "wygMissText", "wygMissLabel", "wygRowsTitle", "wygRowsText", "heroMapLabel"] as const satisfies ReadonlyArray<PlainKey | TemplateKey>;
export type ScriptCopy = Omit<VisibilityCopy, (typeof PAGE_ONLY)[number]>;

/** The words the browser script needs, typed, so a misspelt key fails the type check. */
export function scriptCopy(t: VisibilityCopy): ScriptCopy {
  const skip = new Set<string>(PAGE_ONLY);
  return Object.fromEntries(Object.entries(t).filter(([k]) => !skip.has(k))) as ScriptCopy;
}
