import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const state = vi.hoisted(() => ({ deps: null as any, background: [] as Promise<unknown>[] }));
vi.mock("../src/lib/aiSeoCrew/services", () => ({ services: () => state.deps }));
vi.mock("@vercel/functions", () => ({ waitUntil: (p: Promise<unknown>) => void state.background.push(p) }));

import { setServerAdapterForTests } from "../src/lib/analytics/server";
import { memoryServerAdapter } from "../src/lib/analytics/adapters/server-types";
import { observeApi } from "../src/lib/analytics/api-outcomes";
import { checkClaims, fillParts, readPost } from "../src/lib/aiSeoCrew/ai";
import { readDelivery, shapeOf, splitFaqs } from "../src/lib/aiSeoCrew/delivery";
import { bodyText, toBody } from "../src/lib/aiSeoCrew/mapping";
import { renderPortableText } from "../src/lib/sanity/portableText";
import { POST } from "../src/pages/api/ai-seo-crew";
import calls from "./fixtures/ai-seo-crew/calls.json";
import plumbing from "./fixtures/ai-seo-crew/plumbing.json";
import suspension from "./fixtures/ai-seo-crew/suspension.json";

const SECRET = "test-secret";
const article = {
  title: "More Calls for Roofers", slug: "more-calls-roofers", html: "<h2>Start</h2>",
  markdown: "# More Calls for Roofers\n\n![Cover](https://cdn.example.com/c.png)\n\n## Start\n\nAnswer the phone in 3 rings.\n\nFor the keyword here, skip it.\n\nAppeals take 60 minutes.",
  metaTitle: "More Calls for Roofers in Maryland, Explained in Full", metaDescription: "How a Maryland roofer gets more calls: fix the listing, ask for reviews and answer every call.",
  excerpt: "How to get more calls.", image: "https://cdn.example.com/c.png", tags: ["roofing"],
};
const body = (over: object = {}, top: object = {}) => ({ event: "article.published", sentAt: "2026-12-24T03:00:00Z", article: { ...article, ...over }, ...top });
const send = (payload: unknown, { secret = SECRET, header }: { secret?: string; header?: string } = {}) => {
  const raw = typeof payload === "string" ? payload : JSON.stringify(payload);
  const signature = header ?? `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
  return POST({ request: new Request("https://marylandinsights.com/api/ai-seo-crew", { method: "POST", headers: { "content-type": "application/json", "x-crew-signature": signature }, body: raw }) });
};

const good = {
  seoTitle: "More Calls for Maryland Roofers", seoDescription: "x".repeat(100), categories: ["Local SEO"],
  faqs: [{ question: "How fast should I answer?", answer: "Within 3 rings." }],
};
const page = { url: "https://help.example.com/appeals", title: "Appeals", text: "Attach evidence before you submit the appeal.", published: "2026-07-08" };

/** Holds documents the way Sanity does for the calls the webhook makes. */
function fakeSanity(docs: Record<string, any> = {}) {
  const apply = (staged: Record<string, any>, op: any) => {
    if (op.create) { if (staged[op.create._id]) throw Object.assign(new Error("exists"), { statusCode: 409 }); staged[op.create._id] = op.create; }
    if (op.ifNew) staged[op.ifNew._id] ??= op.ifNew;
    if (op.patch) {
      const doc = structuredClone(staged[op.patch]);
      if (!doc) throw new Error(`no ${op.patch}`);
      for (const [k, v] of Object.entries(op.missing ?? {})) {
        if (k === "image.alt") doc.image.alt ??= v; else doc[k] ??= v;
      }
      staged[op.patch] = { ...doc, ...op.set };
    }
  };
  const run = (ops: any[], dryRun = false) => { const staged = { ...docs }; for (const op of ops) apply(staged, op); if (!dryRun) Object.assign(docs, staged); return { transactionId: "t" }; };
  const patch = (id: string) => {
    const op: any = { patch: id };
    const p = { op, setIfMissing: (v: any) => { op.missing = v; return p; }, set: (v: any) => { op.set = v; return p; }, commit: async () => run([op]) };
    return p;
  };
  const uploads: Buffer[] = [];
  return {
    docs, uploads,
    fetch: vi.fn(async (query: string, params: any) => {
      if (query.includes('"categories": *')) return { categories: [{ _id: "blogCategory-local-seo", title: "Local SEO" }, { _id: "blogCategory-ai-search", title: "AI Search" }], seoTitles: Object.values(docs).filter((d) => d._type === "pageSeo").map((d) => d.title) };
      return Object.values(docs).filter((d) => d._type === "blogPost" && (d.slug.current === params.slug || d.title.toLowerCase() === params.title.toLowerCase())).map((d) => ({
        _id: d._id, slug: d.slug.current, firstKey: d.body?.[0]?._key,
        complete: !!(d.image?.asset && d.image.alt && d.categories?.length && d.faqs?.length && !d.reviewFlags?.some((f: any) => f._key === "unfinished") && docs[`seo-${d._id.replace("drafts.", "")}`]),
      }));
    }),
    create: vi.fn(async (doc: any) => run([{ create: doc }])),
    patch,
    transaction: () => {
      const ops: any[] = [];
      const t = {
        create: (d: any) => { ops.push({ create: d }); return t; }, createIfNotExists: (d: any) => { ops.push({ ifNew: d }); return t; },
        patch: (id: string, fn: any) => { ops.push(fn(patch(id)).op); return t; }, commit: async (o?: any) => run(ops, o?.dryRun),
      };
      return t;
    },
    assets: { upload: async (_: string, bytes: Buffer) => { uploads.push(bytes); return { _id: "image-abc-1200x630-png" }; } },
  };
}

let sanity: ReturnType<typeof fakeSanity>;
let analytics: ReturnType<typeof memoryServerAdapter>;
let picture: Buffer;
const draft = () => sanity.docs["drafts.blogPost-more-calls-roofers"];
const settle = async () => { while (state.background.length) await state.background.shift(); };

beforeEach(async () => {
  Object.assign(process.env, { AI_SEO_CREW_SECRET: SECRET, SANITY_WRITE_TOKEN: "t", KEENABLE_API_KEY: "k" });
  picture = await sharp({ create: { width: 1200, height: 630, channels: 3, background: "#b8102b" } }).png().toBuffer();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(picture))));
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  analytics = memoryServerAdapter();
  setServerAdapterForTests(analytics.adapter);
  sanity = fakeSanity();
  state.deps = {
    sanity, describe: vi.fn(async () => "A red card."), search: vi.fn(async () => [page]), report: vi.fn(),
    ask: vi.fn(async (instruction: string) => {
      if (instruction.includes('"seoTitle"')) return good;
      if (instruction.includes('"writing"')) return { writing: [{ sentence: "For the keyword here, skip it.", problem: "A note to the writer." }, { sentence: "Not in the post.", problem: "x" }], claims: [{ sentence: "Appeals take 60 minutes.", query: "appeal evidence" }] };
      return { wrong: [{ claim: 1, problem: "Evidence is attached before you submit.", source: page.url, quote: "Attach evidence before you submit" }, { claim: 1, problem: "Made up.", source: page.url, quote: "sixty days exactly" }], unconfirmed: [] };
    }),
  };
});
afterEach(() => { setServerAdapterForTests(undefined); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("AI SEO Crew webhook", () => {
  it("saves a signed article as a complete draft with its SEO record, and flags what to check", async () => {
    const res = await send(body());
    expect([res.status, await res.json()]).toEqual([200, { url: "https://marylandinsights.com/blog/more-calls-roofers", saved: "draft" }]);
    expect(draft().reviewFlags).toMatchObject([{ _key: "unfinished" }]);
    await settle();
    expect(draft()).toMatchObject({
      _type: "blogPost", title: article.title, description: article.excerpt, slug: { current: article.slug }, author: { _ref: "author-maryland-insights" },
      image: { asset: { _ref: "image-abc-1200x630-png" }, alt: "A red card." }, categories: [{ _ref: "blogCategory-local-seo" }], faqs: [{ question: "How fast should I answer?" }],
    });
    expect(draft().body.map((b: any) => b.children[0].text)).toEqual(["Start", "Answer the phone in 3 rings.", "For the keyword here, skip it.", "Appeals take 60 minutes."]);
    // Their title is over 40 characters, so the short one is used; their description fits and is kept.
    expect(sanity.docs["seo-blogPost-more-calls-roofers"]).toEqual({ _id: "seo-blogPost-more-calls-roofers", _type: "pageSeo", page: { _type: "reference", _ref: "blogPost-more-calls-roofers", _weak: true }, title: good.seoTitle, description: article.metaDescription });
    expect(draft().reviewFlags.map(({ _key, _type, ...f }: any) => f)).toEqual([
      { sentence: "For the keyword here, skip it.", problem: "A note to the writer." },
      { sentence: "Appeals take 60 minutes.", problem: "Evidence is attached before you submit.", source: page.url },
    ]);
    expect(Object.keys(sanity.docs).filter((id) => id.startsWith("blogPost-"))).toEqual([]);
    expect(state.deps.report).not.toHaveBeenCalled();
  });

  it("refuses a wrong, missing or altered signature before reading the body", async () => {
    for (const options of [{ secret: "other" }, { header: "" }, { header: "sha256=abc" }]) expect((await send(body(), options)).status).toBe(401);
    expect(sanity.fetch).not.toHaveBeenCalled();
  });

  it("answers 503 until every key is set", async () => {
    delete process.env.AI_SEO_CREW_SECRET;
    expect((await send(body())).status).toBe(503);
  });

  it.each([["at the top", body({}, { test: true })], ["in the article", body({ test: true })]])("stores nothing for their test article (test: true %s)", async (_, payload) => {
    const res = await send(payload);
    expect([res.status, await res.json()]).toEqual([200, { url: "https://marylandinsights.com/blog", saved: "test" }]);
    await settle();
    expect(sanity.docs).toEqual({});
    expect(sanity.uploads).toEqual([]);
    expect(state.deps.report).not.toHaveBeenCalled();
  });

  it("never overwrites: a repeat, and a post a person has edited or already published, stay as they are", async () => {
    await send(body()); await settle();
    draft().title = "More calls for roofers"; draft().body[1].children[0].text = "Edited.";
    const before = structuredClone(sanity.docs);
    expect(await (await send(body({ slug: "another-slug" }))).json()).toEqual({ url: "https://marylandinsights.com/blog/more-calls-roofers", saved: "unchanged" });
    await send(body()); await settle();
    expect(sanity.docs).toEqual(before);
    const live = { _id: "blogPost-more-calls-roofers", _type: "blogPost", title: "x", slug: { current: article.slug } };
    sanity = state.deps.sanity = fakeSanity({ [live._id]: live });
    await send(body()); await settle();
    expect(sanity.docs).toEqual({ [live._id]: live });
  });

  it("keeps the article when a later step fails, says so on the post, and finishes it when it is sent again", async () => {
    const { ask } = state.deps;
    state.deps.ask = vi.fn(async () => { throw new Error("429"); });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })));
    expect((await send(body())).status).toBe(200);
    await settle();
    expect(draft().body).toHaveLength(4);
    expect(draft().reviewFlags.map((f: any) => f.problem)).toEqual(expect.arrayContaining([expect.stringMatching(/cover.*404/i), expect.stringMatching(/FAQs.*429/), expect.stringMatching(/writing check.*429/)]));
    expect(state.deps.report).toHaveBeenCalledTimes(3);
    state.deps.ask = ask;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(picture))));
    await send(body()); await settle();
    expect(draft().image.alt).toBe("A red card.");
    expect(draft().reviewFlags).toHaveLength(2);
  });

  it.each([
    ["no article", { event: "x" }, /"article" object/], ["not JSON", "nope", /not JSON/], ["title of the wrong type", body({ title: { en: "x" } }), /article\.title should be text, not {en: string}/],
    ["no markdown", body({ markdown: "" }), /markdown is missing/], ["bad slug", body({ slug: "../x" }), /slug/], ["slug too long for Sanity", body({ slug: "a".repeat(113) }), /slug/], ["script in an FAQ answer", body({ markdown: "Hi.\n\n## FAQ\n\n### Why?\n\n<script>x</script>" }), /cannot show/], ["tags as text", body({ tags: "a,b" }), /tags should be a list/],
    ["FAQs in a form we do not know", body({ faq: [{ q: "Why?", a: "Because." }] }), /article\.faq .* not \[{q: string, a: string}\]/], ["an FAQ without an answer", body({ faq: [{ question: "Why?", answer: " " }] }), /article\.faq/], ["script in their FAQ field", body({ faq: [{ question: "Why?", answer: "<script>x</script>" }] }), /cannot show/],
    ["odd image", body({ image: { id: 4 } }), /image should be an https address, not {id: number}/], ["a picture in the text", body({ markdown: "Hi.\n\n![x](https://e.com/x.png)" }), /cannot show/],
    ["a takedown", body({}, { event: "article.deleted" }), /only adds posts/],
  ])("answers 422 with the reason and reports it: %s", async (_, payload, message) => {
    const res = await send(payload);
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(message);
    expect(analytics.calls.filter((c) => c.method === "captureException")).toHaveLength(1);
    expect(sanity.docs).toEqual({});
  });

  it("fails, and is reported once, when Sanity cannot be reached", async () => {
    sanity.create.mockRejectedValue(new Error("down"));
    const request = new Request("https://marylandinsights.com/api/ai-seo-crew", { method: "POST" });
    await expect(observeApi(request, "/api/ai-seo-crew", () => send(body()))).rejects.toThrow("down");
    expect(analytics.calls.filter((c) => c.method === "captureException")).toHaveLength(1);
  });

  it("is not counted as a tool", async () => {
    await observeApi(new Request("https://marylandinsights.com/api/ai-seo-crew", { method: "POST" }), "/api/ai-seo-crew", async () => new Response("{}"));
    expect(analytics.calls).toEqual([]);
  });
});

describe("reading a delivery", () => {
  it("moves an FAQ section into questions, and leaves it alone when it is anything else", () => {
    expect(splitFaqs("## A\n\nText.\n\n## Frequently Asked Questions\n\n### Why [this](/z) &amp; that?\n\nBecause [x](/y).\n\n- one\n\n### How?\n\nLike so.\n\n## End\n\nBye.")).toEqual({
      markdown: "## A\n\nText.\n\n## End\n\nBye.", faqs: [{ question: "Why this & that?", answer: "Because [x](/y).\n\n- one" }, { question: "How?", answer: "Like so." }],
    });
    const loose = "## FAQ\n\nAsk us anything.\n\n### Why?\n\nBecause.";
    expect(splitFaqs(loose)).toEqual({ markdown: loose, faqs: [] });
  });
  it("takes the questions from their faq field and from the text, each once", () => {
    const markdown = "Hi.\n\n## FAQ\n\n### Why?\n\nBecause.\n\n### How?\n\nLike so.";
    const { faqs } = readDelivery(body({ markdown, faq: [{ question: "Why?", answer: "Because." }, { question: " When? ", answer: "Now." }] }));
    expect(faqs).toEqual([{ question: "Why?", answer: "Because." }, { question: "How?", answer: "Like so." }, { question: "When?", answer: "Now." }]);
  });
  it("reads their test article in the form it really arrived in", () => {
    expect(readDelivery(body({ markdown: "Hi.", faq: [], keyword: "roofing", image: null, date: "2026-12-25", mode: "publish" }, { event: "test", test: true }))).toMatchObject({ test: true, cover: null, faqs: [], tags: ["roofing"] });
  });
  it("describes a shape without its values", () => expect(shapeOf(body({ image: { url: "https://secret" } }))).not.toContain("secret"));
  it("takes a cover as an address or an object with one", () => {
    expect(readDelivery(body()).cover).toEqual({ url: article.image });
    expect(readDelivery(body({ image: { url: article.image, alt: "Alt" } })).cover).toEqual({ url: article.image, alt: "Alt" });
    expect(readDelivery(body({ image: null, markdown: "Hi." })).cover).toBeNull();
  });
});

describe("the AI's answers are checked", () => {
  const context = { categories: [{ _id: "c", title: "Local SEO" }], seoTitles: [] };
  it("asks again with the reasons, then gives up", async () => {
    const d = readDelivery(body());
    const ask = vi.fn().mockResolvedValueOnce({ ...good, seoTitle: "x".repeat(41), faqs: [{ question: "Q?", answer: "In 45 days." }] }).mockResolvedValueOnce(good);
    expect(await fillParts(ask, d, context)).toMatchObject({ seoTitle: good.seoTitle });
    expect(ask.mock.calls[1][1].problems).toMatch(/limit is 60.*numbers the article does not: 45/);
    await expect(fillParts(vi.fn(async () => ({})), d, context)).rejects.toThrow(/refused 3 times/);
    const html = vi.fn(async () => ({ ...good, faqs: [{ question: "Q?", answer: "<script>x</script>" }] }));
    await expect(fillParts(html, d, context)).rejects.toThrow(/cannot show/);
  });
  it("flags a figure that no page states, and only then", async () => {
    const claims = [{ sentence: "Submit it within 60 minutes.", query: "a" }, { sentence: "Reviews take 5 days.", query: "b" }];
    const ask = async () => ({ wrong: [], unconfirmed: [1, 2, 9] });
    const search = async () => [{ url: "https://e.com", title: "Reviews", text: "Up to 5 days." }];
    expect(await checkClaims(ask, search, claims, "2026-12-24")).toEqual([{ sentence: claims[0].sentence, problem: expect.stringContaining("60") }]);
  });
  it("keeps what the fact check found out of the questions", async () => {
    const ask = vi.fn(async (_instruction: string, _params: Record<string, string>) => good);
    await fillParts(ask, readDelivery(body()), context, [{ sentence: "Appeals take 60 minutes.", problem: "Outdated." }]);
    expect(ask.mock.calls[0][1].avoid).toContain("Appeals take 60 minutes.");
  });
  it("fails, rather than reporting a clean post, when a check is not in the expected form", async () => {
    const claim = [{ sentence: "t", query: "q" }];
    await expect(readPost(async () => ({}), { title: "t", text: "t" })).rejects.toThrow(/expected form/);
    await expect(checkClaims(async () => ({}), async () => [], claim, "2026-12-24")).rejects.toThrow(/expected form/);
  });
});

describe("the text the blog shows", () => {
  it("maps every kind of text", () => {
    const body = toBody('## Q&A "now"\n\nOne **bold *both*** and `code`.\n\n---\n\n### Steps\n\n1. **First**\n2. Second\n\n- [Ours](https://marylandinsights.com/services/local-seo) and [theirs](https://example.com/x)\n  - under\n\n> Quote.');
    expect(renderPortableText(body)).toBe(
      '<h2 id="qa-now">Q&amp;A &quot;now&quot;</h2><p>One <strong>bold <em>both</em></strong> and <code>code</code>.</p><h3>Steps</h3>' +
      '<ol><li><strong>First</strong></li><li>Second</li></ol>' +
      '<ul><li><a href="/services/local-seo">Ours</a> and <a href="https://example.com/x" target="_blank" rel="noopener noreferrer">theirs</a><ul><li>under</li></ul></li></ul><blockquote>Quote.</blockquote>',
    );
    const keys = body.flatMap((b) => [b._key, ...b.children.map((c) => c._key), ...b.markDefs.map((d) => d._key)]);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("shows characters, not their codes, and stops on a code it does not know", () => {
    expect(bodyText(toBody("It&rsquo;s&nbsp;A&#8212;B &#x2019; &amp;lt;"))).toBe("It’s A—B ’ &lt;");
    expect(() => toBody("&zwj;")).toThrow(/character code/);
  });

  it("keeps the numbers of a list that goes on from an earlier one", () => {
    expect(renderPortableText(toBody("1. One\n\nThen:\n\n2. Two\n3. Three"))).toBe("<ol><li>One</li></ol><p>Then:</p><p>2. Two</p><p>3. Three</p>");
  });

  it("keeps every cell of a table with its column name", () => {
    expect(renderPortableText(toBody("| Plan | Cost | Who |\n|---|---|---|\n| Basic | $5 | **You** |\n| Pro | $9 | [Us](/about) |"))).toBe(
      '<ul><li><strong>Basic</strong>: Cost: $5; Who: <strong>You</strong></li><li><strong>Pro</strong>: Cost: $9; Who: <a href="/about">Us</a></li></ul>',
    );
  });

  it.each([["an image", "![x](https://example.com/x.png)"], ["raw HTML", "<div>x</div>"], ["a checkbox list", "- [ ] a"], ["a second page title", "# Title"], ["an unsafe link", "[x](javascript:alert)"]])(
    "stops on %s instead of dropping it", (_, markdown) => expect(() => toBody(markdown)).toThrow());

  it.each([["calls", calls], ["suspension", suspension], ["plumbing", plumbing]])("loses no word of a real article: %s", (_, payload) => {
    const shown = bodyText(readDelivery(payload).body).replace(/\s+/g, " ");
    const written = payload.article.markdown.replace(/\]\([^)]*\)/g, "").replace(/\[|\*\*/g, "").replace(/^(#+|-|>|\d+\.) /gm, "").replace(/\s+/g, " ").trim();
    expect(shown).toBe(written);
  });
});
