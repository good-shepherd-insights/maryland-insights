/**
 * Where an audit request came from, and the readable name the CRM's Audit Reports object stores in
 * its Service field so each record says which page or tool sent it. The id is what the page posts
 * (a service page's slug or a free tool's slug); only ids on this list are accepted.
 */
export const AUDIT_SERVICES: Readonly<Record<string, string>> = Object.freeze({
  // Service pages (the names in the site's Services menu).
  "local-seo": "Local SEO",
  "aeo-optimization": "AEO Optimization",
  "marketing-automation": "Marketing Automation",
  "geo-optimization": "GEO Optimization",
  "website-hosting": "Website Hosting",
  "analytics-reporting": "Analytics and Reporting",
  "ai-powered-content": "AI-Powered Content",
  // Free tools (the names on /tools), keyed by each tool's address.
  "google-profile-audit": "Google Profile Audit",
  "local-seo-audit": "Local SEO Audit",
  "local-news-planner": "Local News Planner",
  "google-post-generator": "Google Post Generator",
  "service-area-page-planner": "Service Area Page Planner",
  "zip-code-housing-data": "ZIP Code Housing Data",
  "beps-covered-buildings": "BEPS Covered Building Check",
  "mbe-goal-calculator": "MBE Goal Calculator",
  "annual-report-deadlines": "Annual Report Deadlines",
});

/** The readable service name for a page or tool id, or undefined for an id not on the list. */
export function auditServiceFromSlug(slug: string): string | undefined {
  return Object.hasOwn(AUDIT_SERVICES, slug) ? AUDIT_SERVICES[slug] : undefined;
}
