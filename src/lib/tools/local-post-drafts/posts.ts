/**
 * The Census figures a Google Post Generator draft may state for one ZIP Code, formatted, and the
 * character count shown under each draft. Pure: the page, its browser script and the tests share it.
 * Figures come from data.ts (build) or /tools/data/<fips>.json (browser), formatted by ../format.
 */
import type { Homes } from "../data";
import { formatDate, formatNumber, formatPercent } from "../format";
import { MIN_ESTIMATE_HOMES, formatIncome, ownerShare, pre1980Share } from "../measures";

/** Tokens that carry a figure. */
export const FIGURE_TOKENS = ["pre1980Share", "countyPre1980Share", "ownerShare", "homes", "income"] as const;
export type FigureToken = (typeof FIGURE_TOKENS)[number];
export type Figures = Record<FigureToken, string | null>;

/** The ZIP and county fields read; data.ts's Zip/County and the endpoint payload both fit. */
export type DraftPlace = { zip: string; homes: Homes | null };
export type DraftArea = { name: string; homes: Homes | null };

/**
 * Fewest homes a ZIP needs before its figures are stated. American Community Survey estimates for a
 * small ZIP code area carry wide margins of error, so a draft would state noise as fact.
 */
export const MIN_HOMES = MIN_ESTIMATE_HOMES;

/**
 * A whole-percent share as shown, or null when it rounds to none or all of the homes: "0% are
 * owner-occupied" or "100% were built before 1980" overstates an estimate and turns a draft's premise false.
 */
const shown = (n: number | null): string | null => (n === null || n <= 0 || n >= 100 ? null : formatPercent(n));

/**
 * The figures for one ZIP and its county, formatted, or null where the Census Bureau published no
 * estimate, where the ZIP has too few homes to state one (MIN_HOMES), where a share rounds to none
 * or all, or where the income is top- or bottom-coded. A template that needs a null figure is not used.
 */
export function figuresOf(place: DraftPlace, area: DraftArea): Figures {
  const h = place.homes;
  const c = area.homes;
  const counted = !!h && typeof h.units === "number" && h.units >= MIN_HOMES;
  return {
    pre1980Share: counted ? shown(pre1980Share(h)) : null,
    countyPre1980Share: shown(pre1980Share(c)),
    ownerShare: counted ? shown(ownerShare(h)) : null,
    homes: counted ? formatNumber(h.units) : null,
    income: counted ? formatIncome(h) : null,
  };
}

/** Characters as a person counts them: an emoji or accented letter is one. */
export const charCount = (text: string) => Array.from(text).length;

/** The month a data set was retrieved ("November 2026"). */
export const sourceMonth = (fetched: string) => formatDate(fetched, "month") ?? fetched;
