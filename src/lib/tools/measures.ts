/**
 * Figures every tool derives from the data's shapes, one rule each: the older-homes and owner shares,
 * a trade's firm count, and the median household income as it may be printed. Pure (types and pure
 * modules only), so browser scripts import it here without loading the data files; data.ts re-exports it.
 */
import type { Firms, Homes } from "./data";
import { formatMoney, percentOf, shareOf } from "./format";
import { fill } from "./text";

type MaybeHomes = Homes | null | undefined;

/**
 * Fewest homes a ZIP needs before its American Community Survey figures (shares, homes, income) are
 * stated as a fact: below this a ZIP's 5-year estimates carry margins of error too wide to quote.
 * The town page planner and the post drafts both use it; the PR angle finder's threshold is
 * editor-set copy (config.minHomes) and checked there.
 */
export const MIN_ESTIMATE_HOMES = 100;
/** Fewest recorded sales behind a ZIP's median sale price before a tool quotes it as the ZIP's own. */
export const MIN_QUOTED_SALES = 30;
/** `exact`: the unrounded percent (to compare shares); otherwise the whole percent that is shown. */
type ShareOptions = { exact?: boolean };

/**
 * Share of homes built before 1980, of the homes with a known year built (ACS B25034), as a whole
 * percent (or unrounded with `exact`). Null when either figure is missing or no home has a known year.
 */
export const pre1980Share = (h: MaybeHomes, { exact = false }: ShareOptions = {}): number | null =>
  (exact ? percentOf : shareOf)(h?.pre1980, h?.builtTotal);

/** Share of occupied homes lived in by their owners, as a whole percent (or unrounded with `exact`), or null. */
export const ownerShare = (h: MaybeHomes, { exact = false }: ShareOptions = {}): number | null =>
  (exact ? percentOf : shareOf)(h?.owner, h?.occupied);

/**
 * A trade's firm count from County Business Patterns. `none` is true when the Census Bureau published
 * no figure for the trade there at all (no entry: fewer than three firms, possibly none); an entry
 * published as null is a missing estimate instead (`n` null, `none` false).
 */
export function firmsFor(firms: Firms | null | undefined, naics: string): { n: number | null; none: boolean } {
  if (!firms || !Object.hasOwn(firms, naics) || firms[naics] === undefined) return { n: null, none: true };
  const n = firms[naics];
  return { n: typeof n === "number" && Number.isFinite(n) ? n : null, none: false };
}

/** Copy templates for a median the Census Bureau caps: each fills {amount} ("{amount} or more"). */
export type IncomeWords = { top: string; bottom: string };

/**
 * Median household income as it may be printed: "$84,000"; for a median the data flags as top- or
 * bottom-coded, the copy's "$250,000 or more" or "$2,500 or less". Without `words`, a coded median
 * gives null, so it is left out rather than printed as an exact figure. Null when there is no estimate.
 */
export function formatIncome(h: MaybeHomes, words?: IncomeWords): string | null {
  const amount = formatMoney(h?.income);
  if (amount === null) return null;
  const coded = h?.incomeCapped ? words?.top : h?.incomeFloored ? words?.bottom : null;
  if (coded === null) return amount;
  return coded === undefined ? null : fill(coded, { amount });
}
