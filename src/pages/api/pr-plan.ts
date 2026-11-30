/**
 * POST /api/pr-plan: the local news plan tool's answers (event, county, business, date, email).
 * It validates them and answers 202 Accepted.
 *
 * DELIVERY IS NOT CONNECTED: this route sends nothing and stores nothing. It makes no outbound request,
 * writes to no CRM, mailer or database, and keeps no log of the answers. The plan is built in the
 * visitor's browser. Connecting delivery is a product decision for the owner, to be made separately.
 */
import type { APIContext } from "astro";
import { clientIp, fail, json, limiter } from "@/lib/tools/http";
import { counties } from "@/lib/tools/data";
import { validateInput, type PlanInput } from "@/lib/tools/local-pr-angles/plan";

export const prerender = false;

const MAX_BYTES = 4096;
const posts = limiter({ max: 20, windowMs: 10 * 60 * 1000 });
const countyNames = counties.map((c) => c.name);

export async function POST(context: APIContext): Promise<Response> {
  if (!posts.take(clientIp(context))) return fail("rate-limited");
  const text = await context.request.text().catch(() => "");
  if (!text || text.length > MAX_BYTES) return fail("bad-request");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return fail("bad-request");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail("bad-request");
  const pick = (k: keyof PlanInput) => {
    const v = (body as Record<string, unknown>)[k];
    return typeof v === "string" ? v : "";
  };
  const input: PlanInput = { event: pick("event"), county: pick("county"), business: pick("business"), date: pick("date"), email: pick("email") };
  const errors = validateInput(input, countyNames);
  if (Object.keys(errors).length) return json(400, { error: "bad-request", fields: Object.keys(errors) });
  // Delivery is not connected (see the top of this file): accepted, and nothing more.
  return json(202, { accepted: true });
}
