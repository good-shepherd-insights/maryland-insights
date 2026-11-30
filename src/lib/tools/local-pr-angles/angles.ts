/**
 * Local PR angle finder (tool: local-pr-angles). Finds where a ZIP area stands out from its county
 * and turns each gap into a pitch a reporter can check. Pure functions shared by the tool's server
 * render and its browser script: figures come in as a county payload (src/lib/tools/county.ts, the
 * same shape /tools/data/<fips>.json serves), words come in as copy templates from the toolPage.
 * Server-only assembly from the page document and data.ts is in ./setup.
 *
 * How unusual a gap is (used only to order angles):
 *  - shares (built before 1980, owner-occupied, cellular-data-only households): the absolute
 *    difference in log-odds, so a gap counts the same whichever way the share is phrased (owners or
 *    renters) and a jump from 8% to 26% counts about as much as one from 35% to 70%;
 *  - median household income: the absolute log of the ZIP-to-county ratio.
 * Counts get a half-unit continuity correction so the log-odds stay finite.
 *
 * Guards (an angle is skipped when any applies):
 *  - the measure's own base (homes, occupied homes or households) is below the CMS minimum;
 *  - any estimate is null, or an income is the Census top code (an open-ended "or more" median);
 *  - the ZIP's share shows as 0% or 100% (an absolute that usually means an institutional or base
 *    population, not a story);
 *  - the gap, both exact and as shown, is below the CMS minimum (percentage points for shares,
 *    percent for income).
 *
 * Order: within each measure, ZIPs mostly in this county come first, then the most unusual gap; each
 * measure keeps `perMetric`. The list runs in rounds (every measure's best before any second), with
 * the visitor's trade's measures first in the trade's order, capped at `maxZipAngles`. The county's
 * BEPS angle is always added: in the trade's order when the trade lists it, otherwise last.
 */
import type { CountyPayload, CountyZip } from "../county";
import type { Homes } from "../data";
import { formatMoney, formatNumber, formatPercent, percentOf, shareOf } from "../format";
import { fill } from "../text";

export const METRICS = ["pre1980", "owner", "cellOnly", "income"] as const;
export type Metric = (typeof METRICS)[number];
export const ANGLE_IDS = [...METRICS, "beps"] as const;
export type AngleId = (typeof ANGLE_IDS)[number];
type Direction = "high" | "low";
const DIRECTIONS = ["high", "low"] as const;

/** The `Homes` fields that hold counts or amounts (not the income top/bottom-code flags). */
type NumKey = { [K in keyof Homes]-?: Homes[K] extends number | null | undefined ? K : never }[keyof Homes];
type ShareDef = { kind: "share"; part: NumKey; whole: NumKey };
type IncomeDef = { kind: "income"; base: NumKey };
/** Which ACS fields each measure reads (src/lib/tools/data.ts `Homes`). */
const METRIC_FIELDS: Record<Metric, ShareDef | IncomeDef> = {
  pre1980: { kind: "share", part: "pre1980", whole: "builtTotal" },
  owner: { kind: "share", part: "owner", whole: "occupied" },
  cellOnly: { kind: "share", part: "cellOnly", whole: "households" },
  income: { kind: "income", base: "households" },
};

// ---- copy keys -------------------------------------------------------------------------------

const PARTS = ["label", "headline", "story", "pitch"] as const;
type Part = (typeof PARTS)[number];
const ZIP_TOKENS = ["zip", "county", "zipValue", "countyValue", "gap", "base"] as const;
const SHARE_SOURCE_TOKENS = ["dataset", "zip", "county", "part", "whole", "countyPart", "countyWhole"] as const;
const INCOME_SOURCE_TOKENS = ["dataset", "zip", "county", "zipValue", "countyValue"] as const;
const BEPS_TOKENS = ["county", "count", "total", "topType", "topCount"] as const;
const BEPS_SOURCE_TOKENS = ["dataset", "county", "count", "total", "retrieved"] as const;

export type AngleKey =
  | `angle.${Metric}.${Direction}.${Part}`
  | `angle.beps.${Part}`
  | `source.${AngleId}`
  | "partialNote"
  | "copyText";

const zipKey = (m: Metric, d: Direction, p: Part): AngleKey => `angle.${m}.${d}.${p}`;
/** Every template the angle cards fill, with the only tokens each may use. */
export const ANGLE_TOKENS: Record<AngleKey, readonly string[]> = Object.assign(
  {},
  Object.fromEntries(METRICS.flatMap((m) => DIRECTIONS.flatMap((d) => PARTS.map((p) => [zipKey(m, d, p), ZIP_TOKENS])))),
  Object.fromEntries(METRICS.map((m) => [`source.${m}`, METRIC_FIELDS[m].kind === "share" ? SHARE_SOURCE_TOKENS : INCOME_SOURCE_TOKENS])),
  Object.fromEntries(PARTS.map((p) => [`angle.beps.${p}`, BEPS_TOKENS])),
  { "source.beps": BEPS_SOURCE_TOKENS, partialNote: ["zip", "county", "mainCounty"], copyText: ["headline", "pitch", "source"] },
);
export const ANGLE_KEYS = Object.keys(ANGLE_TOKENS) as AngleKey[];
export type AngleCopy = Record<AngleKey, string>;

/** Settings an editor tunes in the toolPage copy, as whole numbers. */
export const CONFIG_KEYS = ["config.minHomes", "config.minGap", "config.perMetric", "config.maxZipAngles"] as const;
export type ConfigKey = (typeof CONFIG_KEYS)[number];
export type AnglesConfig = { minHomes: number; minGap: number; perMetric: number; maxZipAngles: number };

/** The settings from their copy values; throws (failing the build) on anything but a whole number. */
export function parseConfig(values: Record<ConfigKey, string>): AnglesConfig {
  const n = (key: ConfigKey, min: number) => {
    const raw = values[key]?.trim() ?? "";
    if (!/^\d+$/.test(raw) || Number(raw) < min) throw new Error(`local-pr-angles: copy "${key}" must be a whole number of at least ${min}, not "${raw}".`);
    return Number(raw);
  };
  return {
    minHomes: n("config.minHomes", 1),
    minGap: n("config.minGap", 1),
    perMetric: n("config.perMetric", 1),
    maxZipAngles: n("config.maxZipAngles", 1),
  };
}

// ---- trades ----------------------------------------------------------------------------------

export type Trade = { id: string; label: string; angles: AngleId[] };
const TRADE_KEY = /^trade(\d+)(Label|Angles)$/;

/**
 * The trade-picker keys in a document's copy: trade<n>Label with trade<n>Angles, in numeric order.
 * A trade<n>Angles with no label throws, so a half-deleted trade fails the build instead of vanishing.
 */
export function tradeKeys(copyKeys: readonly string[]): { label: string; angles: string; n: string }[] {
  const found = copyKeys.map((k) => TRADE_KEY.exec(k)).filter((m): m is RegExpExecArray => m !== null);
  const labels = new Set(found.filter((m) => m[2] === "Label").map((m) => m[1]));
  const orphan = found.find((m) => m[2] === "Angles" && !labels.has(m[1]));
  if (orphan) throw new Error(`local-pr-angles: copy "${orphan[0]}" has no "trade${orphan[1]}Label".`);
  return [...labels].sort((a, b) => Number(a) - Number(b)).map((n) => ({ label: `trade${n}Label`, angles: `trade${n}Angles`, n }));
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

export type Comparison = {
  direction: Direction;
  /** How unusual the gap is (log-odds or log-ratio), used only for ordering. */
  score: number;
  /** Whole percents (shares) or dollars (income), exactly as shown. */
  zipValue: number;
  countyValue: number;
  /** The shown gap: percentage points between the shown shares, or percent above/below the county median. */
  gap: number;
  /** The measure's base in the ZIP: homes, occupied homes or households. */
  base: number;
  part: number | null;
  countyPart: number | null;
  countyBase: number;
};
export type ZipAngle = Comparison & {
  kind: "zip";
  metric: Metric;
  zip: string;
  /** FIPS of the county holding most of the ZIP's land, when that is not this county. */
  mainCounty: string | null;
};
export type BepsAngle = { kind: "county"; metric: "beps"; count: number; total: number; topType: string | null; topCount: number | null };
export type Angle = ZipAngle | BepsAngle;
type Guards = Pick<AnglesConfig, "minHomes" | "minGap">;

/** One measure for one ZIP against its county, or null when a guard skips it. */
export function compare(metric: Metric, zip: Homes | null, county: Homes | null, cfg: Guards): Comparison | null {
  if (!zip || !county) return null;
  const def = METRIC_FIELDS[metric];
  if (def.kind === "share") {
    const [part, whole, cPart, cWhole] = [zip[def.part], zip[def.whole], county[def.part], county[def.whole]];
    if (!ok(part) || !ok(whole) || !ok(cPart) || !ok(cWhole) || whole < cfg.minHomes || cWhole <= 0) return null;
    const zipValue = shareOf(part, whole)!;
    const countyValue = shareOf(cPart, cWhole)!;
    if (zipValue <= 0 || zipValue >= 100) return null;
    const gap = Math.abs(zipValue - countyValue);
    const exact = Math.abs(percentOf(part, whole)! - percentOf(cPart, cWhole)!);
    if (gap < cfg.minGap || exact < cfg.minGap) return null;
    return {
      direction: zipValue > countyValue ? "high" : "low",
      score: Math.abs(logit(part, whole) - logit(cPart, cWhole)),
      zipValue, countyValue, gap, base: whole, part, countyPart: cPart, countyBase: cWhole,
    };
  }
  const [income, base, cIncome, cBase] = [zip.income, zip[def.base], county.income, county[def.base]];
  if (!ok(income) || !ok(base) || !ok(cIncome) || !ok(cBase) || base < cfg.minHomes || income <= 0 || cIncome <= 0) return null;
  // An open-ended Census median ("$250,000 or more", "$2,500 or less") is not an exact figure to compare.
  if (zip.incomeCapped || zip.incomeFloored || county.incomeCapped || county.incomeFloored) return null;
  const exact = Math.abs(income / cIncome - 1) * 100;
  const gap = Math.round(exact);
  if (gap < cfg.minGap || exact < cfg.minGap) return null;
  return {
    direction: income > cIncome ? "high" : "low",
    score: Math.abs(Math.log(income / cIncome)),
    zipValue: income, countyValue: cIncome, gap, base, part: null, countyPart: null, countyBase: cBase,
  };
}

type Payload = { county: CountyPayload["county"]; zips: CountyZip[] };

/** Every ZIP angle that passes the guards, most unusual first (ties by ZIP, then measure). */
export function zipAngles(data: Payload, cfg: Guards): ZipAngle[] {
  const out: ZipAngle[] = [];
  for (const z of data.zips) {
    for (const metric of METRICS) {
      const c = compare(metric, z.homes, data.county.homes, cfg);
      if (c) out.push({ kind: "zip", metric, zip: z.zip, mainCounty: z.partial ? z.county : null, ...c });
    }
  }
  return out.sort((a, b) => b.score - a.score || a.zip.localeCompare(b.zip) || METRICS.indexOf(a.metric) - METRICS.indexOf(b.metric));
}

/** The county's BEPS angle, or null when the dataset lists no buildings for it. "Unknown" types are not named. */
export function bepsAngle(county: CountyPayload["county"], stateTotal: number): BepsAngle | null {
  const b = county.beps;
  if (!b || !ok(b.buildings) || b.buildings <= 0) return null;
  const top = Object.entries(b.types ?? {})
    .filter(([name, n]) => ok(n) && n > 0 && !/^unknown$/i.test(name.trim()))
    .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0];
  return { kind: "county", metric: "beps", count: b.buildings, total: stateTotal, topType: top?.[0] ?? null, topCount: top?.[1] ?? null };
}

/** The angles to show, best first (see the ordering rules at the top of this file). */
export function findAngles(data: Payload, cfg: AnglesConfig, { bepsTotal, trade = [] }: { bepsTotal: number; trade?: readonly AngleId[] }): Angle[] {
  const byMetric = new Map<Metric, ZipAngle[]>();
  for (const a of zipAngles(data, cfg)) {
    const list = byMetric.get(a.metric);
    if (list) list.push(a);
    else byMetric.set(a.metric, [a]);
  }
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
  const shown: Angle[] = ordered.slice(0, cfg.maxZipAngles);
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
  /** When the BEPS data was retrieved, already formatted. */
  bepsRetrieved: string;
};

const num = (n: number | null) => formatNumber(n) ?? "";

/** An angle's words, filled from its templates with the figures it used. */
export function card(angle: Angle, t: AngleCopy, ctx: CardContext): Card {
  if (angle.kind === "county") {
    const v = { county: ctx.county, count: num(angle.count), total: num(angle.total), topType: angle.topType ?? "", topCount: num(angle.topCount) };
    const source = fill(t["source.beps"], { dataset: ctx.datasets.beps, county: ctx.county, count: v.count, total: v.total, retrieved: ctx.bepsRetrieved });
    const words = Object.fromEntries(PARTS.map((p) => [p, fill(t[`angle.beps.${p}`], v)])) as Record<Part, string>;
    return { id: "beps", metric: "beps", big: v.count, ...words, source, copyText: fill(t.copyText, { headline: words.headline, pitch: words.pitch, source }) };
  }
  const income = METRIC_FIELDS[angle.metric].kind === "income";
  const show = (n: number) => (income ? formatMoney(n) : formatPercent(n)) ?? "";
  const v = { zip: angle.zip, county: ctx.county, zipValue: show(angle.zipValue), countyValue: show(angle.countyValue), gap: num(angle.gap), base: num(angle.base) };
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

// ---- the page --------------------------------------------------------------------------------

/** What the tool shows for one county and trade: lead card, the rest, and which state message (if any). */
export type AnglesView = { lead: Card | null; rest: Card[]; state: "idle" | "empty" | "missing" };

/** Everything the server render and the browser script need besides the county data (built by ./setup). */
export type AnglesSetup = {
  copy: AngleCopy;
  config: AnglesConfig;
  trades: Trade[];
  names: Record<string, string>;
  datasets: CardContext["datasets"];
  bepsRetrieved: string;
  bepsTotal: number;
};

/** The cards for a county and a trade id ("" or unknown means no trade). */
export function anglesView(data: Payload, setup: AnglesSetup, tradeId: string): AnglesView {
  const trade = setup.trades.find((t) => t.id === tradeId)?.angles ?? [];
  const angles = findAngles(data, setup.config, { bepsTotal: setup.bepsTotal, trade });
  const ctx: CardContext = { county: data.county.name, names: setup.names, datasets: setup.datasets, bepsRetrieved: setup.bepsRetrieved };
  const cards = angles.map((a) => card(a, setup.copy, ctx));
  const state = cards.length > 0 ? "idle" : data.county.homes ? "empty" : "missing";
  return { lead: cards[0] ?? null, rest: cards.slice(1), state };
}
