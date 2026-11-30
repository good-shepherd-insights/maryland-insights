/**
 * Server-only assembly for the local PR tool: reads and validates the toolPage copy (every key, with
 * the tokens each may use), checks the outlet directory, and joins them with data.ts into what the
 * component renders and hands to its browser script. The page and the tests both build it here.
 */
import { copy, copyLink, docName, pick, type ToolPage } from "../content";
import { bepsTotals, counties, sources } from "../data";
import { formatDate } from "../format";
import { ANGLE_KEYS, ANGLE_TOKENS, CONFIG_KEYS, parseConfig, parseTradeAngles, tradeKeys, type AnglesSetup, type ConfigKey, type Trade } from "./angles";
import { CHANNEL_TYPES, ROUTES, STATUSES, directoryProblems, outletDirectory, type Route } from "./outlets";
import { FIELDS, PEG_DEFS, PEG_IDS, PEG_LINE_TOKENS, PITCH_KEYS, PITCH_TOKENS, type PegId, type PegKind, type PitchCopy } from "./pitch";

/** Labels, hints and errors for the form fields that have them. */
const FIELD_KEYS = [
  "f.reporter.label", "f.reporter.hint", "f.yourName.label", "f.business.label",
  "f.headline.label", "f.headline.hint", "f.newsLine.label", "f.newsLine.hint",
  "f.town.label", "f.town.hint", "f.impact.label", "f.impact.hint",
  "f.person.label", "f.person.hint", "f.role.label", "f.when.label", "f.when.hint",
  "f.photos.label", "f.photos.hint", "f.photos.photos", "f.photos.video", "f.photos.none",
  "f.jobs.label", "f.jobs.hint", "f.story.label", "f.story.hint",
  "f.exclusive.label", "f.exclusive.hint", "f.context.label", "f.context.hint", "f.context.none",
  "f.contact.label", "f.contact.hint",
] as const;

/** Page words shown as written. */
export const PLAIN_KEYS = [
  "pickEyebrow", "pickTitle", "pickLabel", "tradeLabel", "tradeAny",
  "pegEyebrow", "pegTitle", "pegIntro", "pegDatedTitle", "pegOwnerTitle", "pegFitsLabel", "pegFitsYours", "pegWhenItHappens", "pegSourceLink",
  ...ROUTES.map((r) => `route.${r}` as const),
  "outletEyebrow", "outletTitle", "outletIntro",
  ...ROUTES.map((r) => `outletRoute.${r}` as const),
  "outletColName", "outletColCovers", "outletColSend", "outletColRules", "outletColChecked",
  ...STATUSES.map((s) => `status.${s}` as const),
  "unverifiedWarn", "outletSourceLink", "outletOther", "outletNoRules",
  ...CHANNEL_TYPES.map((c) => `channel.${c}` as const),
  "formEyebrow", "formTitle", "formIntro",
  ...FIELD_KEYS,
  "err.required", "err.jobs", "err.outlet", "err.peg", "buildButton",
  "outTitle", "outSubjectLabel", "outBodyLabel", "outBodyHint", "outSendToLabel", "outAi", "outSendTips",
  "copyButton", "copied", "copiedShort", "copyFailed", "outFollowTitle", "outStop",
  "rulesTitle", "rulesNote", "noScript", "ctaText", "ctaButton", "ctaHref", "sourcesLabel",
] as const;
export const OPTIONAL_KEYS = ["pickHint", "tradeHint"] as const;

/** Page templates and the tokens each may use. */
export const TEMPLATE_TOKENS = {
  pegNext: ["date"],
  thinNote: ["county"],
  outletNone: ["county"],
  outletPickLabel: ["outlet"],
  checkedOn: ["status", "date"],
  "err.place": ["town", "county"],
  errSummary: ["count"],
  outWords: ["count", "limit"],
  outWordsOver: ["count", "limit"],
  outPromo: ["words"],
  outFollow: ["from", "to"],
  outBuilt: ["count"],
  loading: ["county"],
  error: ["county"],
  empty: ["county"],
  missing: ["county"],
  fetched: ["date"],
} as const;
type TemplateKey = keyof typeof TEMPLATE_TOKENS;
const TEMPLATE_KEYS = Object.keys(TEMPLATE_TOKENS) as TemplateKey[];

const none = (keys: readonly string[]) => Object.fromEntries(keys.map((k) => [k, [] as const]));

/** A peg as the page shows it and the script uses it. */
export type PegView = {
  id: PegId;
  kind: PegKind;
  route: Route;
  label: string;
  detail: string;
  /** Trade ids (from the trade picker) the peg fits; empty for the owner's own news, which fits any. */
  trades: string[];
  /** The official page behind a dated peg's date, or the coverage behind a seasonal one. */
  source?: string;
  /** Unfilled template for the pitch's peg sentence. */
  line?: string;
  date?: { month: number; day: number };
};

/** A peg's trade list ("1, 6") as trade ids; throws on an unknown or repeated id. */
export function parsePegTrades(key: string, raw: string, trades: readonly Trade[]): string[] {
  const ids = raw.split(",").map((s) => s.trim()).filter(Boolean);
  const known = new Set(trades.map((t) => t.id));
  if (ids.length === 0 || ids.some((id) => !known.has(id)) || new Set(ids).size !== ids.length)
    throw new Error(`local-pr-angles: copy "${key}" must list trade numbers from the trade picker (${[...known].join(", ")}) once each, separated by commas; got "${raw}".`);
  return ids;
}

/** The page's copy, validated, plus the setup its figures, pegs and pitch are built from. Throws (failing the build) on any problem. */
export function buildSetup(doc: ToolPage) {
  const t = copy(doc, [...PLAIN_KEYS, ...TEMPLATE_KEYS, ...ANGLE_KEYS, ...CONFIG_KEYS, ...PITCH_KEYS], {
    optional: OPTIONAL_KEYS,
    tokens: { ...none([...PLAIN_KEYS, ...OPTIONAL_KEYS, ...CONFIG_KEYS]), ...TEMPLATE_TOKENS, ...ANGLE_TOKENS, ...PITCH_TOKENS },
  });

  const keys = tradeKeys(doc.copy.map((c) => c.key));
  if (keys.length === 0) throw new Error(`${docName(doc)}: copy needs at least one trade1Label with trade1Angles.`);
  const tradeCopy: Record<string, string> = copy(doc, keys.flatMap((k) => [k.label, k.angles]), { tokens: none(keys.flatMap((k) => [k.label, k.angles])) });
  const trades: Trade[] = keys.map((k) => ({ id: k.n, label: tradeCopy[k.label], angles: parseTradeAngles(k.angles, tradeCopy[k.angles]) }));

  const sourceUrls = new Set((doc.sources ?? []).map((s) => s.url));
  const pegs: PegView[] = PEG_IDS.map((id) => {
    const def = PEG_DEFS[id];
    const p = `peg.${id}`;
    const timed = def.kind !== "owner";
    const w = copy(doc, [`${p}.label`, `${p}.detail`, ...(timed ? [`${p}.trades`] : [])], {
      optional: [`${p}.line`],
      tokens: { [`${p}.label`]: [], [`${p}.detail`]: [], ...(timed ? { [`${p}.trades`]: [] } : {}), [`${p}.line`]: PEG_LINE_TOKENS[id] },
    }) as Record<string, string | undefined>;
    if (!timed && doc.copy.some((c) => c.key === `${p}.trades`)) throw new Error(`${docName(doc)}: copy "${p}.trades" is not used: the owner's own news fits every trade.`);
    const source = def.kind === "dated" ? copyLink(doc, `${p}.source`) : copyLink(doc, `${p}.source`, { optional: true });
    if (source && !sourceUrls.has(source)) throw new Error(`${docName(doc)}: copy "${p}.source" (${source}) must also be listed in the page's sources.`);
    return {
      id, kind: def.kind, route: def.route,
      label: w[`${p}.label`]!, detail: w[`${p}.detail`]!,
      trades: timed ? parsePegTrades(`${p}.trades`, w[`${p}.trades`]!, trades) : [],
      ...(source ? { source } : {}),
      ...(w[`${p}.line`] ? { line: w[`${p}.line`] } : {}),
      ...(def.date ? { date: def.date } : {}),
    };
  });

  const problems = directoryProblems(outletDirectory, counties.map((c) => c.fips));
  if (problems.length) throw new Error(`local-pr-angles: the outlet directory (src/lib/tools/local-pr-angles/outlets.json) has problems:\n- ${problems.join("\n- ")}`);

  const ctaHref = copyLink(doc, "ctaHref", { allowPath: true });

  const bepsRetrieved = formatDate(sources.beps.fetched);
  if (!bepsRetrieved) throw new Error("local-pr-angles: the BEPS data has no retrieval date.");

  const angles: AnglesSetup = {
    copy: pick(t, ANGLE_KEYS) as AnglesSetup["copy"],
    config: parseConfig(pick(t, CONFIG_KEYS) as Record<ConfigKey, string>),
    trades,
    names: Object.fromEntries(counties.map((c) => [c.fips, c.name])),
    datasets: { homes: sources.homes.name, beps: sources.beps.name },
    bepsRetrieved,
    bepsTotal: bepsTotals.total,
  };
  const pitchCopy = pick(t, PITCH_KEYS) as PitchCopy;
  return { t, ctaHref, setup: angles, pegs, pitchCopy, fields: FIELDS };
}
