// Turns one AI SEO Crew article into a blog post and its SEO record. Pure: nothing here talks to
// Sanity. The field rules are the Studio's (maryland-insights-cms, blogPost.ts and pageSeo.ts).
// Anything the blog cannot hold or show stops the import with a message; nothing is dropped quietly.
import { createHash } from "node:crypto";
import { marked } from "marked";
import { REQUIRED_SEO, TITLE_LIMIT, brandTitle, endsWithSiteName, overrideId } from "../../src/lib/seo/contract.mjs";

const SITE = "https://marylandinsights.com";
export const AUTHOR = "author-maryland-insights";
/** The Studio's own limits for a post's SEO record. */
const SEO_TITLE_MIN = 10;
const SEO_DESCRIPTION = [70, 160];
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const plain = (text) => text.replace(/&(?:amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m]);
/** The same article always gets the same keys, so a second import can be compared with the first. */
const keyFor = (...parts) => createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 12);

/** Splits the connector's get_article text into its parts. */
export function parseArticle(text) {
  const lines = text.replace(/\r\n/g, "\n").trim().split("\n");
  const meta = lines[2]?.match(/^Meta description: (.+)$/);
  if (!lines[0] || !/^Site: /.test(lines[1] ?? "") || !meta) {
    throw new Error("This is not the text get_article returns: expected the title, a Site line and a Meta description line.");
  }
  const rest = lines.slice(3).join("\n").trim();
  // The connector lists the article's sources after the body, as "- Name: https://...".
  const [, body, list] = rest.match(/^([\s\S]*?)(?:\n+Sources:\n((?:- .+: https?:\/\/\S+(?:\n|$))+))?$/);
  const sources = (list ?? "").split("\n").filter(Boolean).map((l) => l.match(/(https?:\/\/\S+)$/)[1]);
  return { title: lines[0].trim(), description: meta[1].trim(), markdown: body.trim(), sources };
}

/** This site's own addresses are stored as paths, like every other link in the blog. */
const siteLink = (href) => {
  if (!/^(https:\/\/|\/(?!\/)|mailto:|tel:)/.test(href)) throw new Error(`Link address not allowed: ${href}`);
  const url = href.startsWith("/") ? null : new URL(href);
  return url && /^(www\.)?marylandinsights\.com$/.test(url.hostname) ? url.pathname + url.search + url.hash : href;
};

function spans(tokens, path) {
  const children = [], markDefs = [];
  const add = (text, marks) => {
    const last = children.at(-1);
    if (last && last.marks.join() === marks.join()) last.text += text;
    else children.push({ _type: "span", _key: keyFor(path, "span", children.length), marks, text });
  };
  const walk = (list, marks) => {
    for (const t of list) {
      if (t.type === "strong" || t.type === "em") walk(t.tokens, [...marks, t.type]);
      else if (t.type === "codespan") add(plain(t.text), [...marks, "code"]);
      else if (t.type === "br") add("\n", marks);
      else if (t.type === "escape") add(plain(t.text), marks);
      else if (t.type === "link") {
        const _key = keyFor(path, "link", markDefs.length);
        markDefs.push({ _type: "link", _key, href: siteLink(t.href) });
        walk(t.tokens, [...marks, _key]);
      } else if (t.type === "text" && t.tokens) walk(t.tokens, marks);
      else if (t.type === "text") add(plain(t.text).replace(/\n/g, " "), marks);
      else throw new Error(`The blog cannot show this part of the article (${t.type}): ${t.raw.trim().slice(0, 80)}`);
    }
  };
  walk(tokens, []);
  return { children, markDefs };
}

/** Markdown to the Portable Text the blog renders: headings 2 to 4, paragraphs, quotes and flat lists. */
export function toBody(markdown) {
  const blocks = [];
  const push = (tokens, style, list = {}) => {
    const path = String(blocks.length);
    blocks.push({ _type: "block", _key: keyFor(path, "block"), style, ...list, ...spans(tokens, path) });
  };
  for (const t of marked.lexer(markdown)) {
    if (t.type === "space") continue;
    else if (t.type === "heading" && t.depth >= 2 && t.depth <= 4) push(t.tokens, `h${t.depth}`);
    else if (t.type === "paragraph") push(t.tokens, "normal");
    else if (t.type === "blockquote" && t.tokens.every((p) => p.type === "paragraph" || p.type === "space")) {
      for (const p of t.tokens) if (p.type === "paragraph") push(p.tokens, "blockquote");
    } else if (t.type === "list") {
      for (const item of t.items) {
        const parts = item.tokens.filter((p) => p.type !== "space");
        if (item.task || parts.length !== 1 || !["text", "paragraph"].includes(parts[0].type)) {
          throw new Error(`The blog cannot show this list item (nested, checkbox or several paragraphs): ${item.raw.trim().slice(0, 80)}`);
        }
        push(parts[0].tokens, "normal", { listItem: t.ordered ? "number" : "bullet", level: 1 });
      }
    } else throw new Error(`The blog cannot show this part of the article (${t.type}): ${t.raw.trim().slice(0, 80)}`);
  }
  return blocks;
}

const INVISIBLE = /[\u200b-\u200f\ufeff\u00ad]/;

/**
 * @param {string} text what get_article returned
 * @param {{slug: string, seoTitle: string, categories: string[], imageAlt: string, faqs: {question: string, answer: string}[]}} extra
 *   what the blog requires and an AI SEO Crew article does not include
 * @param {{categories: {_id: string, title: string}[], seoTitles: string[], today: string, imageRef: string}} context
 * @returns {{post: object, seo: object}} throws one error listing every problem found
 */
export function toDocuments(text, extra, { categories, seoTitles, today, imageRef }) {
  const { title, description, markdown, sources } = parseArticle(text);
  const problems = [];
  const need = (ok, message) => { if (!ok) problems.push(message); };

  let body = [];
  try { body = toBody(markdown); } catch (error) { problems.push(error.message); }
  const hrefs = new Set(body.flatMap((b) => b.markDefs.map((d) => d.href)));
  for (const source of sources) need(hrefs.has(siteLink(source)), `Source is not linked in the article text: ${source}`);
  need(body.length, "The article has no text.");

  need(SLUG.test(extra.slug ?? ""), "slug must be lowercase words joined by hyphens.");
  const seoTitle = (extra.seoTitle ?? "").trim();
  const whole = brandTitle(seoTitle, "Maryland Insights").length;
  need(seoTitle.length >= SEO_TITLE_MIN, `seoTitle needs at least ${SEO_TITLE_MIN} characters.`);
  need(whole <= TITLE_LIMIT, `seoTitle is ${whole} characters with the site name added; the limit is ${TITLE_LIMIT}.`);
  need(!endsWithSiteName(seoTitle, "Maryland Insights"), "seoTitle must not end with the site name; the site adds it.");
  need(!seoTitles.includes(seoTitle), `Another page already uses the SEO title "${seoTitle}".`);
  need(description.length >= SEO_DESCRIPTION[0] && description.length <= SEO_DESCRIPTION[1], `The meta description is ${description.length} characters; it must be ${SEO_DESCRIPTION.join(" to ")}.`);

  const wanted = extra.categories ?? [];
  const known = new Map(categories.map((c) => [c.title, c._id]));
  need(wanted.length && new Set(wanted).size === wanted.length, "categories needs at least one, with no repeats.");
  for (const c of wanted) need(known.has(c), `No blog category is called "${c}". There are: ${[...known.keys()].join(", ")}.`);
  need(extra.imageAlt?.trim(), "imageAlt is required: say what the cover shows.");
  need(imageRef, "The post needs a cover image.");
  const faqs = extra.faqs ?? [];
  need(faqs.length, "faqs needs at least one question and answer.");
  for (const f of faqs) need(f.question?.trim() && f.answer?.trim() && !INVISIBLE.test(f.question + f.answer), `FAQ is empty or has invisible characters: ${f.question ?? ""}`);
  if (problems.length) throw new Error(`Not importable:\n- ${problems.join("\n- ")}`);

  const _id = `blogPost-${extra.slug}`;
  return {
    post: {
      _id, _type: "blogPost", title, description,
      slug: { _type: "slug", current: extra.slug },
      datePublished: today, dateModified: today,
      image: { _type: "image", alt: extra.imageAlt.trim(), asset: { _type: "reference", _ref: imageRef } },
      author: { _type: "reference", _ref: AUTHOR },
      categories: wanted.map((c) => ({ _type: "reference", _key: keyFor("category", c), _ref: known.get(c) })),
      body,
      faqs: faqs.map((f) => ({ _type: "faqItem", _key: keyFor("faq", f.question), question: f.question.trim(), answer: f.answer.trim() })),
    },
    // A blog post's record holds its title and description and nothing else (REQUIRED_SEO).
    seo: {
      _id: overrideId(_id), _type: "pageSeo",
      page: { _type: "reference", _ref: _id, _weak: true },
      ...Object.fromEntries(REQUIRED_SEO.blogPost.map((f) => [f, { title: seoTitle, description }[f]])),
    },
  };
}
