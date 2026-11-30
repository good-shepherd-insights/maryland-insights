/**
 * Pure view logic shared by the tool components (server) and their scripts (browser),
 * so a list drawn at build and one redrawn after a county change look the same.
 */

export type BarItem = {
  label: string;
  /** The measured value; null when no estimate exists. */
  value: number | null;
  /** The value as shown, already formatted (see ./format). Null shows the list's missing copy. */
  display: string | null;
  /** Optional link for the label. */
  href?: string;
};
export type BarRow = BarItem & { width: number };

/** Each bar's length as a share (0 to 1) of `max`, or of the largest value when no max is given. */
export function barRows(items: readonly BarItem[], max?: number): BarRow[] {
  const top = max ?? Math.max(0, ...items.map((i) => (typeof i.value === "number" && Number.isFinite(i.value) ? i.value : 0)));
  return items.map((i) => ({
    ...i,
    width: top > 0 && typeof i.value === "number" && Number.isFinite(i.value) ? Math.min(1, Math.max(0, i.value / top)) : 0,
  }));
}

export type StatItem = {
  /** Stable key scripts use to update the value: setStat(root, key, text). */
  key: string;
  label: string;
  /** Formatted value; null shows the row's missing copy. */
  value: string | null;
  note?: string;
};

/** States the shared ToolStatus message can show. "idle" hides it. */
export type ToolState = "idle" | "loading" | "empty" | "error" | "missing";
export const TOOL_STATES: readonly ToolState[] = ["idle", "loading", "empty", "error", "missing"];

/**
 * A suggested floor for the share (0 to 1) of a ZIP area's land in a county before a tool lists it
 * under that county (5%): below it the ZIP only grazes the county. See CountyZip.share in ./county.
 */
export const MIN_PIECE_SHARE = 0.05;
