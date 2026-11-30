/**
 * Shared plumbing for the free tools' live API routes (src/pages/api/tool-*.ts):
 * a per-IP limiter, JSON responses with CDN caching, body reading and upstream fetches.
 * Modelled on src/pages/api/business-lookup.ts. Error bodies are codes only ({ error: "rate-limited" });
 * the words a visitor sees for each code come from the tool's Sanity copy.
 */

export type Limiter = {
  /** True when this address may make another request now; counts it. */
  take(ip: string, now?: number): boolean;
  /** Forget every address (tests). */
  clear(): void;
};

/**
 * Best-effort fixed-window limiter per IP. Serverless instances keep this only while warm,
 * so limits are approximate: a guard against bursts, never a security boundary.
 */
export function limiter({ max, windowMs }: { max: number; windowMs: number }): Limiter {
  const buckets = new Map<string, { startedAt: number; count: number }>();
  return {
    take(ip, now = Date.now()) {
      for (const [key, b] of buckets) if (now - b.startedAt >= windowMs) buckets.delete(key);
      let b = buckets.get(ip);
      if (!b) {
        b = { startedAt: now, count: 0 };
        buckets.set(ip, b);
      }
      if (b.count >= max) return false;
      b.count += 1;
      return true;
    },
    clear() {
      buckets.clear();
    },
  };
}

/** The caller's address for limiting; never throws. */
export function clientIp(context: { clientAddress?: string }): string {
  try {
    return context.clientAddress || "unknown";
  } catch {
    return "unknown";
  }
}

/** Cache-Control for a shared CDN cache: browsers revalidate, Vercel keeps it `seconds`. */
export const cacheFor = (seconds: number, staleSeconds = seconds) => `public, max-age=0, s-maxage=${Math.max(0, Math.floor(seconds))}, stale-while-revalidate=${Math.max(0, Math.floor(staleSeconds))}`;

/** A JSON response. Without `cache` it is never stored (errors, per-visitor answers). */
export function json(status: number, payload: unknown, { cache }: { cache?: number } = {}): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": cache && status === 200 ? cacheFor(cache) : "no-store" },
  });
}

/** The error codes tool routes answer with; tools map each to Sanity copy. */
export type ErrorCode = "bad-request" | "rate-limited" | "not-configured" | "upstream-failed" | "not-found";
const STATUS: Record<ErrorCode, number> = { "bad-request": 400, "not-found": 404, "rate-limited": 429, "upstream-failed": 502, "not-configured": 503 };
export const fail = (code: ErrorCode) => json(STATUS[code], { error: code });

/** A JSON object body of at most `maxBytes`, or null for anything else. */
export async function readJsonBody(request: Request, maxBytes = 4096): Promise<Record<string, unknown> | null> {
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) return null;
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) return null;
  const text = await request.text().catch(() => null);
  if (text === null || new TextEncoder().encode(text).length > maxBytes) return null;
  try {
    const body: unknown = JSON.parse(text);
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Strip control characters, trim and cap external text; null when nothing is left. */
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const v = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return v === "" ? null : v.slice(0, max);
}

/**
 * An upstream answer. A failure carries the HTTP status (0 when there was no answer) and, for logging
 * and for telling error kinds apart on the server, the start of the error body (never shown to visitors).
 */
// Never send `body` to a browser: it is raw upstream error text. Routes answer with fail(code) only.
export type Upstream<T> = { ok: true; data: T } | { ok: false; status: number; body?: string };

/**
 * Fetch JSON from a fixed upstream API with a timeout. Failures are logged with a bounded
 * message under `label` and returned as { ok: false }; raw upstream bodies never reach visitors.
 * For visitor-supplied URLs use src/lib/siteReader.ts, which guards against SSRF.
 */
export async function upstreamJson<T>(label: string, url: string, init: RequestInit = {}, timeoutMs = 5000): Promise<Upstream<T>> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error(`[${label}] ${res.status}: ${body.slice(0, 300)}`);
      return { ok: false, status: res.status, body: body.slice(0, 1000) };
    }
    return { ok: true, data: (await res.json()) as T };
  } catch (error) {
    console.error(`[${label}] ${(error as Error).name}: ${String((error as Error).message).slice(0, 200)}`);
    return { ok: false, status: 0 };
  }
}
