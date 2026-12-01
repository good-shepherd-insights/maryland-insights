/**
 * Tool 08, town page planner: ranks ZIP areas for location pages into Build now / Next / Later,
 * picks one figure per ZIP that sets its page apart from the county, and builds the view the page
 * and its script both draw. Pure: no DOM, no network, no data files (it reads the county payload
 * served at /tools/data/<fips>.json), so the browser script and the tests share it.
 */
import type { CountyPayload, CountyZip } from "../county";
import type { County, Homes, Sales } from "../data";
import { formatMoney, formatNumber, formatPercent, shareOf } from "../format";
import { MIN_ESTIMATE_HOMES, MIN_QUOTED_SALES, ownerShare, pre1980Share } from "../measures";
import { parseZipList } from "../scan-query";
import { SITEPAGES_LIMITS, type SitePagesResult } from "../sitepages";
import { fill } from "../text";

/* ---------- measures ---------- */

/** What the visitor ranks by: homes built before 1980, all homes, or owner-occupied homes. */
export const RANK_BY = ["pre1980", "units", "owner"] as const;
export type RankBy = (typeof RANK_BY)[number];
export const isRankBy = (v: unknown): v is RankBy => typeof v === "string" && (RANK_BY as readonly string[]).includes(v);

/** The three tiers, in order. */
export const TIERS = ["now", "next", "later"] as const;
export type Tier = (typeof TIERS)[number];

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Maryland's ZIP codes all start 206 to 219. The ZIP-to-county file also assigns a few codes from
 * neighbouring states (19973, a Delaware ZIP, sits in Dorchester), so the planner drops anything
 * outside that range rather than plan, or report as "no estimate", a ZIP that is not in Maryland.
 */
export const isMarylandZip = (zip: string) => /^2(0[6-9]|1\d)\d\d$/.test(zip);

/** Fewest homes for a ZIP's shares to be quoted, and fewest sales for its median price: the shared thresholds in ../measures. */
export const MIN_HOMES = MIN_ESTIMATE_HOMES;
export const MIN_SALES = MIN_QUOTED_SALES;

/** A ZIP's figure for a measure, or null when the Census Bureau published none. */
export function measureOf(homes: Homes | null | undefined, by: RankBy): number | null {
  const v = homes?.[by];
  return num(v) ? v : null;
}

/** A ZIP as the planner needs it: one row of a county payload, plus the county it is compared with. */
export type PlanInput = Pick<CountyZip, "zip" | "homes" | "sales"> & { county: Pick<County, "fips" | "jurs" | "name" | "homes"> };

export type Ranked = PlanInput & { value: number; units: number; rank: number; tier: Tier };

/**
 * Why a ZIP is left out of a plan: no estimate for the measure, no homes on record at all, or
 * none of the homes the plan ranks by (a page for zero older homes is no page to build first).
 */
export type Excluded = { zip: string; reason: "missing" | "noHomes" | "zero" };
export const EXCLUDED_REASONS = ["missing", "noHomes", "zero"] as const;

export type Plan = { by: RankBy; ranked: Ranked[]; excluded: Excluded[] };

/**
 * How many ZIPs go in each tier: thirds, with any remainder going to the earlier tiers
 * (4 ZIPs give 2, 1, 1; 5 give 2, 2, 1).
 */
export function tierSizes(n: number): Record<Tier, number> {
  const count = Math.max(0, Math.floor(n));
  const now = Math.ceil(count / 3);
  const next = Math.ceil((count - now) / 2);
  return { now, next, later: count - now - next };
}

/**
 * Rank ZIPs by a measure, most first. Ties go to the ZIP with more homes, then the lower ZIP code,
 * so the order never depends on input order; ZIPs with the same figure share the tier of the first
 * of them, so a tie is never split across tiers. A ZIP with no estimate for the measure, with no
 * homes on record (a post-office-box or campus ZIP) or with none of the measured homes is left out
 * and listed in `excluded`; so is a ZIP outside Maryland.
 */
export function rankZips(inputs: readonly PlanInput[], by: RankBy): Plan {
  const excluded: Excluded[] = [];
  const kept: Array<PlanInput & { value: number; units: number }> = [];
  const seen = new Set<string>();
  for (const z of inputs) {
    if (seen.has(z.zip) || !isMarylandZip(z.zip)) continue;
    seen.add(z.zip);
    const value = measureOf(z.homes, by);
    const units = measureOf(z.homes, "units");
    if (value === null || units === null) excluded.push({ zip: z.zip, reason: "missing" });
    else if (units === 0) excluded.push({ zip: z.zip, reason: "noHomes" });
    else if (value === 0) excluded.push({ zip: z.zip, reason: "zero" });
    else kept.push({ ...z, value, units });
  }
  kept.sort((a, b) => b.value - a.value || b.units - a.units || a.zip.localeCompare(b.zip));
  const sizes = tierSizes(kept.length);
  const byPlace = (i: number): Tier => (i < sizes.now ? "now" : i < sizes.now + sizes.next ? "next" : "later");
  const ranked: Ranked[] = [];
  kept.forEach((z, i) => {
    const prev = ranked[i - 1];
    ranked.push({ ...z, rank: i + 1, tier: prev && prev.value === z.value ? prev.tier : byPlace(i) });
  });
  excluded.sort((a, b) => a.zip.localeCompare(b.zip));
  return { by, ranked, excluded };
}

/* ---------- the figure that sets each page apart ---------- */

export type Fact =
  | { kind: "pre1980Share" | "ownerShare"; share: number; countyShare: number; county: string }
  | { kind: "saleMedian"; median: number; sales: number }
  | { kind: "homes"; homes: number };
export type FactKind = Fact["kind"];

/** The planner compares shares unrounded (./measures with `exact`) and rounds only when it shows one. */
const EXACT = { exact: true } as const;

/** Whether a ZIP has enough homes for its shares to be quoted at all. */
export const quotable = (h: Homes | null | undefined) => (measureOf(h, "units") ?? 0) >= MIN_HOMES;

/**
 * A share in words that never overstates: the whole percent from format.ts, except a share that
 * is not exactly 0 or 100 but rounds to it, which reads "under 1%" or "over 99%" (copy templates).
 */
export function shareText(share: number | null, c: Pick<ViewCopy, "shareUnder" | "shareOver">): string | null {
  if (share === null) return null;
  const whole = shareOf(share, 100);
  if (whole === 0 && share > 0) return fill(c.shareUnder, { share: formatPercent(1) ?? "" });
  if (whole === 100 && share < 100) return fill(c.shareOver, { share: formatPercent(99) ?? "" });
  return formatPercent(whole);
}

/**
 * Whether a ZIP's recorded sales can be quoted as its own: enough of them, and most recorded in its own
 * county (the median covers the whole ZIP Code; `jurs` names the county with most of its sales).
 */
export const quotableSales = (s: Sales | null | undefined, county: Pick<County, "jurs">): s is Sales =>
  !!s && num(s.median) && num(s.sales) && s.sales >= MIN_SALES && s.jurs === county.jurs;

/** Smallest gap, in percentage points, for a share to count as setting a ZIP apart from its county. */
export const MIN_GAP = 5;

/**
 * One verified figure for a ZIP's page: of the shares at least MIN_GAP points from the county's,
 * the one that differs most (homes built before 1980, owner-occupied homes); else the ZIP's median
 * home sale; else its count of homes when the card does not show it already. The share the plan is ranked by is skipped, since the card
 * already shows it. Shares are compared unrounded, and only for a ZIP with at least MIN_HOMES homes;
 * a median sale needs at least MIN_SALES sales, most of them recorded in the ZIP's own county.
 */
export function distinctFact(z: PlanInput, by: RankBy): Fact | null {
  const shares: Array<Extract<Fact, { share: number }> & { gap: number }> = [];
  const add = (kind: "pre1980Share" | "ownerShare", share: number | null, countyShare: number | null) => {
    if (share === null || countyShare === null || Math.abs(share - countyShare) < MIN_GAP) return;
    shares.push({ kind, share, countyShare, county: z.county.name, gap: Math.abs(share - countyShare) });
  };
  if (quotable(z.homes)) {
    if (by !== "pre1980") add("pre1980Share", pre1980Share(z.homes, EXACT), pre1980Share(z.county.homes, EXACT));
    if (by !== "owner") add("ownerShare", ownerShare(z.homes, EXACT), ownerShare(z.county.homes, EXACT));
  }
  shares.sort((a, b) => b.gap - a.gap || a.kind.localeCompare(b.kind));
  if (shares.length) {
    const { gap: _gap, ...fact } = shares[0];
    return fact;
  }
  if (quotableSales(z.sales, z.county)) return { kind: "saleMedian", median: z.sales.median, sales: z.sales.sales };
  // The count of homes, only where the card does not already show it (ranked by all homes, or the
  // older-homes note and the small-ZIP note both name it).
  const homes = measureOf(z.homes, "units");
  return homes !== null && homes > 0 && by === "owner" && quotable(z.homes) ? { kind: "homes", homes } : null;
}

/* ---------- inputs from the county payloads ---------- */

/** A county's own ZIP areas (those mostly in it), ready to rank. */
export function countyInputs(payload: CountyPayload): PlanInput[] {
  return payload.zips.filter((z) => !z.partial && isMarylandZip(z.zip)).map((z) => ({ zip: z.zip, homes: z.homes, sales: z.sales, county: payload.county }));
}

/** ZIP code to the FIPS of the county holding most of its land: the page embeds this, not the data. */
export type ZipCounties = Record<string, string>;

export function zipCounties(zips: ReadonlyArray<{ zip: string; county: string }>): ZipCounties {
  const out: ZipCounties = {};
  for (const z of [...zips].sort((a, b) => a.zip.localeCompare(b.zip))) if (isMarylandZip(z.zip)) out[z.zip] = z.county;
  return out;
}

/** Most ZIPs a visitor may list: the shared cap, so the site check can take the same list. */
export const MAX_ZIPS = SITEPAGES_LIMITS.maxZips;

export type ZipCheck = { ok: true; zips: string[]; counties: string[] } | { ok: false; error: "empty" | "invalid" | "too-many" | "unknown"; unknown: string[] };

/** The ZIPs a visitor typed: 1 to MAX_ZIPS Maryland codes the data knows, with the counties to load. */
export function checkZipList(value: string, index: ZipCounties): ZipCheck {
  const list = parseZipList(value);
  if (!list.ok) return { ok: false, error: list.error, unknown: [] };
  if (list.zips.length === 0) return { ok: false, error: "empty", unknown: [] };
  const unknown = list.zips.filter((z) => !Object.hasOwn(index, z));
  if (unknown.length) return { ok: false, error: "unknown", unknown };
  return { ok: true, zips: list.zips, counties: [...new Set(list.zips.map((z) => index[z]))].sort() };
}

/** Listed ZIPs, each from the payload of the county holding most of its land. */
export function listInputs(zips: readonly string[], payloads: readonly CountyPayload[]): PlanInput[] {
  const out: PlanInput[] = [];
  for (const zip of zips) {
    for (const p of payloads) {
      const z = p.zips.find((r) => r.zip === zip && !r.partial);
      if (z) {
        out.push({ zip, homes: z.homes, sales: z.sales, county: p.county });
        break;
      }
    }
  }
  return out;
}

/* ---------- the view ---------- */

/** Copy keys the view reads (all Sanity copy). */
export const VIEW_TEMPLATES = {
  zipLabel: ["zip"],
  rankLabel: ["rank"],
  metricPre1980: ["count"],
  metricUnits: ["count"],
  metricOwner: ["count"],
  notePre1980: ["share", "homes"],
  noteOwner: ["share"],
  noteSmall: ["homes", "min"],
  shareUnder: ["share"],
  shareOver: ["share"],
  factPre1980Share: ["share", "countyShare", "county"],
  factOwnerShare: ["share", "countyShare", "county"],
  factSaleMedian: ["median", "sales", "since"],
  factHomes: ["homes"],
  titlePattern: ["trade", "zip", "county", "town"],
  excludedMissing: ["count", "zips"],
  excludedMissingOne: ["zips"],
  excludedNoHomes: ["count", "zips"],
  excludedNoHomesOne: ["zips"],
  excludedZero: ["count", "zips", "measure"],
  excludedZeroOne: ["zips", "measure"],
  tierCount: ["count"],
  tierCountOne: [],
} as const;
export type ViewCopy = Record<keyof typeof VIEW_TEMPLATES | "factNone", string>;
/**
 * Figures the view needs beside the copy: the trade's words for titles, the measure's words, when the
 * sales records start, and each ZIP Code's postal town (GeoNames, src/data/tools/zip-names.json) for
 * page titles; a ZIP Code with no town name uses its county's.
 */
export type ViewContext = { trade: string; measure: string; since: string; towns?: Readonly<Record<string, string>> };

export type CardView = { zip: string; rank: string; label: string; metric: string; note: string | null; fact: string; factMissing: boolean; title: string };
export type TierView = { tier: Tier; count: string; cards: CardView[] };
export type PlanView = { tiers: TierView[]; notes: string[]; total: number };

const METRIC: Record<RankBy, "metricPre1980" | "metricUnits" | "metricOwner"> = { pre1980: "metricPre1980", units: "metricUnits", owner: "metricOwner" };

/** The words of one fact, or null when there is none. */
export function factText(fact: Fact | null, c: ViewCopy, since: string): string | null {
  if (!fact) return null;
  switch (fact.kind) {
    case "pre1980Share":
    case "ownerShare":
      return fill(fact.kind === "pre1980Share" ? c.factPre1980Share : c.factOwnerShare, {
        share: shareText(fact.share, c) ?? "",
        countyShare: shareText(fact.countyShare, c) ?? "",
        county: fact.county,
      });
    case "saleMedian":
      return fill(c.factSaleMedian, { median: formatMoney(fact.median) ?? "", sales: formatNumber(fact.sales) ?? "", since });
    case "homes":
      return fill(c.factHomes, { homes: formatNumber(fact.homes) ?? "" });
  }
}

/** The line under a card's figure: the ranked share, or why a small ZIP's share is not quoted. */
function cardNote(z: Ranked, by: RankBy, c: ViewCopy): string | null {
  if (by === "units") return null;
  if (!quotable(z.homes)) return fill(c.noteSmall, { homes: formatNumber(z.units) ?? "", min: formatNumber(MIN_HOMES) ?? "" });
  const share = shareText(by === "pre1980" ? pre1980Share(z.homes, EXACT) : ownerShare(z.homes, EXACT), c);
  if (!share) return null;
  return by === "pre1980" ? fill(c.notePre1980, { share, homes: formatNumber(z.units) ?? "" }) : fill(c.noteOwner, { share });
}

/** One ZIP's card. */
export function cardView(z: Ranked, by: RankBy, ctx: ViewContext, c: ViewCopy): CardView {
  const { trade, since } = ctx;
  const note = cardNote(z, by, c);
  const fact = factText(distinctFact(z, by), c, since);
  return {
    zip: z.zip,
    rank: fill(c.rankLabel, { rank: z.rank }),
    label: fill(c.zipLabel, { zip: z.zip }),
    metric: fill(c[METRIC[by]], { count: formatNumber(z.value) ?? "" }),
    note,
    fact: fact ?? c.factNone,
    factMissing: fact === null,
    title: fill(c.titlePattern, { trade, zip: z.zip, county: z.county.name, town: ctx.towns?.[z.zip] ?? z.county.name }),
  };
}

/** The whole plan as words: three tiers of cards and the notes on what was left out. */
export function planView(plan: Plan, ctx: ViewContext, c: ViewCopy): PlanView {
  const tiers = TIERS.map((tier) => {
    const cards = plan.ranked.filter((z) => z.tier === tier).map((z) => cardView(z, plan.by, ctx, c));
    return { tier, count: cards.length === 1 ? c.tierCountOne : fill(c.tierCount, { count: formatNumber(cards.length) ?? "" }), cards };
  });
  const notes: string[] = [];
  const keys = { missing: "excludedMissing", noHomes: "excludedNoHomes", zero: "excludedZero" } as const;
  for (const reason of EXCLUDED_REASONS) {
    const list = plan.excluded.filter((e) => e.reason === reason).map((e) => e.zip);
    if (!list.length) continue;
    const values = { count: formatNumber(list.length) ?? "", zips: list.join(", "), measure: ctx.measure };
    notes.push(fill(list.length === 1 ? c[`${keys[reason]}One`] : c[keys[reason]], values));
  }
  return { tiers, notes, total: plan.ranked.length };
}

/* ---------- already on the visitor's site ---------- */

/** The pages on the visitor's site that carry each ZIP (from /api/tool-sitepages). */
export function sitePagesByZip(result: Pick<SitePagesResult, "zips">): Map<string, string[]> {
  return new Map(result.zips.map((z) => [z.zip, z.pages]));
}

/** How many of the planned ZIPs already have a page. */
export function siteCoverage(planned: readonly string[], pages: Map<string, string[]>): { found: number; total: number } {
  return { found: planned.filter((z) => (pages.get(z)?.length ?? 0) > 0).length, total: planned.length };
}

/** Copy keys for a trade: its select label (tradeKey, shared in ../text) and its words in page titles. */
export { tradeKey } from "../text";
export const titleTradeKey = (naics: string) => `titleTrade${naics}`;
