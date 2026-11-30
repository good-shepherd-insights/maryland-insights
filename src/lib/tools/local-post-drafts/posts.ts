/**
 * Local post drafts (tool 09): Google Business Profile post drafts and a website article outline,
 * each built on real figures about one ZIP. Pure: Tool.astro (build) and its browser script (after a
 * county, ZIP, trade or town change) both call draftsView(), so every draft follows one rule.
 * Imports only types and pure modules, so the browser bundle never pulls in the data files.
 * Every word is a template from the toolPage copy (see ./templates); every figure comes from
 * data.ts (build) or /tools/data/<fips>.json (browser), formatted by ../format.
 */
import type { Homes } from "../data";
import { formatDate, formatNumber, formatPercent } from "../format";
import { MIN_ESTIMATE_HOMES, formatIncome, ownerShare, pre1980Share } from "../measures";
import { cleanText } from "../http";
import { fill, tokensOf } from "../text";

/** Tokens that carry a figure. A template is used only when every figure it names exists for the ZIP. */
export const FIGURE_TOKENS = ["pre1980Share", "countyPre1980Share", "ownerShare", "homes", "income"] as const;
/** Tokens that are always filled: the place, the trade and the source of the figures. */
export const PLAIN_TOKENS = ["town", "zip", "county", "trade", "sourceName", "sourceDate"] as const;
export const TEMPLATE_TOKENS = [...PLAIN_TOKENS, ...FIGURE_TOKENS] as const;

export type FigureToken = (typeof FIGURE_TOKENS)[number];
export type Figures = Record<FigureToken, string | null>;

export type PostTemplate = { label: string; body: string };
export type OutlineTemplate = { title: string; points: string[] };
export type Templates = { posts: PostTemplate[]; outlines: OutlineTemplate[] };

/** The words the view itself needs besides the templates. */
export type ViewCopy = {
  /** Stands in for {town} when the visitor gives none; may use {zip}. */
  townFallback: string;
  /** "{count} characters". */
  countLine: string;
  /** One outline point in the copied text: "{n}. {point}". */
  pointLine: string;
  /** Optional: a post length limit, set only once it is confirmed on an official Google page. */
  limit?: { max: number; line: string; over: string };
};

/** Where the figures came from: data.ts `sources.homes`, as its name and retrieval month. */
export type FigureSource = { sourceName: string; sourceDate: string };

/** The ZIP and county fields the view reads; data.ts's Zip/County and the endpoint payload both fit. */
export type DraftPlace = { zip: string; homes: Homes | null };
export type DraftArea = { name: string; homes: Homes | null };
/** `trade` is the trade as it reads mid-sentence, from copy ("roofing contractors"). */
export type DraftInput = { place: DraftPlace; area: DraftArea; trade: string; town?: string | null };

/** `warning` is the over-limit wording when a limit is set and the draft is longer, else null. */
export type PostDraft = { label: string; text: string; chars: number; count: string; warning: string | null };
export type OutlineDraft = { title: string; points: string[] };
export type DraftsView = { posts: PostDraft[]; outlines: OutlineDraft[] };

/** Longest town name a visitor may type. */
export const TOWN_MAX = 40;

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
 * or all, or where the income is top- or bottom-coded (an open-ended median is no figure to state).
 * A template that needs a null figure is left out.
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

/** The visitor's town, cleaned and capped; null when blank. */
export const cleanTown = (value: unknown) => cleanText(value, TOWN_MAX);

/** The month a data set was retrieved ("November 2026"), for {sourceDate}. */
export const sourceMonth = (fetched: string) => formatDate(fetched, "month") ?? fetched;

/** Every token value for a draft; figures are null where no estimate exists. */
export function valuesOf(input: DraftInput, copy: ViewCopy, source: FigureSource): Record<string, string | null> {
  const zip = input.place.zip;
  return {
    town: cleanTown(input.town) ?? fill(copy.townFallback, { zip }),
    zip,
    county: input.area.name,
    trade: input.trade,
    ...source,
    ...figuresOf(input.place, input.area),
  };
}

/** True when every token the texts use has a value. */
export function usable(texts: readonly string[], values: Record<string, string | null>): boolean {
  return texts.every((text) => tokensOf(text).every((t) => typeof values[t] === "string"));
}

/** Characters as a person counts them: an emoji or accented letter is one. */
export const charCount = (text: string) => Array.from(text).length;

function fillAll(text: string, values: Record<string, string | null>): string {
  return fill(text, Object.fromEntries(Object.entries(values).filter((e): e is [string, string] => typeof e[1] === "string")));
}

/** The post drafts and outlines for one ZIP and trade: only templates whose figures all exist. */
export function draftsView(input: DraftInput, templates: Templates, copy: ViewCopy, source: FigureSource): DraftsView {
  const values = valuesOf(input, copy, source);
  const posts = templates.posts
    .filter((p) => usable([p.label, p.body], values))
    .map((p) => {
      const text = fillAll(p.body, values);
      const chars = charCount(text);
      const count = formatNumber(chars) ?? String(chars);
      const limit = copy.limit;
      const max = limit ? (formatNumber(limit.max) ?? String(limit.max)) : "";
      return {
        label: fillAll(p.label, values),
        text,
        chars,
        count: limit ? fill(limit.line, { count, limit: max }) : fill(copy.countLine, { count }),
        warning: limit && chars > limit.max ? fill(limit.over, { limit: max }) : null,
      };
    });
  const outlines = templates.outlines
    .filter((o) => usable([o.title, ...o.points], values))
    .map((o) => ({ title: fillAll(o.title, values), points: o.points.map((p) => fillAll(p, values)) }));
  return { posts, outlines };
}

/** An outline as plain text for the clipboard: the title, a blank line, then each point by the copy's pointLine. */
export function outlineText(o: OutlineDraft, pointLine: string): string {
  return [o.title, "", ...o.points.map((point, i) => fill(pointLine, { n: i + 1, point }))].join("\n");
}

/**
 * ZIPs offered in the picker: those mostly in the county (endpoint ZIPs that only touch it are left
 * out) with at least MIN_HOMES homes in the Census figures, so every ZIP offered can carry a draft.
 * This also drops ZIPs with no housing row (geo.json assigns Delaware's 19973 to Dorchester).
 */
export function zipChoices<Z extends DraftPlace & { partial?: boolean }>(zips: readonly Z[]): Z[] {
  return zips.filter((z) => !z.partial && (z.homes?.units ?? 0) >= MIN_HOMES).sort((a, b) => a.zip.localeCompare(b.zip));
}

/** The ZIP to show first: the asked one if offered, else the first that yields any post draft. */
export function firstZip<Z extends DraftPlace>(zips: readonly Z[], hasDrafts: (z: Z) => boolean, asked?: string | null): Z | null {
  return zips.find((z) => z.zip === asked) ?? zips.find(hasDrafts) ?? zips[0] ?? null;
}
