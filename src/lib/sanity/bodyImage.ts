// An image inside a Portable Text body: Sanity's standard image block with two fields of its own.
//   { _type: "image", _key, asset: { _ref: "image-<id>-<w>x<h>-<ext>" }, alt, caption?, crop?, hotspot? }
// (also used by Sanity's @portabletext defaults, so the Studio's image button writes exactly this.)
//
// Output: <figure> with an <img> that carries width and height (no layout shift), a srcset of CDN sizes up to the
// image's own width (never enlarged), sizes for the post column, loading="lazy" and decoding="async".
// alt is required: an image with no alt text renders nothing, so a chart is never shown without words for it.
import { parseImage, sanityUrl } from "../images.mjs";

export type BodyImageValue = {
  _key?: string;
  asset?: { _ref?: string };
  alt?: string;
  caption?: string;
  crop?: unknown;
  hotspot?: unknown;
};

// Widths the post column is drawn at: phones up to the 820px column, and twice that for sharp screens.
const WIDTHS = [400, 640, 820, 1240, 1640];
// The body column is at most 820 CSS px wide (blog.css .bp-body); on phones it is the screen less the side margins.
const SIZES = "(min-width: 900px) 820px, calc(100vw - 40px)";

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function renderBodyImage(value: BodyImageValue | null | undefined): string {
  const image = parseImage(value);
  const alt = typeof value?.alt === "string" ? value.alt.trim() : "";
  if (image?.kind !== "sanity" || !alt) return "";

  const caption = typeof value?.caption === "string" ? value.caption.trim() : "";
  const ratio = image.height / image.width;
  const widths = WIDTHS.filter((w) => w < image.width);
  if (widths.length === 0 || widths[widths.length - 1] < Math.min(image.width, WIDTHS[WIDTHS.length - 1])) {
    widths.push(Math.min(image.width, WIDTHS[WIDTHS.length - 1]));
  }
  const at = (w: number) => escape(sanityUrl(image, { width: w, height: Math.round(w * ratio), fit: "max" }));
  const largest = widths[widths.length - 1];
  // Width and height attributes give the ratio; CSS makes the picture fluid.
  const shownWidth = Math.min(image.width, 820);
  const shownHeight = Math.round(shownWidth * ratio);
  const src = image.svg ? escape(image.url) : at(Math.min(820, largest));
  const srcset = image.svg ? "" : ` srcset="${widths.map((w) => `${at(w)} ${w}w`).join(", ")}" sizes="${SIZES}"`;

  return `<figure class="bp-figure"><img src="${src}"${srcset} width="${shownWidth}" height="${shownHeight}" alt="${escape(
    alt,
  )}" loading="lazy" decoding="async">${caption ? `<figcaption>${escape(caption)}</figcaption>` : ""}</figure>`;
}
