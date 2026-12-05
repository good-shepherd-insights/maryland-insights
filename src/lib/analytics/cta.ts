import type { CtaTarget } from "./events";

/** The catalog's cta_target for a link, from where it points. Used in markup: `data-track-cta-target={ctaTarget(href)}`. */
export function ctaTarget(href: string | undefined | null): CtaTarget {
  const h = (href ?? "").trim().toLowerCase();
  if (h.startsWith("mailto:")) return "email_sales";
  const path = h.replace(/^https?:\/\/(?:www\.)?marylandinsights\.com/, "");
  if (/^\/contact\/?(?:[?#]|$)/.test(path)) return "contact";
  if (/^\/tools\/?(?:[?#]|$)/.test(path)) return "tools";
  if (path.startsWith("/tools/")) return "tool_open";
  if (path.startsWith("/services")) return "service";
  if (path.includes("#newsletter")) return "newsletter";
  return "other";
}
