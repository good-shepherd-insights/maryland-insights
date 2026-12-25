/**
 * Turns an AI SEO Crew article into the blog's own fields. Pure: nothing here talks to Sanity. The
 * field rules are the Studio's (maryland-insights-cms, blogPost.ts and pageSeo.ts). Anything the blog
 * cannot hold stops with a message; nothing the writer said is dropped quietly.
 */
import { createHash } from "node:crypto";
import { type Token, type Tokens, marked } from "marked";
import { DESCRIPTION_RANGE, REQUIRED_SEO, TITLE_LIMIT, brandTitle, endsWithSiteName, overrideId } from "../seo/contract.mjs";

export type Faq = { question: string; answer: string };
export type Category = { _id: string; title: string };
export type Parts = { seoTitle: string; seoDescription: string; categories: string[]; faqs: Faq[] };
type Span = { _type: "span"; _key: string; marks: string[]; text: string };
type LinkMark = { _type: "link"; _key: string; href: string };
export type Block = { _type: "block"; _key: string; style: string; listItem?: "number" | "bullet"; level?: number; children: Span[]; markDefs: LinkMark[] };

export const SITE = "https://marylandinsights.com";
export const AUTHOR = "author-maryland-insights";
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** The Studio's shortest SEO title for a post. */
const SEO_TITLE_MIN = 10;
const SITE_NAME = "Maryland Insights";
/** The longest SEO title that fits once the site name is added. */
export const SEO_TITLE_MAX = TITLE_LIMIT - brandTitle("", SITE_NAME).length;
const INVISIBLE = /[\u200b-\u200f\ufeff\u00ad]/;
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…", bull: "•", middot: "·", times: "×", deg: "°", frac12: "½", cent: "¢", copy: "©", reg: "®", trade: "™" };
/** Codes such as &amp; and &#8217; as the characters they stand for; the blog would show the code itself. */
const plain = (text: string) => text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+\d*));/gi, (code, decimal, hex, name) => {
  const value = name ? NAMED[name] : String.fromCodePoint(decimal ? Number(decimal) : parseInt(hex, 16));
  if (value === undefined) throw new Error(`The blog cannot show this character code: ${code}`);
  return value;
});
/** The same article always gets the same keys, so two saves of it can be compared. */
const keyFor = (...parts: (string | number)[]) => createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 12);

/** This site's own addresses are stored as paths, like every other link in the blog. */
const siteLink = (href: string) => {
  if (!/^(https?:\/\/|\/(?!\/)|mailto:|tel:)/.test(href)) throw new Error(`Link address not allowed: ${href}`);
  const url = /^http/.test(href) ? new URL(href) : null;
  return url && /^(www\.)?marylandinsights\.com$/.test(url.hostname) ? url.pathname + url.search + url.hash : href;
};

const cannotShow = (t: Token) => new Error(`The blog cannot show this part of the article (${t.type}): ${t.raw.trim().slice(0, 80)}`);

function spans(tokens: Token[], path: string): Pick<Block, "children" | "markDefs"> {
  const children: Span[] = [], markDefs: LinkMark[] = [];
  const add = (text: string, marks: string[]) => {
    const last = children[children.length - 1];
    if (last && last.marks.join() === marks.join()) last.text += text;
    else children.push({ _type: "span", _key: keyFor(path, "span", children.length), marks, text });
  };
  const walk = (list: Token[], marks: string[]) => {
    for (const t of list as Tokens.Generic[]) {
      if (t.type === "strong" || t.type === "em") walk(t.tokens!, [...marks, t.type]);
      else if (t.type === "codespan") add(plain(t.text), [...marks, "code"]);
      else if (t.type === "br") add("\n", marks);
      else if (t.type === "escape") add(plain(t.text), marks);
      else if (t.type === "link") {
        const _key = keyFor(path, "link", markDefs.length);
        markDefs.push({ _type: "link", _key, href: siteLink(t.href) });
        walk(t.tokens!, [...marks, _key]);
      } else if (t.type === "text" && t.tokens) walk(t.tokens, marks);
      else if (t.type === "text") add(plain(t.text).replace(/\n/g, " "), marks);
      else throw cannotShow(t);
    }
  };
  walk(tokens, []);
  return { children, markDefs };
}

/** Words without their formatting. */
export const plainText = (tokens: Token[]) => spans(tokens, "").children.map((c) => c.text).join("");

const text = (value: string): Token => ({ type: "text", raw: value, text: value });
/**
 * The blog has no tables, so each row becomes one bullet with every cell and its column name:
 * "**Row**: Column: cell; Column: cell".
 */
const tableRows = (t: Tokens.Table) => t.rows.map((row) => row.flatMap((cell, i): Token[] => {
  if (i === 0) return [{ type: "strong", raw: cell.text, text: cell.text, tokens: cell.tokens }];
  const name = t.header[i].text.trim();
  return [text(i === 1 ? ": " : "; "), ...(name ? [...t.header[i].tokens, text(": ")] : []), ...cell.tokens];
}));

/** Markdown to the Portable Text the blog renders: headings 2 to 4, paragraphs, quotes and lists. */
export function toBody(markdown: string): Block[] {
  const blocks: Block[] = [];
  const push = (tokens: Token[], style: string, list: Pick<Block, "listItem" | "level"> = {}) => {
    const path = String(blocks.length);
    blocks.push({ _type: "block", _key: keyFor(path, "block"), style, ...list, ...spans(tokens, path) });
  };
  const pushList = (list: Tokens.List, level: number) => {
    let number = Number(list.start);
    for (const item of list.items) {
      const [first, ...rest] = item.tokens.filter((p) => p.type !== "space");
      if (item.task || !["text", "paragraph"].includes(first?.type) || rest.some((p) => p.type !== "list")) {
        throw new Error(`The blog cannot show this list item (checkbox or several paragraphs): ${item.raw.trim().slice(0, 80)}`);
      }
      const words = (first as Tokens.Paragraph).tokens;
      // The blog always counts from 1, so a list that goes on from an earlier one keeps its numbers as text.
      if (Number(list.start) > 1) push([text(`${number++}. `), ...words], "normal");
      else push(words, "normal", { listItem: list.ordered ? "number" : "bullet", level });
      for (const inner of rest) pushList(inner as Tokens.List, level + 1);
    }
  };
  for (const t of marked.lexer(markdown) as Tokens.Generic[]) {
    // A line across the page only separates sections, which the headings already do.
    if (t.type === "space" || t.type === "hr") continue;
    else if (t.type === "heading" && t.depth >= 2 && t.depth <= 4) push(t.tokens!, `h${t.depth}`);
    else if (t.type === "paragraph") push(t.tokens!, "normal");
    else if (t.type === "blockquote" && t.tokens!.every((p) => p.type === "paragraph" || p.type === "space")) {
      for (const p of t.tokens as Tokens.Paragraph[]) if (p.type === "paragraph") push(p.tokens, "blockquote");
    } else if (t.type === "list") pushList(t as Tokens.List, 1);
    else if (t.type === "table") for (const row of tableRows(t as Tokens.Table)) push(row, "normal", { listItem: "bullet", level: 1 });
    else throw cannotShow(t);
  }
  return blocks;
}

/** What a reader sees, one line per block. */
export const bodyText = (body: Block[]) => body.map((b) => b.children.map((c) => c.text).join("")).join("\n");

/** The problems with the parts the blog requires; empty when there are none. */
export function checkParts({ seoTitle, seoDescription, categories: wanted, faqs }: Parts, { categories, seoTitles }: { categories: Category[]; seoTitles: string[] }): string[] {
  const problems: string[] = [];
  const need = (ok: unknown, message: string) => { if (!ok) problems.push(message); };
  const whole = brandTitle(seoTitle, SITE_NAME).length;
  need(seoTitle.length >= SEO_TITLE_MIN, `seoTitle needs at least ${SEO_TITLE_MIN} characters.`);
  need(whole <= TITLE_LIMIT, `seoTitle is ${whole} characters with the site name added; the limit is ${TITLE_LIMIT}.`);
  need(!endsWithSiteName(seoTitle, SITE_NAME), "seoTitle must not end with the site name; the site adds it.");
  need(!seoTitles.includes(seoTitle), `Another page already uses the SEO title "${seoTitle}".`);
  need(seoDescription.length >= DESCRIPTION_RANGE[0] && seoDescription.length <= DESCRIPTION_RANGE[1], `The meta description is ${seoDescription.length} characters; it must be ${DESCRIPTION_RANGE.join(" to ")}.`);
  const known = categories.map((c) => c.title);
  need(wanted.length && new Set(wanted).size === wanted.length, "categories needs at least one, with no repeats.");
  for (const c of wanted) need(known.includes(c), `No blog category is called "${c}". There are: ${known.join(", ")}.`);
  need(faqs.length, "faqs needs at least one question and answer.");
  for (const f of faqs) need(f.question.trim() && f.answer.trim() && !INVISIBLE.test(f.question + f.answer), `FAQ is empty or has invisible characters: ${f.question}`);
  return problems;
}

export const categoryRefs = (titles: string[], categories: Category[]) => titles.map((title) => ({ _type: "reference", _key: keyFor("category", title), _ref: categories.find((c) => c.title === title)!._id }));
export const faqItems = (faqs: Faq[]) => faqs.map((f) => ({ _type: "faqItem", _key: keyFor("faq", f.question), question: f.question.trim(), answer: f.answer.trim() }));
/** A blog post's record holds its title and description and nothing else (REQUIRED_SEO). */
export const seoRecord = (postId: string, title: string, description: string) => ({
  _id: overrideId(postId), _type: "pageSeo",
  page: { _type: "reference", _ref: postId, _weak: true },
  ...Object.fromEntries(REQUIRED_SEO.blogPost.map((f) => [f, { title, description }[f as "title" | "description"]])),
});
/** Today in Maryland. */
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
