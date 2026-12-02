/**
 * Browser side of a free tool's email capture: save the visitor's email with /api/lead, which stores
 * it as an Audit Report in the CRM with the tool's readable name (src/lib/crm/auditService.ts). The
 * tool id is the tool's address (e.g. "local-news-planner"). The same email for the same tool is sent
 * once per page view, so rebuilding a result or pressing the button twice never makes a second record.
 */
export type LeadResult = "saved" | "failed";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const sent = new Map<string, Promise<LeadResult>>();

/** True when the text looks like an email address the lead endpoint will accept. */
export const isEmail = (value: string) => EMAIL.test(value.trim());

/** Save the email for this tool. Repeat calls with the same email and tool reuse the first answer. */
export function saveLead(tool: string, email: string, business = "", post: typeof fetch = fetch): Promise<LeadResult> {
  const clean = email.trim().toLowerCase();
  const key = `${tool}\n${clean}`;
  const known = sent.get(key);
  if (known) return known;
  const pending = post("/api/lead", {
    method: "POST",
    // Kept alive so the save finishes even when a mailto link opens straight after.
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: clean, service: tool, ...(business.trim() ? { business: business.trim() } : {}) }),
  })
    .then((res): LeadResult => (res.ok ? "saved" : "failed"))
    .catch((): LeadResult => "failed");
  sent.set(key, pending);
  // A failed save may be retried (for example after the connection comes back).
  pending.then((r) => { if (r === "failed") sent.delete(key); });
  return pending;
}
