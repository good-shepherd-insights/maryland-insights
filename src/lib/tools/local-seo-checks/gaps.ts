/**
 * Local SEO / GBP Audit (tool folder local-seo-checks): where a business shows up in each ZIP Code,
 * from its Maps position (the scan) and whether its site has a page about that ZIP Code (its sitemap).
 * Pure: no DOM, network or data files. Board GPAM-05 (the map) and GPAM-06 (the ZIP table).
 */
import { rankBand, type RankPoint } from "../scan-query";

/** both: on Maps and a page; maps: on Maps, no page; page: a page, not on Maps; none: neither; off: not checked. */
export type Gap = "both" | "maps" | "page" | "none" | "off";
export const GAPS: readonly Gap[] = ["both", "maps", "page", "none", "off"];

/** One ZIP Code's state; a ZIP Code Google did not answer for is "off", never guessed. */
export function gapOf(point: RankPoint | undefined, pages: number): Gap {
  if (!point || rankBand(point) === "failed") return "off";
  const onMaps = rankBand(point) !== "none";
  const page = pages > 0;
  return onMaps ? (page ? "both" : "maps") : page ? "page" : "none";
}

export function gapCounts(gaps: readonly Gap[]): Record<Gap, number> {
  const out: Record<Gap, number> = { both: 0, maps: 0, page: 0, none: 0, off: 0 };
  for (const g of gaps) out[g]++;
  return out;
}

/** What to fix first: missing from both, then missing one of the two, then not checked, then both; biggest first in each. */
const ORDER: Record<Gap, number> = { none: 0, maps: 1, page: 1, off: 2, both: 3 };
export function fixFirst<T extends { zip: string; homes: number | null }>(rows: readonly T[], gap: (zip: string) => Gap): T[] {
  return [...rows].sort((a, b) => ORDER[gap(a.zip)] - ORDER[gap(b.zip)] || (b.homes ?? -1) - (a.homes ?? -1) || a.zip.localeCompare(b.zip));
}
