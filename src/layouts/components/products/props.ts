// Guards for CMS props on the product-page sections: a list may be missing, null or hold null items,
// and an optional object may be missing, so every section reads its props through these.
import { markdownify } from "@/lib/utils/textConverter";

/** An array prop as its object items only; anything else is an empty list. */
export const objects = (v: unknown): any[] => (Array.isArray(v) ? v : []).filter((x) => x !== null && typeof x === "object");

/** An array prop as its non-empty strings only; anything else is an empty list. */
export const strings = (v: unknown): string[] => (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string" && x.trim() !== "");

/** A call to action with both a label and a link, else null. */
export const link = (c: unknown): { label: string; link: string } | null => {
  const o = c as { label?: unknown; link?: unknown } | null | undefined;
  return o && typeof o === "object" && typeof o.label === "string" && o.label && typeof o.link === "string" && o.link ? (o as { label: string; link: string }) : null;
};

// Link targets with a scheme other than these become "#", so a Markdown link cannot run script.
const SAFE_SCHEME = /^(https?|mailto|tel):/i;
const safeLinks = (s: string) =>
  s.replace(/\]\(\s*([^)\s]*)/g, (m, dest: string) => {
    const bare = dest.replace(/[\u0000- ]/g, "");
    return /^[a-z][a-z0-9+.-]*:/i.test(bare) && !SAFE_SCHEME.test(bare) ? m.replace(dest, "#") : m;
  });

/** CMS text as inline Markdown with `&`, `<` and `>` escaped first, so raw HTML in content shows as text and never renders. */
export const safeMarkdown = (v: unknown): string => {
  if (typeof v !== "string" || !v) return "";
  return markdownify(safeLinks(v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"))) as string; // marked is sync here
};
