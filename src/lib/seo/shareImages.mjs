/**
 * The hand-made share cards (canvas page "cards", boards Card4B-*): 1200x630 PNGs in
 * public/images/tools/share/, each named by a hash of its bytes so a changed card gets a new address
 * and no one keeps an old copy. A tool page uses its card through its pageSeo ogImage (Sanity), and
 * these words become og:image:alt and twitter:image:alt. Never delete an old file: shared links keep it.
 */
export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 };

export const SHARE_IMAGES = {
  "local-seo-gbp-audit": {
    path: "/images/tools/share/local-seo-gbp-audit.85e223a610.png",
    alt: "Local SEO / GBP Audit by Maryland Insights, free for Maryland businesses with no sign-up, beside a sample result: a Frederick County map of a roofer's Google Maps rank by ZIP code.",
  },
  "service-area-page-planner": {
    path: "/images/tools/share/service-area-page-planner.14ea3816c5.png",
    alt: "Service Area Page Planner by Maryland Insights, free for Maryland businesses with no sign-up, beside a sample plan ranking Frederick County ZIP codes by homes built before 1980.",
  },
  "google-post-generator": {
    path: "/images/tools/share/google-post-generator.cb9a375c31.png",
    alt: "Google Post Generator by Maryland Insights, free for Maryland businesses with no sign-up, beside a sample Google Business Profile update about roof checks and repairs in Jefferson.",
  },
  "beps-covered-buildings": {
    path: "/images/tools/share/beps-covered-buildings.a8ddd187ed.png",
    alt: "BEPS Covered Building Check by Maryland Insights, free for Maryland businesses with no sign-up, beside a sample result: a 65,000 square foot Frederick office likely covered by BEPS.",
  },
  "annual-report-deadlines": {
    path: "/images/tools/share/annual-report-deadlines.8a7b755ff1.png",
    alt: "Annual Report Deadlines by Maryland Insights, free for Maryland businesses with no sign-up, beside a Maryland filing year from the April 15 due date to forfeiture in December.",
  },
  "local-news-planner": {
    path: "/images/tools/share/local-news-planner.0680be21e7.png",
    alt: "Local News Planner by Maryland Insights, free for Maryland businesses with no sign-up, beside a sample news release and the Frederick County news sites and groups to send it to.",
  },
  "maryland-business-online": {
    path: "/images/tools/share/maryland-business-online.69118c8f11.png",
    alt: "Maryland Business Online, free to search in every Maryland county, beside the directory's county and business category search.",
  },
  "seo-fundamentals": {
    path: "/images/tools/share/seo-fundamentals.596e6a03c6.png",
    alt: "SEO Fundamentals, a free guide from Maryland Insights with no sign-up, beside its home page: what Google actually asks of a Maryland business.",
  },
};

/** The alt words for a share image, by its site path or full URL; undefined for any other image. */
export const shareImageAlt = (url) => {
  if (!url) return undefined;
  let path;
  try { path = new URL(url, "https://x.invalid").pathname; } catch { return undefined; }
  return Object.values(SHARE_IMAGES).find((i) => i.path === path)?.alt;
};
