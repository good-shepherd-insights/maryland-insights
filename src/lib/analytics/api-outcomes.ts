/**
 * Records what each API route did, from outside the route: the middleware hands every /api/* request
 * here. Lead, contact and newsletter routes become conversion events; tool routes become
 * tool_report_generate; a thrown error goes to error tracking and is rethrown unchanged. The routes, the
 * forms and the CRM calls are not touched. Event properties never include what the visitor typed.
 */
import { captureServerError, identifyServer, trackServer, visitorIds, withVisitor } from "./server";

const LEAD_ROUTES = new Set(["lead", "contact"]);
const NOT_TOOLS = new Set(["lead", "contact", "newsletter", "waitlist", "ai-seo-crew"]);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The page that sent the request, from the Referer header (path only), or "unknown". */
function fromPage(request: Request): string {
  try {
    return new URL(request.headers.get("referer") ?? "").pathname || "unknown";
  } catch {
    return "unknown";
  }
}

const toolSlug = (page: string) => /^\/tools\/([a-z0-9-]+)/.exec(page)?.[1];

export async function observeApi(request: Request, pathname: string, next: () => Promise<Response>): Promise<Response> {
  const route = pathname.replace(/^\/api\//, "").replace(/\/$/, "");
  const ids = visitorIds(request.headers);
  const hasConsent = !!ids;
  const page = fromPage(request);
  const isLead = LEAD_ROUTES.has(route);
  const isNewsletter = route === "newsletter";
  // Only for a consenting visitor's form post: read the email to identify them after a success.
  const wantsEmail = hasConsent && request.method === "POST" && (isLead || isNewsletter) && (request.headers.get("content-type") ?? "").includes("application/json");
  const body: Promise<Record<string, unknown> | null> = wantsEmail ? request.clone().json().catch(() => null) : Promise.resolve(null);
  const started = Date.now();

  return withVisitor(ids, async () => {
    let response: Response;
    try {
      response = await next();
    } catch (error) {
      captureServerError(error, { route: pathname, method: request.method, has_consent: hasConsent });
      throw error;
    }
    // Most routes catch their own failures and answer 5xx; report each as an error too. One issue per
    // route and status ($exception_fingerprint, https://posthog.com/docs/error-tracking/grouping-issues),
    // so one outage is one issue. No request or response body is read.
    if (response.status >= 500) {
      const error = new Error(`${request.method} ${pathname} returned ${response.status}`);
      error.name = "ApiError";
      captureServerError(error, {
        route: pathname,
        method: request.method,
        status: response.status,
        has_consent: hasConsent,
        $exception_fingerprint: `api-error:${pathname}:${response.status}`,
        $issue_name: `${pathname} returned ${response.status}`,
      });
    }
    if (request.method !== "POST" && request.method !== "GET") return response;
    const duration_ms = Date.now() - started;
    const ok = response.ok;
    if (isLead && request.method === "POST") {
      const sent = await body;
      const service_name = typeof sent?.service === "string" ? sent.service.slice(0, 80) : undefined;
      const form_location = route === "contact" ? "contact" : page;
      if (ok) trackServer("lead_create", { form_location, service_name, duration_ms, has_consent: hasConsent });
      else trackServer("lead_fail", { form_location, service_name, http_status: response.status, has_consent: hasConsent });
      if (ok && ids && typeof sent?.email === "string" && EMAIL.test(sent.email.trim())) identifyServer(sent.email, ids.distinctId);
    } else if (isNewsletter && request.method === "POST") {
      const sent = await body;
      if (ok) trackServer("newsletter_signup_create", { duration_ms, has_consent: hasConsent });
      else trackServer("newsletter_signup_fail", { http_status: response.status, has_consent: hasConsent });
      if (ok && ids && typeof sent?.email === "string" && EMAIL.test(sent.email.trim())) identifyServer(sent.email, ids.distinctId);
    } else if (!NOT_TOOLS.has(route)) {
      trackServer("tool_report_generate", { api_route: route, tool_slug: toolSlug(page), is_success: ok, http_status: response.status, duration_ms, has_consent: hasConsent });
    }
    return response;
  });
}
