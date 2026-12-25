import { createHmac, timingSafeEqual } from "node:crypto";
import { marked } from "marked";
import { type Block, type Faq, SLUG, plainText, toBody } from "./mapping";

export type Cover = { url: string; alt?: string };
/** One delivery, checked and mapped. `test` is AI SEO Crew's own sample article. */
export type Delivery = {
  event: string; test: boolean;
  title: string; slug: string; summary: string; metaTitle: string; metaDescription: string;
  tags: string[]; cover: Cover | null; body: Block[]; faqs: Faq[];
};

/** Wrong shape or content the blog cannot hold. The message lists every problem and is sent back to the sender. */
export class DeliveryError extends Error {}

/** `header` is X-Crew-Signature: "sha256=" and the hex HMAC-SHA256 of the raw body. */
export function signed(raw: Uint8Array, header: string | null, secret: string): boolean {
  const given = /^sha256=([0-9a-f]{64})$/i.exec(header?.trim() ?? "")?.[1];
  if (!given) return false;
  return timingSafeEqual(createHmac("sha256", secret).update(raw).digest(), Buffer.from(given, "hex"));
}

/** Names and types only, never values: enough to see what the sender's format is. */
export function shapeOf(value: unknown): string {
  if (Array.isArray(value)) return `[${value.length ? shapeOf(value[0]) : ""}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).map(([k, v]) => `${k}: ${shapeOf(v)}`).join(", ")}}`;
  return value === null ? "null" : typeof value;
}

/** Sanity allows 128 characters in an id, and "drafts.blogPost-" takes 16. */
const SLUG_MAX = 112;
const FAQ_HEADING = /^(?:faqs?|frequently asked questions|common questions)\b/i;
/**
 * The blog keeps questions in their own field, shown at the end of the post. Moves an FAQ section
 * there when every part of it is a question heading with an answer; otherwise it stays in the text.
 */
export function splitFaqs(markdown: string): { markdown: string; faqs: Faq[] } {
  const tokens = marked.lexer(markdown);
  const start = tokens.findIndex((t) => t.type === "heading" && FAQ_HEADING.test(t.text));
  if (start < 0) return { markdown, faqs: [] };
  const depth = (tokens[start] as any).depth;
  let end = tokens.findIndex((t, i) => i > start && t.type === "heading" && t.depth <= depth);
  if (end < 0) end = tokens.length;
  const faqs: Faq[] = [];
  for (const t of tokens.slice(start + 1, end)) {
    if (t.type === "space" || t.type === "hr") continue;
    if (t.type === "heading") faqs.push({ question: plainText(t.tokens!).trim(), answer: "" });
    else if (!faqs.length) return { markdown, faqs: [] };
    else {
      const last = faqs[faqs.length - 1];
      last.answer += (last.answer && "\n\n") + t.raw.trim();
    }
  }
  if (!faqs.length || faqs.some((f) => !f.answer)) return { markdown, faqs: [] };
  const raw = (list: typeof tokens) => list.map((t) => t.raw).join("");
  return { markdown: raw(tokens.slice(0, start) as any) + raw(tokens.slice(end) as any), faqs };
}

/** The post page already shows the title and the cover, so a copy of either at the top is left out. */
function withoutRepeats(markdown: string, title: string, cover: Cover | null): string {
  const same = (a: string, b: string) => a.replace(/\W+/g, "").toLowerCase() === b.replace(/\W+/g, "").toLowerCase();
  const tokens = marked.lexer(markdown);
  let i = 0;
  for (; i < tokens.length; i++) {
    const t = tokens[i] as any;
    const image = t.type === "paragraph" && t.tokens.length === 1 && t.tokens[0].type === "image" ? t.tokens[0].href : null;
    if (t.type === "space" || (t.type === "heading" && t.depth === 1 && same(t.text, title)) || (image && image === cover?.url)) continue;
    break;
  }
  return tokens.slice(i).map((t) => t.raw).join("");
}

/** Reads the JSON body, or throws a DeliveryError listing everything wrong with it. */
export function readDelivery(payload: any): Delivery {
  const problems: string[] = [];
  const article = payload?.article;
  if (!article || typeof article !== "object" || Array.isArray(article)) throw new DeliveryError(`Expected an "article" object. Received ${shapeOf(payload)}`);
  const string = (name: string, required = false): string => {
    const value = article[name] ?? "";
    if (typeof value !== "string") problems.push(`article.${name} should be text, not ${shapeOf(value)}.`);
    else if (required && !value.trim()) problems.push(`article.${name} is missing.`);
    else return value.trim();
    return "";
  };
  const title = string("title", true), slug = string("slug", true), text = string("markdown", true);
  const metaTitle = string("metaTitle"), metaDescription = string("metaDescription"), excerpt = string("excerpt");
  if (slug && (!SLUG.test(slug) || slug.length > SLUG_MAX)) problems.push(`article.slug should be lowercase words joined by hyphens, ${SLUG_MAX} characters at most.`);
  if (!excerpt && !metaDescription) problems.push("article.excerpt and article.metaDescription are both missing; the post needs a summary.");

  const event = typeof payload.event === "string" ? payload.event : "";
  if (!event) problems.push("event is missing.");
  // This address only adds posts. Taking one down is done by a person, in the Studio.
  if (/delet|remov|unpublish|archiv/i.test(event)) problems.push(`"${event}" is not supported: this address only adds posts.`);

  const tags = article.tags ?? [];
  if (!Array.isArray(tags) || tags.some((t: unknown) => typeof t !== "string")) problems.push(`article.tags should be a list of text, not ${shapeOf(tags)}.`);

  let cover: Cover | null = null;
  const image = article.image || null;
  if (image) {
    const url = typeof image === "string" ? image : image.url ?? image.src;
    if (typeof url === "string" && /^https:\/\//.test(url)) cover = { url, ...(typeof image.alt === "string" && image.alt.trim() && { alt: image.alt.trim() }) };
    else problems.push(`article.image should be an https address, not ${shapeOf(image)}.`);
  }

  // Their instructions do not mention this field and their test sends it empty, so any other form is refused by name, never dropped.
  const theirs: Faq[] = [], given = article.faq ?? [];
  if (Array.isArray(given) && given.every((f) => typeof f?.question === "string" && f.question.trim() && typeof f.answer === "string" && f.answer.trim())) {
    for (const f of given) theirs.push({ question: f.question.trim(), answer: f.answer.trim() });
  } else problems.push(`article.faq should be a list of {question, answer} with text in both, not ${shapeOf(given)}.`);

  let body: Block[] = [], faqs: Faq[] = [];
  try {
    const split = splitFaqs(withoutRepeats(text.replace(/\r\n/g, "\n"), title, cover));
    body = toBody(split.markdown);
    // The same question can be in both places; it is kept once.
    const key = (f: Faq) => f.question.replace(/\W+/g, "").toLowerCase();
    faqs = [...new Map([...split.faqs, ...theirs].map((f) => [key(f), f])).values()];
    // Answers are stored as Markdown, so they must pass the same rules as the text.
    for (const f of faqs) toBody(f.answer);
  } catch (error) { problems.push((error as Error).message); }
  if (text && !body.length && !problems.length) problems.push("The article has no text.");
  if (problems.length) throw new DeliveryError(problems.join("\n"));
  return { event, test: payload.test === true || article.test === true, title, slug, summary: excerpt || metaDescription, metaTitle, metaDescription, tags, cover, body, faqs };
}
