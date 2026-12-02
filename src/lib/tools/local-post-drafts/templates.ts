/**
 * Reads the Google Post Generator's draft templates from the toolPage copy. Server only (uses copy()).
 * Editors add, remove or reword templates in Sanity; the code never fixes how many there are:
 *   update<n>Title, update<n>, update<n>For   one Update (headline and text), for one family or "all" trades
 *   promise<Trade|Family>, headline<Trade|Family>   the trade's own lines (promiseRoofing, headlineHome;
 *                                                  trade ids in ../local-seo-checks/trades)
 *   nextCall, nextBook, nextOrder, nextLearn, nextOffer, nextEventCall   the step that matches each button
 *   offer<n>, offer<n>For                     one Offer text for a deal title ({deal})
 *   plainUpdateTitle, plainUpdate, plainOffer  used when the ZIP Code has no figure
 *   idea.<news|offer|event>.<trade|family>.n<n>  one-tap idea: the button label (for deals, the offer title)
 *   idea.<news|event>.<trade|family>.n<n>.text   its text (news: first line is the headline)
 *   newsLocalLabel                             the label of the first news idea, the local post above
 *   placeFallback                              an event's place when the listing shows no address
 * Templates may use only the tokens in COMPOSE_TOKENS. A numbered update must use a figure token, so
 * the local post rests on a real figure; the plain ones are the fallback. Anything else fails the build.
 */
import { copy, docName, type ToolPage } from "../content";
import { tokensOf } from "../text";
import { AUDIENCES, COMPOSE_TOKENS, FAMILIES, KINDS, POSTS, type Audience, type ComposeTemplates, type Idea, type Kind } from "./compose";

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
  const read = (prefix: "update" | "offer") => {
    const ns = numbers(doc, new RegExp(`^${prefix}(\\d+)$`));
    if (!ns.length) throw new Error(`${docName(doc)}: copy needs at least one ${prefix} template ("${prefix}1" and "${prefix}1For").`);
    const keys = ns.flatMap((n) => [`${prefix}${n}`, ...(prefix === "update" ? [`${prefix}${n}Title`] : [])]);
    const forKeys = ns.map((n) => `${prefix}${n}For`);
    const t = copy(doc, [...keys, ...forKeys], { tokens: { ...tok(keys), ...Object.fromEntries(forKeys.map((k) => [k, []])) } });
    return ns.map((n) => {
      const body = t[`${prefix}${n}`];
      const title = prefix === "update" ? t[`${prefix}${n}Title`] : "";
      // Updates rest on a real figure; offers are written for a deal title the owner picks.
      if (prefix === "update") needsFigure(doc, `${prefix}${n}`, [title, body]);
      return { title, body, for: audience(doc, `${prefix}${n}For`, t[`${prefix}${n}For`]) };
    });
  };
  const updates = read("update");
  const offers = read("offer").map(({ body, for: f }) => ({ body, for: f }));

  const plainKeys = ["plainUpdateTitle", "plainUpdate", "plainOffer"];
  const p = copy(doc, [...plainKeys, "newsLocalLabel", "placeFallback", "townFallback", "tradeFallback"], {
    tokens: { ...tok(plainKeys), newsLocalLabel: COMPOSE_TOKENS, placeFallback: ["town"], townFallback: ["zip"], tradeFallback: [] },
  });

  // A stray template key (offer2Fro, event3 with no event3For) would silently vanish.
  const known = new Set([
    ...numbers(doc, /^update(\d+)$/).flatMap((n) => [`update${n}`, `update${n}Title`, `update${n}For`]),
    ...numbers(doc, /^offer(\d+)$/).flatMap((n) => [`offer${n}`, `offer${n}For`]),
  ]);
  const stray = doc.copy.map((c) => c.key).filter((k) => /^(update|offer|event)\d/.test(k) && !known.has(k));
  if (stray.length) throw new Error(`${docName(doc)}: copy keys ${stray.join(", ")} do not belong to any template.`);

  const nk = NEXT.map((n) => `next${cap(n)}`);
  const n = copy(doc, nk, { tokens: Object.fromEntries(nk.map((k) => [k, []])) });

  return {
    updates,
    offers,
    ideas: ideasOf(doc),
    newsLocalLabel: p.newsLocalLabel,
    promise: lines(doc, "promise"),
    headline: lines(doc, "headline"),
    next: Object.fromEntries(NEXT.map((x) => [x, n[`next${cap(x)}`]])) as ComposeTemplates["next"],
    plain: { updateTitle: p.plainUpdateTitle, update: p.plainUpdate, offer: p.plainOffer },
    placeFallback: p.placeFallback,
    townFallback: p.townFallback,
    tradeFallback: p.tradeFallback,
  };
}

const IDEA = new RegExp(`^idea\\.(${KINDS.join("|")})\\.([a-z][A-Za-z]*)\\.n(\\d+)(\\.text)?$`);
/**
 * The one-tap ideas, validated: every family has at least one idea of each type that does not start with
 * the local post (POSTS[kind].local; a trade may add its own list); ideas of a type that carries its own
 * text (POSTS[kind].text) need one, the others must not have one (the offer templates write a deal's).
 */
function ideasOf(doc: ToolPage): Record<Kind, Record<string, Idea[]>> {
  const keys = doc.copy.map((c) => c.key).filter((k) => k.startsWith("idea."));
  const bad = keys.filter((k) => !IDEA.test(k));
  if (bad.length) throw new Error(`${docName(doc)}: copy keys ${bad.join(", ")} are not idea.<${KINDS.join("|")}>.<trade or family>.n<number>[.text].`);
  const t = copy(doc, keys, { tokens: Object.fromEntries(keys.map((k) => [k, COMPOSE_TOKENS])) });
  const out = Object.fromEntries(KINDS.map((k) => [k, {} as Record<string, Idea[]>])) as Record<Kind, Record<string, Idea[]>>;
  const labels = keys.flatMap((key) => {
    const m = IDEA.exec(key);
    const kind = KINDS.find((k) => k === m?.[1]);
    return m && kind && !m[4] ? [{ key, kind, id: m[2], n: Number(m[3]) }] : [];
  });
  for (const { key, kind, id } of labels.sort((a, b) => a.n - b.n)) {
    const text = t[`${key}.text`];
    if (!POSTS[kind].text && text !== undefined) throw new Error(`${docName(doc)}: ${kind} idea "${key}" takes no .text; the offer templates write it.`);
    if (POSTS[kind].text && !text) throw new Error(`${docName(doc)}: copy needs "${key}.text".`);
    (out[kind][id] ??= []).push({ label: t[key], text: text ?? "" });
  }
  const orphan = keys.filter((k) => k.endsWith(".text") && !(k.slice(0, -5) in t));
  if (orphan.length) throw new Error(`${docName(doc)}: copy keys ${orphan.join(", ")} have no idea label.`);
  for (const kind of KINDS) {
    const missing = POSTS[kind].local ? [] : FAMILIES.filter((f) => !out[kind][f]?.length);
    if (missing.length) throw new Error(`${docName(doc)}: copy needs at least one ${kind} idea for ${missing.map((f) => `"idea.${kind}.${f}.n1"`).join(", ")}.`);
  }
  return out;
}
