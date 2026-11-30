/**
 * Browser side of "Pull my details" (Local News Planner): asks /api/business-site for what the owner's
 * own website publishes, and turns the answer into the card's form fields. Pure apart from the fetch
 * it is given, so the tests drive it with a fake.
 */
export const SITE_ENDPOINT = "/api/business-site";

export type SiteFields = { name: string; address: string; phone: string; website: string; type: string; description: string; image: string };
export type PullError = "badAddress" | "unreadable" | "rateLimited" | "failed";
export type PullResult = { ok: true; fields: SiteFields; found: number } | { ok: false; error: PullError };

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const https = (v: unknown) => {
  if (typeof v !== "string") return "";
  try {
    const u = new URL(v);
    return u.protocol === "https:" ? u.href : "";
  } catch {
    return "";
  }
};

/** The card's fields from an endpoint answer; anything missing or malformed is left empty to fill in. */
export function fieldsFrom(body: unknown): SiteFields {
  const b = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  return {
    name: text(b.name, 120), address: text(b.address, 200), phone: text(b.phone, 40), website: text(b.website, 300),
    type: text(b.type, 80), description: text(b.description, 400), image: https(b.image),
  };
}

/** The host to show on the card: "From smithbakery.com". */
export function hostOf(website: string, typed: string): string {
  for (const v of [website, typed]) {
    try {
      return new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`).hostname.replace(/^www\./, "");
    } catch {
      /* try the next */
    }
  }
  return typed.trim();
}

export async function pullSite(url: string, doFetch: typeof fetch = (...a) => globalThis.fetch(...a)): Promise<PullResult> {
  let res: Response;
  try {
    res = await doFetch(SITE_ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ url: url.trim() }) });
  } catch {
    return { ok: false, error: "failed" };
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const code = body && typeof body === "object" ? (body as { error?: unknown }).error : null;
    return { ok: false, error: code === "bad-address" ? "badAddress" : res.status === 429 ? "rateLimited" : code === "unreadable" ? "unreadable" : "failed" };
  }
  const fields = fieldsFrom(body);
  const found = (["name", "address", "phone", "type", "description", "image"] as const).filter((k) => fields[k]).length;
  return { ok: true, fields, found };
}
