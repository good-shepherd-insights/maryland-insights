/**
 * Reads the Google Post Generator's draft templates from the toolPage copy. Server only (uses copy()).
 * Editors add, remove or reword templates in Sanity; the code never fixes how many there are:
 *   update<n>Title, update<n>, update<n>For   one Update (headline and text), for one family or "all" trades
 *   promise<Trade|Family>, headline<Trade|Family>   the trade's own lines (promiseRoofing, headlineHome;
 *                                                  trade ids in ../local-seo-checks/trades)
 *   nextCall, nextBook, nextOrder, nextLearn, nextOffer, nextEventCall   the step that matches each button
 *   offer<n>, offer<n>For                     one Offer text
 *   event<n>, event<n>For                     one Event text
 *   plainUpdateTitle, plainUpdate, plainOffer, plainEvent   used when the ZIP Code has no figure
 * Templates may use only the tokens in COMPOSE_TOKENS. A numbered template must use a figure token,
 * so each draft rests on a real figure; the plain ones are the fallback. Anything else fails the build.
 */
import { copy, docName, type ToolPage } from "../content";
import { tokensOf } from "../text";
import { AUDIENCES, COMPOSE_TOKENS, type Audience, type ComposeTemplates } from "./compose";

const FIGURE_TOKENS = ["pre1980Share", "countyPre1980Share", "ownerShare", "homes", "income"];

function numbers(doc: ToolPage, pattern: RegExp): number[] {
  return doc.copy
    .map((c) => pattern.exec(c.key))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b);
}

function audience(doc: ToolPage, key: string, value: string): Audience {
  const v = value.trim() as Audience;
  if (!AUDIENCES.includes(v)) throw new Error(`${docName(doc)}: copy "${key}" must be one of ${AUDIENCES.map((a) => `"${a}"`).join(", ")}, not "${value}".`);
  return v;
}

const FAMILIES = ["home", "book", "order", "local"];
const NEXT = ["call", "book", "order", "learn", "offer", "eventCall"] as const;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const uncap = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Lines keyed "<prefix><Id>" (promiseRoofing): every family needs one; trades may add their own. No tokens allowed. */
function lines(doc: ToolPage, prefix: string): Record<string, string> {
  const re = new RegExp(`^${prefix}([A-Z]\\w*)$`);
  const keys = doc.copy.map((c) => c.key).filter((k) => re.test(k));
  const t = copy(doc, keys, { tokens: Object.fromEntries(keys.map((k) => [k, []])) });
  const out = Object.fromEntries(keys.map((k) => [uncap(k.slice(prefix.length)), t[k]]));
  const missing = FAMILIES.filter((f) => !out[f]);
  if (missing.length) throw new Error(`${docName(doc)}: copy needs ${missing.map((f) => `"${prefix}${cap(f)}"`).join(", ")}.`);
  return out;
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

  const nk = NEXT.map((n) => `next${cap(n)}`);
  const n = copy(doc, nk, { tokens: Object.fromEntries(nk.map((k) => [k, []])) });

  return {
    updates,
    offers,
    events,
    promise: lines(doc, "promise"),
    headline: lines(doc, "headline"),
    next: Object.fromEntries(NEXT.map((x) => [x, n[`next${cap(x)}`]])) as ComposeTemplates["next"],
    plain: { updateTitle: p.plainUpdateTitle, update: p.plainUpdate, offer: p.plainOffer, event: p.plainEvent },
    fillDeal: p.fillDeal,
    fillPlace: p.fillPlace,
    townFallback: p.townFallback,
    tradeFallback: p.tradeFallback,
  };
}
