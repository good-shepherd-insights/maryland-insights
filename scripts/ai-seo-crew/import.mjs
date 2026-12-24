// Saves one AI SEO Crew article in Sanity as a blog post draft with its SEO record. See README.md.
//   node scripts/ai-seo-crew/import.mjs <folder>        check, and show what would be saved
//   node scripts/ai-seo-crew/import.mjs <folder> --yes  check, then save
// The post is only ever a draft. Publishing is done by a person, in the Studio.
import { createClient } from "@sanity/client";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { toDocuments } from "./article.mjs";

const COVER = { width: 1740, height: 1320 };
const args = process.argv.slice(2);
const folder = args.find((a) => !a.startsWith("--"));
const save = args.includes("--yes");
const token = process.env.SANITY_AUTH_TOKEN;
if (!folder) throw new Error("Usage: node scripts/ai-seo-crew/import.mjs <folder> [--yes]");
if (save && !token) throw new Error("SANITY_AUTH_TOKEN is not set.");
const client = createClient({ projectId: "089yj83f", dataset: "production", apiVersion: "2026-01-01", useCdn: false, perspective: "raw", ...(token ? { token } : {}) });

const text = await readFile(path.join(folder, "article.md"), "utf8");
const extra = JSON.parse(await readFile(path.join(folder, "extra.json"), "utf8"));
const covers = (await readdir(folder)).filter((f) => /^cover\.(webp|png|jpe?g)$/.test(f));
if (covers.length !== 1) throw new Error(`${folder} needs one cover image: cover.webp, .png or .jpg.`);
const cover = await readFile(path.join(folder, covers[0]));
const { width, height, format } = await sharp(cover).metadata();
if (width !== COVER.width || height !== COVER.height) throw new Error(`The cover is ${width}x${height}; blog covers are ${COVER.width}x${COVER.height}.`);
// Sanity names an image by the SHA-1 of its bytes, so its id is known before the upload.
const imageRef = `image-${createHash("sha1").update(cover).digest("hex")}-${width}x${height}-${format === "jpeg" ? "jpg" : format}`;

const { categories, seo } = await client.fetch(`{
  "categories": *[_type == "blogCategory" && !(_id in path("drafts.**"))]{_id, title},
  "seo": *[_type == "pageSeo"]{_id, title}
}`);
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const seoId = `seo-blogPost-${extra.slug}`;
const seoTitles = seo.filter((d) => d._id.replace(/^drafts\./, "") !== seoId).map((d) => d.title);
const docs = toDocuments(text, extra, { categories, seoTitles, today, imageRef });

// Drafts are only visible with a token, so a check without one cannot see them; create() below still refuses.
const taken = await client.fetch(`*[_id in $ids || (_type == "blogPost" && slug.current == $slug)]._id`, {
  ids: [docs.post._id, `drafts.${docs.post._id}`, docs.seo._id, `drafts.${docs.seo._id}`], slug: extra.slug,
});
if (taken.length) throw new Error(`Already in Sanity, and left alone: ${taken.join(", ")}`);

console.log(`${docs.post.title}\n  /blog/${extra.slug}: ${docs.post.body.length} blocks, ${docs.post.faqs.length} FAQs, ${docs.post.categories.length} categories`);
console.log(`  Search title: ${docs.seo.title} | Maryland Insights`);
if (!save) console.log(`Valid. Nothing saved; add --yes to save the draft.${token ? "" : " (No token: existing drafts were not checked.)"}`);
else {
  const asset = await client.assets.upload("image", cover, { filename: `${extra.slug}-cover.${covers[0].split(".").pop()}` });
  if (asset._id !== imageRef) throw new Error(`Sanity stored the cover as ${asset._id}, not ${imageRef}. No post was saved.`);
  // create, not createOrReplace: an existing post is never overwritten. The SEO record is saved
  // published, because the Studio will not publish a post before its record is; the site ignores a
  // record whose post is not published.
  const { transactionId } = await client.transaction()
    .create(docs.seo)
    .create({ ...docs.post, _id: `drafts.${docs.post._id}` })
    .commit();
  console.log(`Saved as a draft: transaction ${transactionId}`);
}
