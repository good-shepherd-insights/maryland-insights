/**
 * The site's server analytics module, used by src/middleware.ts. Nothing else imports posthog-node.
 *
 * Conversions are recorded here, from the API's own answer, so ad blockers and closed tabs can't drop
 * them and no form, route or CRM code needs to change. A request is linked to the visitor only when the
 * browser sent PostHog's tracing headers, which our browser module turns on only after the visitor
 * accepts the banner; every other request's events are personless (has_consent: false).
 */
import type { ServerEventName, ServerEvents } from "./events";
import { posthogServerAdapter } from "./adapters/posthog.server";
import type { ServerAdapter } from "./adapters/server-types";

let adapter: ServerAdapter | null | undefined;
const current = (): ServerAdapter | null => (adapter === undefined ? (adapter = posthogServerAdapter()) : adapter);

/** Tests only: use this adapter (null for none). */
export const setServerAdapterForTests = (a: ServerAdapter | null | undefined) => void (adapter = a);

export function trackServer<E extends ServerEventName>(event: E, properties: ServerEvents[E]): void {
  current()?.capture(event, properties as Record<string, unknown>);
}

export function captureServerError(error: unknown, properties: Record<string, unknown> = {}): void {
  current()?.captureException(error, properties);
}

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The visitor's IDs from PostHog's tracing headers, or null when absent or malformed. Never used for auth. */
export function visitorIds(headers: Headers): { distinctId: string; sessionId?: string } | null {
  const distinctId = headers.get("x-posthog-distinct-id")?.trim() ?? "";
  const sessionId = headers.get("x-posthog-session-id")?.trim() ?? "";
  if (!distinctId || distinctId.length > 200) return null;
  return SESSION_ID.test(sessionId) ? { distinctId, sessionId } : { distinctId };
}

/** Run `fn` with the visitor's IDs attached to every event it sends (personless when `ids` is null). */
export function withVisitor<T>(ids: { distinctId: string; sessionId?: string } | null, fn: () => T): T {
  const a = current();
  return a && ids ? a.withContext(ids, fn) : fn();
}

/** Make the consenting visitor a person under their email (lowercased, trimmed), merging their earlier events. */
export function identifyServer(email: string, anonDistinctId: string): void {
  const id = email.trim().toLowerCase();
  if (id && anonDistinctId && id !== anonDistinctId) current()?.identify(id, id, anonDistinctId);
}
