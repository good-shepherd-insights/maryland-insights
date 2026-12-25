import { randomUUID } from "node:crypto";
import type { SanityClient } from "@sanity/client";
import sharp from "sharp";
import { type Ask, type Flag, type Search, checkClaims, fillParts, readPost } from "./ai";
import type { Cover, Delivery } from "./delivery";
import { AUTHOR, SITE, bodyText, categoryRefs, faqItems, seoRecord, today } from "./mapping";

export type Deps = {
  sanity: SanityClient;
  ask: Ask;
  search: Search;
  /** What the picture shows, in words, for a post already saved with its cover. */
  describe: (postId: string) => Promise<string>;
  report: (error: unknown, step: string) => void;
};

const FORMATS = { jpeg: "jpg", png: "png", webp: "webp" } as const;
/** The post page shows the cover at 900 by 500. */
const MIN = { width: 900, height: 500 };
const MAX_BYTES = 20_000_000;

export async function loadCover(cover: Cover): Promise<{ bytes: Buffer; ext: string }> {
  const res = await fetch(cover.url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`The cover's address answered ${res.status}.`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error("The cover is over 20 MB.");
  const { format, width = 0, height = 0 } = await sharp(bytes).metadata().catch(() => { throw new Error("The cover is not a picture."); });
  const ext = FORMATS[format as keyof typeof FORMATS];
  if (!ext) throw new Error(`The cover is ${format}; it must be JPEG, PNG or WebP.`);
  if (width < MIN.width || height < MIN.height) throw new Error(`The cover is ${width}x${height}; the blog shows it at ${MIN.width}x${MIN.height}.`);
  return { bytes, ext };
}

const FIND = `*[_type == "blogPost" && (slug.current == $slug || lower(title) == lower($title))] | order(_id asc){
  _id, "slug": slug.current, "firstKey": body[0]._key,
  "complete": defined(image.asset) && defined(image.alt) && count(categories) > 0 && count(faqs) > 0 && !("unfinished" in coalesce(reviewFlags[]._key, []))
    && defined(*[_id == "seo-" + string::split(^._id, "drafts.")[-1]][0]._id)
}`;
type Found = { _id: string; slug: string; firstKey?: string; complete: boolean };

const CONTEXT = `{
  "categories": *[_type == "blogCategory" && !(_id in path("drafts.**"))]{_id, title},
  "seoTitles": *[_type == "pageSeo" && !(_id in [$id, "drafts." + $id])].title
}`;

/** Replaced when the checks end. If they never do, it stays, and the Studio will not publish the post. */
const UNFINISHED = { _type: "reviewFlag", _key: "unfinished", problem: "The automatic checks have not finished. If this is still here after ten minutes, read the whole post yourself before you publish it." };
const flagItems = (flags: Flag[]) => flags.map((f) => ({ _type: "reviewFlag", _key: randomUUID().slice(0, 12), ...f }));

const draftOf = (d: Delivery, id: string, day: string) => ({
  _id: `drafts.${id}`, _type: "blogPost",
  title: d.title, description: d.summary,
  slug: { _type: "slug", current: d.slug },
  datePublished: day, dateModified: day,
  author: { _type: "reference", _ref: AUTHOR },
  body: d.body,
  ...(d.faqs.length && { faqs: faqItems(d.faqs) }),
  reviewFlags: [UNFINISHED],
});

/**
 * Saves the article as a draft. `finish` then adds the rest and must be run after the answer is sent.
 * A post that is already there is never overwritten: one this webhook left unfinished is finished, any
 * other is left alone.
 */
export async function save(deps: Deps, d: Delivery): Promise<{ url: string; saved: "draft" | "unchanged" | "test"; finish?: () => Promise<void> }> {
  const { sanity } = deps;
  if (d.test) {
    // Proves the token may write both documents. Nothing is stored.
    const id = `blogPost-webhook-test-${randomUUID()}`;
    await sanity.transaction().create(draftOf(d, id, today()) as any).create(seoRecord(id, "Webhook test", d.summary) as any).commit({ dryRun: true });
    return { url: `${SITE}/blog`, saved: "test", finish: () => rehearse(deps, d) };
  }
  const id = `blogPost-${d.slug}`;
  const find = () => sanity.fetch<Found[]>(FIND, { slug: d.slug, title: d.title });
  let found = await find();
  if (!found.length) {
    try {
      await sanity.create(draftOf(d, id, today()) as any);
      return { url: `${SITE}/blog/${d.slug}`, saved: "draft", finish: () => finish(deps, d, id) };
    } catch (error) {
      // The same article sent twice at once: the other request saved it first.
      if ((error as any)?.statusCode !== 409 || !(found = await find()).length) throw error;
      return { url: `${SITE}/blog/${d.slug}`, saved: "unchanged" };
    }
  }
  const post = found[0];
  const ours = found.length === 1 && post._id === `drafts.${id}` && post.firstKey === d.body[0]._key && !post.complete;
  return { url: `${SITE}/blog/${post.slug}`, saved: "unchanged", ...(ours && { finish: () => finish(deps, d, id) }) };
}

/** Runs one step. A failure is reported and becomes a flag on the post; it never stops the other steps. */
async function step<T>(deps: Deps, name: string, flags: Flag[], work: () => Promise<T>): Promise<T | undefined> {
  try {
    return await work();
  } catch (error) {
    deps.report(error, name);
    flags.push({ problem: `${name} did not work: ${(error as Error).message}` });
  }
}

/** Only fills what is empty, so anything a person has already typed in the Studio stays. */
async function finish(deps: Deps, d: Delivery, id: string): Promise<void> {
  const { sanity } = deps;
  const draft = `drafts.${id}`;
  const flags: Flag[] = [];

  const cover = step(deps, "The cover", flags, async () => {
    if (!d.cover) throw new Error("the article came without a picture.");
    const { bytes, ext } = await loadCover(d.cover);
    const asset = await sanity.assets.upload("image", bytes, { filename: `${d.slug}-cover.${ext}` });
    await sanity.patch(draft).setIfMissing({ image: { _type: "image", asset: { _type: "reference", _ref: asset._id }, ...(d.cover.alt && { alt: d.cover.alt }) } }).commit();
    if (d.cover.alt) return;
    const alt = (await deps.describe(draft))?.trim();
    if (!alt) throw new Error("the picture could not be described; write its alt text.");
    await sanity.patch(draft).setIfMissing({ "image.alt": alt }).commit();
  });
  const checks = (async () => {
    const text = [bodyText(d.body), ...d.faqs.map((f) => `${f.question}\n${f.answer}`)].join("\n");
    const read = await step(deps, "The writing check", flags, () => readPost(deps.ask, { title: d.title, text }));
    const wrong = read && await step(deps, "The fact check", flags, () => checkClaims(deps.ask, deps.search, read.claims, today()));
    flags.push(...(read?.flags ?? []), ...(wrong ?? []));
    // After the check, so that the questions do not repeat a claim it found to be wrong.
    await step(deps, "Filling in the FAQs, categories and SEO record", flags, async () => {
      const { categories, seoTitles } = await sanity.fetch(CONTEXT, { id: `seo-${id}` });
      const filled = await fillParts(deps.ask, d, { categories, seoTitles }, wrong);
      // The record is saved published because the Studio will not publish a post before its record is.
      // The site ignores a record whose post is not published.
      await sanity.transaction()
        .createIfNotExists(seoRecord(id, filled.seoTitle, filled.seoDescription) as any)
        .patch(draft, (p) => p.setIfMissing({ categories: categoryRefs(filled.categories, categories), faqs: faqItems(filled.faqs) }))
        .commit();
    });
  })();
  await Promise.all([cover, checks]);

  await sanity.patch(draft).set({ reviewFlags: flagItems(flags) }).commit().catch((error) => deps.report(error, "Saving the check's result"));
}

/** For their test article: tries every step that can fail, and stores nothing. */
async function rehearse(deps: Deps, d: Delivery): Promise<void> {
  const flags: Flag[] = [];
  await Promise.all([
    d.cover && step(deps, "Test: the cover", flags, () => loadCover(d.cover!)),
    step(deps, "Test: the AI", flags, async () => fillParts(deps.ask, d, await deps.sanity.fetch(CONTEXT, { id: "" }))),
    step(deps, "Test: web search", flags, () => deps.search("Google Business Profile help")),
  ]);
  console.info(`[ai-seo-crew] test finished: ${flags.length ? flags.map((f) => f.problem).join(" ") : "every step works"}`);
}
