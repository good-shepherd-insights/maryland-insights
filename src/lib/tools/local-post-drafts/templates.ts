/**
 * Reads the Google Post Generator's draft templates from the toolPage copy. Server only (uses copy()).
 * Editors add, remove or reword templates in Sanity; the code never fixes how many there are:
 *   update<n>Title, update<n>, update<n>For   one Update (headline and text), for "home" or "all" trades
 *   offer<n>, offer<n>For                     one Offer text
 *   event<n>, event<n>For                     one Event text
 *   plainUpdateTitle, plainUpdate, plainOffer, plainEvent   used when the ZIP Code has no figure
 * Templates may use only the tokens in COMPOSE_TOKENS. A numbered template must use a figure token,
 * so each draft rests on a real figure; the plain ones are the fallback. Anything else fails the build.
 */
import { copy, docName, type ToolPage } from "../content";
import { tokensOf } from "../text";
import { COMPOSE_TOKENS, type ComposeTemplates } from "./compose";

const FIGURE_TOKENS = ["pre1980Share", "countyPre1980Share", "ownerShare", "homes", "income"];

function numbers(doc: ToolPage, pattern: RegExp): number[] {
  return doc.copy
    .map((c) => pattern.exec(c.key))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b);
}

function audience(doc: ToolPage, key: string, value: string): "home" | "all" {
  const v = value.trim();
  if (v !== "home" && v !== "all") throw new Error(`${docName(doc)}: copy "${key}" must be "home" or "all", not "${value}".`);
  return v;
}

function needsFigure(doc: ToolPage, name: string, texts: string[]): void {
  if (!texts.flatMap(tokensOf).some((t) => FIGURE_TOKENS.includes(t)))
    throw new Error(`${docName(doc)}: ${name} must use at least one figure token (${FIGURE_TOKENS.map((t) => `{${t}}`).join(", ")}).`);
}

/** Every draft template, validated. Fails the build when a post type has none. */
export function templatesOf(doc: ToolPage): ComposeTemplates {
  const tok = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, COMPOSE_TOKENS]));
  const read = (prefix: "update" | "offer" | "event") => {
    const ns = numbers(doc, new RegExp(`^${prefix}(\\d+)$`));
    if (!ns.length) throw new Error(`${docName(doc)}: copy needs at least one ${prefix} template ("${prefix}1" and "${prefix}1For").`);
    const keys = ns.flatMap((n) => [`${prefix}${n}`, ...(prefix === "update" ? [`${prefix}${n}Title`] : [])]);
    const forKeys = ns.map((n) => `${prefix}${n}For`);
    const t = copy(doc, [...keys, ...forKeys], { tokens: { ...tok(keys), ...Object.fromEntries(forKeys.map((k) => [k, []])) } });
    return ns.map((n) => {
      const body = t[`${prefix}${n}`];
      const title = prefix === "update" ? t[`${prefix}${n}Title`] : "";
      needsFigure(doc, `${prefix}${n}`, [title, body]);
      return { title, body, for: audience(doc, `${prefix}${n}For`, t[`${prefix}${n}For`]) };
    });
  };
  const updates = read("update");
  const offers = read("offer").map(({ body, for: f }) => ({ body, for: f }));
  const events = read("event").map(({ body, for: f }) => ({ body, for: f }));

  const plainKeys = ["plainUpdateTitle", "plainUpdate", "plainOffer", "plainEvent"];
  const p = copy(doc, [...plainKeys, "fillDeal", "fillPlace", "townFallback", "tradeFallback"], {
    tokens: { ...tok(plainKeys), fillDeal: [], fillPlace: [], townFallback: ["zip"], tradeFallback: [] },
  });

  // A stray template key (offer2Fro, event3 with no event3For) would silently vanish.
  const known = new Set([
    ...numbers(doc, /^update(\d+)$/).flatMap((n) => [`update${n}`, `update${n}Title`, `update${n}For`]),
    ...numbers(doc, /^offer(\d+)$/).flatMap((n) => [`offer${n}`, `offer${n}For`]),
    ...numbers(doc, /^event(\d+)$/).flatMap((n) => [`event${n}`, `event${n}For`]),
  ]);
  const stray = doc.copy.map((c) => c.key).filter((k) => /^(update|offer|event)\d/.test(k) && !known.has(k));
  if (stray.length) throw new Error(`${docName(doc)}: copy keys ${stray.join(", ")} do not belong to any template.`);

  return {
    updates,
    offers,
    events,
    plain: { updateTitle: p.plainUpdateTitle, update: p.plainUpdate, offer: p.plainOffer, event: p.plainEvent },
    fillDeal: p.fillDeal,
    fillPlace: p.fillPlace,
    townFallback: p.townFallback,
    tradeFallback: p.tradeFallback,
  };
}
