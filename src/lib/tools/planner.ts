/**
 * Tool 08, town page planner: ranks ZIP areas for location pages into Build now / Next / Later,
 * picks one figure per ZIP that sets its page apart from the county, and builds the view the page
 * and its script both draw. Pure: no DOM, no network, no data files (it reads the county payload
 * served at /tools/data/<fips>.json), so the browser script and the tests share it.
 */
import type { CountyPayload, CountyZip } from "./county";
import type { County, Homes } from "./data";
import { formatMoney, formatNumber, formatPercent, shareOf } from "./format";
import { parseZipList } from "./scan-query";
import { SITEPAGES_LIMITS, type SitePagesResult } from "./sitepages";
import { fill } from "./text";

/* ---------- measures ---------- */

/** What the visitor ranks by: homes built before 1980, all homes, or owner-occupied homes. */
export const RANK_BY = ["pre1980", "units", "owner"] as const;
export type RankBy = (typeof RANK_BY)[number];
export const isRankBy = (v: unknown): v is RankBy => typeof v === "string" && (RANK_BY as readonly string[]).includes(v);

/** The three tiers, in order. */
export const TIERS = ["now", "next", "later"] as const;
export type Tier = (typeof TIERS)[number];

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** A ZIP's figure for a measure, or null when the Census Bureau published none. */
export function measureOf(homes: Homes | null | undefined, by: RankBy): number | null {
  const v = homes?.[by];
  return num(v) ? v : null;
}

/** A ZIP as the planner needs it: one row of a county payload, plus the county it is compared with. */
export type PlanInput = Pick<CountyZip, "zip" | "homes" | "sales"> & { county: Pick<County, "fips" | "name" | "homes"> };

export type Ranked = PlanInput & { value: number; units: number; rank: number; tier: Tier };

/** Why a ZIP is left out of a plan: no estimate for the measure, or no homes on record at all. */
export type Excluded = { zip: string; reason: "missing" | "noHomes" };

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
 * so the order never depends on input order. A ZIP with no estimate for the measure, or with no
 * homes on record (a post-office-box or campus ZIP), is left out and listed in `excluded`.
 */
export function rankZips(inputs: readonly PlanInput[], by: RankBy): Plan {
  const excluded: Excluded[] = [];
  const kept: Array<PlanInput & { value: number; units: number }> = [];
  const seen = new Set<string>();
  for (const z of inputs) {
    if (seen.has(z.zip)) continue;
    seen.add(z.zip);
    const value = measureOf(z.homes, by);
    const units = measureOf(z.homes, "units");
    if (value === null || units === null) excluded.push({ zip: z.zip, reason: "missing" });
    else if (units === 0) excluded.push({ zip: z.zip, reason: "noHomes" });
    else kept.push({ ...z, value, units });
  }
  kept.sort((a, b) => b.value - a.value || b.units - a.units || a.zip.localeCompare(b.zip));
  const sizes = tierSizes(kept.length);
  const ranked = kept.map((z, i) => ({
    ...z,
    rank: i + 1,
    tier: (i < sizes.now ? "now" : i < sizes.now + sizes.next ? "next" : "later") as Tier,
  }));
  excluded.sort((a, b) => a.zip.localeCompare(b.zip));
  return { by, ranked, excluded };
}

/* ---------- the figure that sets each page apart ---------- */

export type Fact =
  | { kind: "pre1980Share" | "ownerShare"; share: number; countyShare: number; county: string }
  | { kind: "saleMedian"; median: number; sales: number }
  | { kind: "homes"; homes: number };
export type FactKind = Fact["kind"];

/** Share of homes built before 1980 (of homes with a known year built). */
export const pre1980Share = (h: Homes | null | undefined) => shareOf(h?.pre1980, h?.builtTotal);
/** Share of occupied homes lived in by their owner. */
export const ownerShare = (h: Homes | null | undefined) => shareOf(h?.owner, h?.occupied);

/** Smallest gap, in percentage points, for a share to count as setting a ZIP apart from its county. */
export const MIN_GAP = 5;

/**
 * One verified figure for a ZIP's page: of the shares at least MIN_GAP points from the county's,
 * the one that differs most (homes built before 1980, owner-occupied homes); else the ZIP's median
 * home sale; else its count of homes. The share the plan is ranked by is skipped, since the card
 * already shows it.
 */
export function distinctFact(z: PlanInput, by: RankBy): Fact | null {
  const shares: Array<Extract<Fact, { share: number }> & { gap: number }> = [];
  const add = (kind: "pre1980Share" | "ownerShare", share: number | null, countyShare: number | null) => {
    if (share === null || countyShare === null || Math.abs(share - countyShare) < MIN_GAP) return;
    shares.push({ kind, share, countyShare, county: z.county.name, gap: Math.abs(share - countyShare) });
  };
  if (by !== "pre1980") add("pre1980Share", pre1980Share(z.homes), pre1980Share(z.county.homes));
  if (by !== "owner") add("ownerShare", ownerShare(z.homes), ownerShare(z.county.homes));
  shares.sort((a, b) => b.gap - a.gap || a.kind.localeCompare(b.kind));
  if (shares.length) {
    const { gap: _gap, ...fact } = shares[0];
    return fact;
  }
  if (z.sales && num(z.sales.median) && num(z.sales.sales) && z.sales.sales > 0) return { kind: "saleMedian", median: z.sales.median, sales: z.sales.sales };
  const homes = measureOf(z.homes, "units");
  return homes !== null && homes > 0 && by !== "units" ? { kind: "homes", homes } : null;
}

/* ---------- inputs from the county payloads ---------- */

/** A county's own ZIP areas (those mostly in it), ready to rank. */
export function countyInputs(payload: CountyPayload): PlanInput[] {
  return payload.zips.filter((z) => !z.partial).map((z) => ({ zip: z.zip, homes: z.homes, sales: z.sales, county: payload.county }));
}

/** ZIP code to the FIPS of the county holding most of its land: the page embeds this, not the data. */
export type ZipCounties = Record<string, string>;

export function zipCounties(zips: ReadonlyArray<{ zip: string; county: string }>): ZipCounties {
  const out: ZipCounties = {};
  for (const z of [...zips].sort((a, b) => a.zip.localeCompare(b.zip))) out[z.zip] = z.county;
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
  factPre1980Share: ["share", "countyShare", "county"],
  factOwnerShare: ["share", "countyShare", "county"],
  factSaleMedian: ["median", "sales"],
  factHomes: ["homes"],
  titlePattern: ["trade", "zip", "county"],
  excludedMissing: ["count", "zips"],
  excludedNoHomes: ["count", "zips"],
  tierCount: ["count"],
} as const;
export type ViewCopy = Record<keyof typeof VIEW_TEMPLATES | "factNone", string>;

export type CardView = { zip: string; rank: string; label: string; metric: string; note: string | null; fact: string; factMissing: boolean; title: string };
export type TierView = { tier: Tier; count: string; cards: CardView[] };
export type PlanView = { tiers: TierView[]; notes: string[]; total: number };

const METRIC: Record<RankBy, "metricPre1980" | "metricUnits" | "metricOwner"> = { pre1980: "metricPre1980", units: "metricUnits", owner: "metricOwner" };

/** The words of one fact, or null when there is none. */
export function factText(fact: Fact | null, c: ViewCopy): string | null {
  if (!fact) return null;
  switch (fact.kind) {
    case "pre1980Share":
    case "ownerShare":
      return fill(fact.kind === "pre1980Share" ? c.factPre1980Share : c.factOwnerShare, {
        share: formatPercent(fact.share) ?? "",
        countyShare: formatPercent(fact.countyShare) ?? "",
        county: fact.county,
      });
    case "saleMedian":
      return fill(c.factSaleMedian, { median: formatMoney(fact.median) ?? "", sales: formatNumber(fact.sales) ?? "" });
    case "homes":
      return fill(c.factHomes, { homes: formatNumber(fact.homes) ?? "" });
  }
}

/** One ZIP's card. `trade` is the trade's words for page titles. */
export function cardView(z: Ranked, by: RankBy, trade: string, c: ViewCopy): CardView {
  const note =
    by === "pre1980"
      ? (() => {
          const share = formatPercent(pre1980Share(z.homes));
          return share ? fill(c.notePre1980, { share, homes: formatNumber(z.units) ?? "" }) : null;
        })()
      : by === "owner"
        ? (() => {
            const share = formatPercent(ownerShare(z.homes));
            return share ? fill(c.noteOwner, { share }) : null;
          })()
        : null;
  const fact = factText(distinctFact(z, by), c);
  return {
    zip: z.zip,
    rank: fill(c.rankLabel, { rank: z.rank }),
    label: fill(c.zipLabel, { zip: z.zip }),
    metric: fill(c[METRIC[by]], { count: formatNumber(z.value) ?? "" }),
    note,
    fact: fact ?? c.factNone,
    factMissing: fact === null,
    title: fill(c.titlePattern, { trade, zip: z.zip, county: z.county.name }),
  };
}

/** The whole plan as words: three tiers of cards and the notes on what was left out. */
export function planView(plan: Plan, trade: string, c: ViewCopy): PlanView {
  const tiers = TIERS.map((tier) => {
    const cards = plan.ranked.filter((z) => z.tier === tier).map((z) => cardView(z, plan.by, trade, c));
    return { tier, count: fill(c.tierCount, { count: cards.length }), cards };
  });
  const notes: string[] = [];
  for (const [reason, key] of [["missing", "excludedMissing"], ["noHomes", "excludedNoHomes"]] as const) {
    const list = plan.excluded.filter((e) => e.reason === reason).map((e) => e.zip);
    if (list.length) notes.push(fill(c[key], { count: list.length, zips: list.join(", ") }));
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

/** A sitemap address safe to link to (http or https only), else null. */
export function safePageHref(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

/** Copy keys for a trade: its select label and its words in page titles. */
export const tradeKey = (naics: string) => `trade${naics}`;
export const titleTradeKey = (naics: string) => `titleTrade${naics}`;
