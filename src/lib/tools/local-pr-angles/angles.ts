/**
 * Local PR angle finder (tool: local-pr-angles). Finds where a ZIP area stands out from its county
 * and turns each gap into a pitch a reporter can check. Pure functions shared by the tool's server
 * render and its browser script: figures come in as a county payload (src/lib/tools/county.ts, the
 * same shape /tools/data/<fips>.json serves), words come in as copy templates from the toolPage.
 *
 * Ranking. For each ZIP with land in the county, each measure is compared with the county's:
 *  - shares (built before 1980, owner-occupied, cellular-data-only households) by the absolute
 *    difference in log-odds, so a gap counts the same whichever way the share is phrased (owners or
 *    renters) and a jump from 8% to 26% counts as much as one from 35% to 70%;
 *  - median household income by the absolute log of the ZIP-to-county ratio.
 * Counts get a half-unit continuity correction so a share of 0 or 100% stays finite.
 * Guards: a measure is skipped when its own base (homes, occupied homes or households) is below the
 * CMS minimum, when any estimate is null, or when the shown gap is below the CMS minimum gap
 * (percentage points for shares, percent for income). Each measure keeps its `perMetric` largest
 * gaps (ZIPs mostly in the county first), the list runs in rounds so each measure's best comes before
 * any second, the visitor's trade moves its measures to the front, and the list is capped at `maxAngles`.
 * The county's BEPS covered-building count is always added as a county angle.
 */
import type { CountyPayload } from "../county";
import type { Homes } from "../data";
import { formatMoney, formatNumber, formatPercent, shareOf } from "../format";
import { fill, tokensOf } from "../text";

export const METRICS = ["pre1980", "owner", "cellOnly", "income"] as const;
export type Metric = (typeof METRICS)[number];
export const ANGLE_IDS = [...METRICS, "beps"] as const;
export type AngleId = (typeof ANGLE_IDS)[number];
export type Direction = "high" | "low";
const DIRECTIONS: readonly Direction[] = ["high", "low"];

type ShareDef = { kind: "share"; part: keyof Homes; whole: keyof Homes };
type IncomeDef = { kind: "income"; base: keyof Homes };
/** Which ACS fields each measure reads (src/lib/tools/data.ts `Homes`). */
export const METRIC_FIELDS: Record<Metric, ShareDef | IncomeDef> = {
  pre1980: { kind: "share", part: "pre1980", whole: "builtTotal" },
  owner: { kind: "share", part: "owner", whole: "occupied" },
  cellOnly: { kind: "share", part: "cellOnly", whole: "households" },
  income: { kind: "income", base: "households" },
};

// ---- copy keys -------------------------------------------------------------------------------

/** Tokens every ZIP angle's label, headline, story and pitch may use. */
export const ZIP_TOKENS = ["zip", "county", "zipValue", "countyValue", "gap", "times", "base"] as const;
export const SHARE_SOURCE_TOKENS = ["dataset", "zip", "county", "part", "whole", "countyPart", "countyWhole"] as const;
export const INCOME_SOURCE_TOKENS = ["dataset", "zip", "county", "zipValue", "countyValue"] as const;
export const BEPS_TOKENS = ["county", "count", "total", "share", "topType", "topCount"] as const;
export const BEPS_SOURCE_TOKENS = ["dataset", "county", "count", "total", "updated"] as const;
const PARTS = ["label", "headline", "story", "pitch"] as const;
type Part = (typeof PARTS)[number];

const zipKey = (m: Metric, d: Direction, p: Part) => `angle.${m}.${d}.${p}`;
export const ANGLE_TOKENS: Record<string, readonly string[]> = {
  ...Object.fromEntries(METRICS.flatMap((m) => DIRECTIONS.flatMap((d) => PARTS.map((p) => [zipKey(m, d, p), ZIP_TOKENS])))),
  ...Object.fromEntries(METRICS.map((m) => [`source.${m}`, METRIC_FIELDS[m].kind === "share" ? SHARE_SOURCE_TOKENS : INCOME_SOURCE_TOKENS])),
  ...Object.fromEntries(PARTS.map((p) => [`angle.beps.${p}`, BEPS_TOKENS])),
  "source.beps": BEPS_SOURCE_TOKENS,
  partialNote: ["zip", "county", "mainCounty"],
  copyText: ["headline", "pitch", "source"],
};
/** Every template the angle cards fill, with the tokens each may use. */
export const ANGLE_KEYS = Object.keys(ANGLE_TOKENS);
export type AngleCopy = Record<string, string>;

/** Settings an editor tunes in the toolPage copy, as whole numbers. */
export const CONFIG_KEYS = ["config.minHomes", "config.minGap", "config.perMetric", "config.maxAngles"] as const;
export type AnglesConfig = { minHomes: number; minGap: number; perMetric: number; maxAngles: number };

/** The settings from their copy values; throws (failing the build) on anything but a whole number. */
export function parseConfig(values: Record<(typeof CONFIG_KEYS)[number], string>): AnglesConfig {
  const n = (key: (typeof CONFIG_KEYS)[number], min: number) => {
    const raw = values[key]?.trim() ?? "";
    if (!/^\d+$/.test(raw) || Number(raw) < min) throw new Error(`local-pr-angles: copy "${key}" must be a whole number of at least ${min}, not "${raw}".`);
    return Number(raw);
  };
  return { minHomes: n("config.minHomes", 1), minGap: n("config.minGap", 0), perMetric: n("config.perMetric", 1), maxAngles: n("config.maxAngles", 1) };
}

// ---- trades ----------------------------------------------------------------------------------

export type Trade = { id: string; label: string; angles: AngleId[] };
const TRADE_LABEL = /^trade(\d+)Label$/;

/** The trade-picker keys in a document's copy: trade<n>Label with trade<n>Angles, in numeric order. */
export function tradeKeys(copyKeys: readonly string[]): { label: string; angles: string; n: string }[] {
  return copyKeys
    .map((k) => TRADE_LABEL.exec(k)?.[1])
    .filter((n): n is string => n !== undefined)
    .sort((a, b) => Number(a) - Number(b))
    .map((n) => ({ label: `trade${n}Label`, angles: `trade${n}Angles`, n }));
}

/** A trade's angle list ("pre1980, beps") as ids; throws on an unknown or repeated id. */
export function parseTradeAngles(key: string, raw: string): AngleId[] {
  const ids = raw.split(",").map((s) => s.trim()).filter(Boolean);
  const bad = ids.filter((id) => !(ANGLE_IDS as readonly string[]).includes(id));
  if (bad.length || ids.length === 0 || new Set(ids).size !== ids.length)
    throw new Error(`local-pr-angles: copy "${key}" must list one or more of ${ANGLE_IDS.join(", ")} once each, separated by commas; got "${raw}".`);
  return ids as AngleId[];
}

// ---- finding angles --------------------------------------------------------------------------

type Num = number | null | undefined;
const ok = (n: Num): n is number => typeof n === "number" && Number.isFinite(n);
const logit = (part: number, whole: number) => {
  const p = (part + 0.5) / (whole + 1);
  return Math.log(p / (1 - p));
};

export type ZipAngle = {
  kind: "zip";
  metric: Metric;
  direction: Direction;
  zip: string;
  /** FIPS of the county holding most of the ZIP's land, when that is not this county. */
  mainCounty: string | null;
  /** Size of the gap (log-odds or log-ratio), used only for ranking. */
  score: number;
  /** Whole percents (shares) or dollars (income), exactly as shown. */
  zipValue: number;
  countyValue: number;
  /** The shown gap: percentage points between the shown shares, or percent above/below the county median. */
  gap: number;
  /** ZIP value over county value (the shown values). */
  times: number;
  /** The measure's base in the ZIP: homes, occupied homes or households. */
  base: number;
  part: number | null;
  countyPart: number | null;
  countyBase: number;
};
export type BepsAngle = { kind: "county"; metric: "beps"; count: number; total: number; share: number | null; topType: string | null; topCount: number | null };
export type Angle = ZipAngle | BepsAngle;

/** One measure for one ZIP against its county, or null when a guard skips it. */
export function compare(metric: Metric, zip: Homes | null, county: Homes | null, cfg: Pick<AnglesConfig, "minHomes" | "minGap">): Omit<ZipAngle, "kind" | "metric" | "zip" | "mainCounty"> | null {
  if (!zip || !county) return null;
  const def = METRIC_FIELDS[metric];
  if (def.kind === "share") {
    const [part, whole, cPart, cWhole] = [zip[def.part], zip[def.whole], county[def.part], county[def.whole]];
    if (!ok(part) || !ok(whole) || !ok(cPart) || !ok(cWhole) || whole < cfg.minHomes || cWhole <= 0) return null;
    const zipValue = shareOf(part, whole)!;
    const countyValue = shareOf(cPart, cWhole)!;
    const gap = Math.abs(zipValue - countyValue);
    if (gap === 0 || gap < cfg.minGap) return null;
    return {
      direction: zipValue > countyValue ? "high" : "low",
      score: Math.abs(logit(part, whole) - logit(cPart, cWhole)),
      zipValue, countyValue, gap,
      // From the shown shares, so a reporter dividing the two printed percents gets the same figure.
      times: countyValue === 0 ? Infinity : zipValue / countyValue,
      base: whole, part, countyPart: cPart, countyBase: cWhole,
    };
  }
  const [income, base, cIncome, cBase] = [zip.income, zip[def.base], county.income, county[def.base]];
  if (!ok(income) || !ok(base) || !ok(cIncome) || !ok(cBase) || base < cfg.minHomes || income <= 0 || cIncome <= 0) return null;
  const gap = Math.round(Math.abs(income / cIncome - 1) * 100);
  if (gap === 0 || gap < cfg.minGap) return null;
  return {
    direction: income > cIncome ? "high" : "low",
    score: Math.abs(Math.log(income / cIncome)),
    zipValue: income, countyValue: cIncome, gap,
    times: income / cIncome,
    base, part: null, countyPart: null, countyBase: cBase,
  };
}

/** Every ZIP angle that passes the guards, largest gap first (ties by ZIP). */
export function zipAngles(data: Pick<CountyPayload, "county" | "zips">, cfg: AnglesConfig): ZipAngle[] {
  const out: ZipAngle[] = [];
  for (const z of data.zips) {
    for (const metric of METRICS) {
      const c = compare(metric, z.homes, data.county.homes, cfg);
      if (c) out.push({ kind: "zip", metric, zip: z.zip, mainCounty: z.county !== data.county.fips ? z.county : null, ...c });
    }
  }
  return out.sort((a, b) => b.score - a.score || a.zip.localeCompare(b.zip) || METRICS.indexOf(a.metric) - METRICS.indexOf(b.metric));
}

/** The county's BEPS angle, or null when the dataset lists no covered buildings for it. "Unknown" types are not named. */
export function bepsAngle(county: CountyPayload["county"], stateTotal: number): BepsAngle | null {
  const b = county.beps;
  if (!b || !ok(b.buildings) || b.buildings <= 0) return null;
  const top = Object.entries(b.types ?? {})
    .filter(([name, n]) => ok(n) && n > 0 && !/^unknown$/i.test(name.trim()))
    .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0];
  return {
    kind: "county", metric: "beps", count: b.buildings, total: stateTotal,
    share: ok(stateTotal) && stateTotal > 0 ? shareOf(b.buildings, stateTotal) : null,
    topType: top?.[0] ?? null, topCount: top?.[1] ?? null,
  };
}

/**
 * The angles to show, best first. Within each measure, ZIPs mostly in this county come before ZIPs
 * that only touch it, then the largest gap first; each measure keeps its first `perMetric`. The list
 * then runs in rounds, so every measure's best angle comes before any measure's second: the trade's
 * measures first (in the trade's order), then the rest by gap, capped at `maxAngles` ZIP angles.
 * The BEPS county angle is always included: in the trade's order when the trade lists it, otherwise last.
 */
export function findAngles(data: Pick<CountyPayload, "county" | "zips">, cfg: AnglesConfig, { bepsTotal, trade = [] }: { bepsTotal: number; trade?: readonly AngleId[] }): Angle[] {
  const byMetric = new Map<Metric, ZipAngle[]>();
  for (const a of zipAngles(data, cfg)) byMetric.set(a.metric, [...(byMetric.get(a.metric) ?? []), a]);
  const round = new Map<ZipAngle, number>();
  for (const list of byMetric.values()) {
    list
      .sort((a, b) => Number(a.mainCounty !== null) - Number(b.mainCounty !== null) || b.score - a.score || a.zip.localeCompare(b.zip))
      .slice(0, cfg.perMetric)
      .forEach((a, i) => round.set(a, i));
  }
  const rank = (id: AngleId) => (trade.includes(id) ? trade.indexOf(id) : trade.length);
  const tier = (id: AngleId) => (trade.includes(id) ? 0 : 1);
  const ordered = [...round.keys()].sort(
    (a, b) => tier(a.metric) - tier(b.metric) || round.get(a)! - round.get(b)! || rank(a.metric) - rank(b.metric) || b.score - a.score || a.zip.localeCompare(b.zip),
  );
  const shown: Angle[] = ordered.slice(0, cfg.maxAngles);
  const beps = bepsAngle(data.county, bepsTotal);
  if (beps) {
    const at = trade.includes("beps") ? shown.findIndex((a) => tier(a.metric) > 0 || rank(a.metric) > rank("beps")) : -1;
    if (at < 0) shown.push(beps);
    else shown.splice(at, 0, beps);
  }
  return shown;
}

// ---- cards -----------------------------------------------------------------------------------

export type Card = {
  id: string;
  metric: AngleId;
  big: string;
  label: string;
  headline: string;
  story: string;
  pitch: string;
  source: string;
  /** What the copy button puts on the clipboard. */
  copyText: string;
};

export type CardContext = {
  /** The county's full name. */
  county: string;
  /** County names by FIPS, for a ZIP mostly in another county. */
  names: Record<string, string>;
  /** Data-set names: ACS and BEPS (from data.ts `sources`). */
  datasets: { homes: string; beps: string };
  /** The BEPS data's date, already formatted. */
  bepsUpdated: string;
};

const num = (n: number | null) => formatNumber(n) ?? "";

/** An angle's words, filled from its templates with the figures it used. */
export function card(angle: Angle, t: AngleCopy, ctx: CardContext): Card {
  if (angle.kind === "county") {
    const v = {
      county: ctx.county, count: num(angle.count), total: num(angle.total),
      share: formatPercent(angle.share) ?? "", topType: angle.topType ?? "", topCount: num(angle.topCount),
    };
    const source = fill(t["source.beps"], { dataset: ctx.datasets.beps, county: ctx.county, count: v.count, total: v.total, updated: ctx.bepsUpdated });
    const words = Object.fromEntries(PARTS.map((p) => [p, fill(t[`angle.beps.${p}`], v)])) as Record<Part, string>;
    return { id: "beps", metric: "beps", big: v.count, ...words, source, copyText: fill(t.copyText, { headline: words.headline, pitch: words.pitch, source }) };
  }
  const income = METRIC_FIELDS[angle.metric].kind === "income";
  const show = (n: number) => (income ? formatMoney(n) : formatPercent(n)) ?? "";
  const v = {
    zip: angle.zip, county: ctx.county, zipValue: show(angle.zipValue), countyValue: show(angle.countyValue),
    gap: num(angle.gap), times: Number.isFinite(angle.times) ? (formatNumber(angle.times, 1) ?? "") : "", base: num(angle.base),
  };
  const words = Object.fromEntries(PARTS.map((p) => [p, fill(t[zipKey(angle.metric, angle.direction, p)], v)])) as Record<Part, string>;
  if (angle.mainCounty) {
    const note = fill(t.partialNote, { zip: angle.zip, county: ctx.county, mainCounty: ctx.names[angle.mainCounty] ?? angle.mainCounty });
    words.story = `${words.story} ${note}`;
    words.pitch = `${words.pitch} ${note}`;
  }
  const source = income
    ? fill(t[`source.${angle.metric}`], { dataset: ctx.datasets.homes, zip: angle.zip, county: ctx.county, zipValue: v.zipValue, countyValue: v.countyValue })
    : fill(t[`source.${angle.metric}`], { dataset: ctx.datasets.homes, zip: angle.zip, county: ctx.county, part: num(angle.part), whole: num(angle.base), countyPart: num(angle.countyPart), countyWhole: num(angle.countyBase) });
  return {
    id: `${angle.metric}-${angle.zip}`, metric: angle.metric, big: v.zipValue, ...words, source,
    copyText: fill(t.copyText, { headline: words.headline, pitch: words.pitch, source }),
  };
}

/** True when a filled string still holds a {token}: a template used a token the code did not fill. */
export const hasLeftoverTokens = (s: string) => tokensOf(s).length > 0;

// ---- the page --------------------------------------------------------------------------------

/** What the tool shows for one county and trade: lead card, the rest, and which state message (if any). */
export type AnglesView = { lead: Card | null; rest: Card[]; state: "idle" | "empty" | "missing" };

/** Everything the server render and the browser script need besides the county data. */
export type AnglesSetup = {
  copy: AngleCopy;
  config: AnglesConfig;
  trades: Trade[];
  names: Record<string, string>;
  datasets: CardContext["datasets"];
  bepsUpdated: string;
  bepsTotal: number;
};

/** The cards for a county and a trade id ("" or unknown means no trade). */
export function anglesView(data: Pick<CountyPayload, "county" | "zips">, setup: AnglesSetup, tradeId: string): AnglesView {
  const trade = setup.trades.find((t) => t.id === tradeId)?.angles ?? [];
  const angles = findAngles(data, setup.config, { bepsTotal: setup.bepsTotal, trade });
  const ctx: CardContext = { county: data.county.name, names: setup.names, datasets: setup.datasets, bepsUpdated: setup.bepsUpdated };
  const cards = angles.map((a) => card(a, setup.copy, ctx));
  const state = cards.length > 0 ? "idle" : data.county.homes ? "empty" : "missing";
  return { lead: cards[0] ?? null, rest: cards.slice(1), state };
}
