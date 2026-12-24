import { describe, expect, it } from "vitest";
import { renderPortableText } from "../src/lib/sanity/portableText";
import { parseArticle, toBody, toDocuments } from "../scripts/ai-seo-crew/article.mjs";

const description = "How a Maryland roofer gets more calls: fix the listing, ask for reviews, count every call and answer it.";
const article = (body: string, sources = "") =>
  `More Calls for Roofers\nSite: marylandinsights.com. Status: written, waiting to be published. Target search: "roofer calls".\nMeta description: ${description}\n\n${body}${sources && `\n\nSources:\n${sources}`}`;
const extra = {
  slug: "more-calls-roofers", seoTitle: "More Calls for Maryland Roofers", categories: ["Local SEO"], imageAlt: "A phone ringing.",
  faqs: [{ question: "How?", answer: "Answer the phone." }],
};
const context = {
  categories: [{ _id: "blogCategory-local-seo", title: "Local SEO" }, { _id: "blogCategory-ai-search", title: "AI Search" }],
  seoTitles: ["Taken by Another Page"], today: "2026-12-23", imageRef: "image-abc-1740x1320-webp",
};
const build = (text = article("Hello."), more = {}) => toDocuments(text, { ...extra, ...more }, context) as { post: any; seo: any };

describe("AI SEO Crew import", () => {
  it("reads the parts of an article and keeps the source list out of the body", () => {
    const parts = parseArticle(article("Hi [Google](https://support.google.com/a).", "- Google Help - Fix it: https://support.google.com/a"));
    expect(parts).toEqual({ title: "More Calls for Roofers", description, markdown: "Hi [Google](https://support.google.com/a).", sources: ["https://support.google.com/a"] });
    expect(() => parseArticle("Something else\nentirely")).toThrow(/not the text get_article returns/);
  });

  it("maps every kind of text the blog shows", () => {
    const body = toBody('## Q&A "now"\n\nOne **bold *both*** and `code`.\n\n### Steps\n\n1. **First**\n2. Second\n\n- [Ours](https://marylandinsights.com/services/local-seo) and [theirs](https://example.com/x)\n\n> Quote.');
    expect(renderPortableText(body)).toBe(
      '<h2 id="qa-now">Q&amp;A &quot;now&quot;</h2><p>One <strong>bold <em>both</em></strong> and <code>code</code>.</p><h3>Steps</h3>' +
      '<ol><li><strong>First</strong></li><li>Second</li></ol>' +
      '<ul><li><a href="/services/local-seo">Ours</a> and <a href="https://example.com/x" target="_blank" rel="noopener noreferrer">theirs</a></li></ul><blockquote>Quote.</blockquote>',
    );
    const keys = body.flatMap((b: any) => [b._key, ...b.children.map((c: any) => c._key), ...b.markDefs.map((d: any) => d._key)]);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it.each([
    ["a table", "| a | b |\n|---|---|\n| 1 | 2 |"], ["an image", "![x](https://example.com/x.png)"], ["raw HTML", "<div>x</div>"],
    ["a nested list", "- a\n  - b"], ["a second page title", "# Title"], ["an unsafe link", "[x](javascript:alert)"],
  ])("stops on %s instead of dropping it", (_, markdown) => {
    expect(() => toBody(markdown)).toThrow();
  });

  it("builds the post and its SEO record with the fields the Studio requires", () => {
    const { post, seo } = build();
    for (const field of ["title", "description", "slug", "datePublished", "dateModified", "image", "author", "categories", "body", "faqs"]) expect(post[field], field).toBeTruthy();
    expect(post).toMatchObject({ _id: "blogPost-more-calls-roofers", _type: "blogPost", slug: { current: extra.slug }, author: { _ref: "author-maryland-insights" }, image: { alt: "A phone ringing.", asset: { _ref: context.imageRef } } });
    expect(post.categories).toMatchObject([{ _type: "reference", _ref: "blogCategory-local-seo" }]);
    expect(seo).toEqual({ _id: "seo-blogPost-more-calls-roofers", _type: "pageSeo", page: { _type: "reference", _ref: post._id, _weak: true }, title: extra.seoTitle, description });
  });

  it("gives the same documents for the same article", () => expect(build()).toEqual(build()));

  it.each([
    ["SEO title too long", { seoTitle: "How to Get More Calls for a Roofing Business in Maryland" }, /limit is 60/],
    ["SEO title already used", { seoTitle: "Taken by Another Page" }, /already uses/],
    ["unknown category", { categories: ["Roofing"] }, /No blog category/], ["no category", { categories: [] }, /at least one/],
    ["no FAQs", { faqs: [] }, /at least one question/], ["no alt text", { imageAlt: " " }, /imageAlt/], ["bad slug", { slug: "More Calls" }, /slug/],
  ])("refuses: %s", (_, more, message) => {
    expect(() => build(undefined, more)).toThrow(message);
  });

  it("refuses a source the article never links to", () => {
    expect(() => build(article("Hello.", "- Google: https://support.google.com/a"))).toThrow(/Source is not linked/);
  });
});
