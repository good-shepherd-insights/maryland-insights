/**
 * Server-only assembly for the local PR angle finder: reads and validates the toolPage copy
 * (every key, with the tokens each may use) and joins it with data.ts into the AnglesSetup the
 * component renders and hands to its browser script. The page and the tests both build it here.
 */
import { copy, type ToolPage } from "../content";
import { bepsTotals, counties, sources } from "../data";
import { formatDate } from "../format";
import { ANGLE_KEYS, ANGLE_TOKENS, CONFIG_KEYS, parseConfig, parseTradeAngles, tradeKeys, type AnglesSetup, type ConfigKey, type Trade } from "./angles";

/** Page words shown as written. */
export const PLAIN_KEYS = [
  "pickEyebrow", "pickTitle", "pickLabel", "tradeLabel", "tradeAny",
  "leadEyebrow", "leadEyebrowAny", "copyButton", "copyHint", "pitchShow", "pitchHide", "sourceLabel",
  "copied", "copiedShort", "copyFailed", "noScript",
  "methodTitle", "ctaText", "ctaButton", "ctaHref", "sourcesLabel",
] as const;
export const OPTIONAL_KEYS = ["pickHint", "tradeHint"] as const;
/** Page templates and the tokens each may use. */
export const TEMPLATE_TOKENS = {
  moreTitle: ["county"],
  methodNote: ["minHomes", "minGap"],
  resultsLine: ["count", "county"],
  resultsTrade: ["count", "county", "trade"],
  loading: ["county"],
  error: ["county"],
  empty: ["county"],
  missing: ["county"],
  fetched: ["date"],
} as const;
type TemplateKey = keyof typeof TEMPLATE_TOKENS;
const TEMPLATE_KEYS = Object.keys(TEMPLATE_TOKENS) as TemplateKey[];

const none = (keys: readonly string[]) => Object.fromEntries(keys.map((k) => [k, [] as const]));

/** The page's copy, validated, plus the setup its angles are built from. Throws (failing the build) on any problem. */
export function buildSetup(doc: ToolPage) {
  const t = copy(doc, [...PLAIN_KEYS, ...TEMPLATE_KEYS, ...ANGLE_KEYS, ...CONFIG_KEYS], {
    optional: OPTIONAL_KEYS,
    tokens: { ...none([...PLAIN_KEYS, ...OPTIONAL_KEYS, ...CONFIG_KEYS]), ...TEMPLATE_TOKENS, ...ANGLE_TOKENS },
  });

  const keys = tradeKeys(doc.copy.map((c) => c.key));
  if (keys.length === 0) throw new Error(`toolPage "${doc.slug.current}": copy needs at least one trade1Label with trade1Angles.`);
  const tradeCopy: Record<string, string> = copy(doc, keys.flatMap((k) => [k.label, k.angles]), { tokens: none(keys.flatMap((k) => [k.label, k.angles])) });
  const trades: Trade[] = keys.map((k) => ({ id: k.n, label: tradeCopy[k.label], angles: parseTradeAngles(k.angles, tradeCopy[k.angles]) }));

  const ctaHref = t.ctaHref.trim();
  if (!/^(\/(?!\/)|https:\/\/)/.test(ctaHref)) throw new Error(`toolPage "${doc.slug.current}": copy "ctaHref" must be a site path (/...) or an https URL, not "${ctaHref}".`);

  const bepsRetrieved = formatDate(sources.beps.fetched);
  if (!bepsRetrieved) throw new Error("local-pr-angles: the BEPS data has no retrieval date.");

  const setup: AnglesSetup = {
    copy: Object.fromEntries(ANGLE_KEYS.map((k) => [k, t[k]])) as AnglesSetup["copy"],
    config: parseConfig(Object.fromEntries(CONFIG_KEYS.map((k) => [k, t[k]])) as Record<ConfigKey, string>),
    trades,
    names: Object.fromEntries(counties.map((c) => [c.fips, c.name])),
    datasets: { homes: sources.homes.name, beps: sources.beps.name },
    bepsRetrieved,
    bepsTotal: bepsTotals.total,
  };
  return { t, ctaHref, setup };
}
