/**
 * Reads tool 09's post and outline templates from the toolPage copy. Server only (uses copy()).
 * Editors add, remove or reword templates in Sanity; the code never fixes how many there are:
 *   post<n>Label, post<n>           one Business Profile post draft
 *   outline<n>Title, outline<n>Point<m>   one article outline
 * Every template may use the tokens in TEMPLATE_TOKENS and must use at least one figure token,
 * so each draft rests on a real figure. Anything else fails the build.
 */
import { copy, type ToolPage } from "../content";
import { tokensOf } from "../text";
import { FIGURE_TOKENS, TEMPLATE_TOKENS, type OutlineTemplate, type PostTemplate, type Templates } from "./posts";

const where = (doc: ToolPage) => `toolPage "${doc.slug.current}" (${doc._id})`;

/** Copy keys matching `pattern` (whose first group is a number), in numeric order. */
function numbered(doc: ToolPage, pattern: RegExp): Array<{ key: string; n: number }> {
  return doc.copy
    .map((c) => ({ key: c.key, m: pattern.exec(c.key) }))
    .filter((c): c is { key: string; m: RegExpExecArray } => c.m !== null)
    .map((c) => ({ key: c.key, n: Number(c.m[1]) }))
    .sort((a, b) => a.n - b.n);
}

function needsFigure(doc: ToolPage, name: string, texts: string[]): void {
  const used = texts.flatMap(tokensOf);
  if (!used.some((t) => (FIGURE_TOKENS as readonly string[]).includes(t)))
    throw new Error(`${where(doc)}: ${name} must use at least one figure token (${FIGURE_TOKENS.map((t) => `{${t}}`).join(", ")}).`);
}

/** Every post and outline template, validated. Fails the build when there are none of either. */
export function templatesOf(doc: ToolPage): Templates {
  const tokens = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, TEMPLATE_TOKENS]));

  const postNums = numbered(doc, /^post(\d+)$/).map((p) => p.n);
  if (!postNums.length) throw new Error(`${where(doc)}: copy needs at least one post template ("post1" and "post1Label").`);
  const postKeys = postNums.flatMap((n) => [`post${n}`, `post${n}Label`]);
  const pt = copy(doc, postKeys, { tokens: tokens(postKeys) });
  const posts: PostTemplate[] = postNums.map((n) => {
    const p = { label: pt[`post${n}Label`], body: pt[`post${n}`] };
    needsFigure(doc, `post${n}`, [p.body]);
    return p;
  });

  const outlineNums = numbered(doc, /^outline(\d+)Title$/).map((o) => o.n);
  if (!outlineNums.length) throw new Error(`${where(doc)}: copy needs at least one outline template ("outline1Title" and "outline1Point1").`);
  const outlines: OutlineTemplate[] = outlineNums.map((n) => {
    const pointKeys = numbered(doc, new RegExp(`^outline${n}Point(\\d+)$`)).map((p) => p.key);
    if (!pointKeys.length) throw new Error(`${where(doc)}: outline${n}Title has no points ("outline${n}Point1").`);
    const keys = [`outline${n}Title`, ...pointKeys];
    const ot = copy(doc, keys, { tokens: tokens(keys) });
    const o = { title: ot[`outline${n}Title`], points: pointKeys.map((k) => ot[k]) };
    needsFigure(doc, `outline${n}`, [o.title, ...o.points]);
    return o;
  });

  // A stray template key (post2Lable, outline3Point1 with no outline3Title) would silently vanish.
  const known = new Set([...postKeys, ...outlineNums.flatMap((n) => [`outline${n}Title`, ...numbered(doc, new RegExp(`^outline${n}Point(\\d+)$`)).map((p) => p.key)])]);
  const stray = doc.copy.map((c) => c.key).filter((k) => /^(post|outline)\d/.test(k) && !known.has(k));
  if (stray.length) throw new Error(`${where(doc)}: copy keys ${stray.join(", ")} do not belong to any template.`);

  return { posts, outlines };
}

/**
 * The optional post length limit from copy ("postLimit", a whole number), with the count wording
 * that goes with it. Absent unless an editor confirmed the limit on an official Google page.
 */
export function limitOf(doc: ToolPage): { max: number; line: string; over: string } | undefined {
  const t = copy(doc, [], { optional: ["postLimit", "limitLine", "overLimit"], tokens: { postLimit: [], limitLine: ["count", "limit"], overLimit: ["limit"] } });
  if (t.postLimit === undefined) return undefined;
  const max = Number(t.postLimit.trim());
  if (!Number.isInteger(max) || max <= 0) throw new Error(`${where(doc)}: copy "postLimit" must be a whole number, not "${t.postLimit}".`);
  if (!t.limitLine || !t.overLimit) throw new Error(`${where(doc)}: copy "postLimit" needs "limitLine" and "overLimit" too.`);
  return { max, line: t.limitLine, over: t.overLimit };
}

/** A numbered list shown as written (tip1, tip2, ...), in order. Fails the build when it is empty. */
export function listOf(doc: ToolPage, prefix: string): string[] {
  const keys = numbered(doc, new RegExp(`^${prefix}(\\d+)$`)).map((k) => k.key);
  if (!keys.length) throw new Error(`${where(doc)}: copy needs at least one "${prefix}1" item.`);
  const t = copy(doc, keys, { tokens: Object.fromEntries(keys.map((k) => [k, []])) });
  return keys.map((k) => t[k]);
}
