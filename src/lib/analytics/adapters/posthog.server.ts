/**
 * Server adapter for PostHog: one of the two files allowed to touch PostHog (see docs/ANALYTICS.md).
 * Follows https://posthog.com/docs/libraries/node: one module-scope client reused across requests, with
 * Vercel's `waitUntil` so events are sent after the response without slowing it ("Flush in short-lived
 * runtimes"); `withContext()` to tie a request's events to the browser's person and session;
 * `captureException(error, { properties })` (6.x form) for errors; `identify()` with
 * `$anon_distinct_id` to merge the browser's earlier anonymous events into the person; `beforeSend` to
 * scrub email addresses. No key, or a preview deployment: no client at all, so nothing is sent.
 */
import { PostHog } from "posthog-node";
import { waitUntil } from "@vercel/functions";
import { scrubDeep } from "../privacy";
import type { ServerAdapter } from "./server-types";

const key = (import.meta.env.PUBLIC_POSTHOG_KEY || import.meta.env.PUBLIC_POSTHOG_API_KEY || "").trim();
const allowed = !!key && (!process.env.VERCEL || process.env.VERCEL_ENV === "production");

let client: PostHog | null = null;

function getClient(): PostHog | null {
  if (!allowed) return null;
  client ??= new PostHog(key, {
    host: "https://us.i.posthog.com",
    waitUntil,
    // Keep email addresses out of event and exception properties; person properties set by identify keep theirs.
    beforeSend: (event) => {
      if (!event) return event;
      const { $set, $set_once, $anon_distinct_id, ...rest } = (event.properties ?? {}) as Record<string, unknown>;
      const kept = Object.fromEntries(Object.entries({ $set, $set_once, $anon_distinct_id }).filter(([, v]) => v !== undefined));
      return { ...event, properties: { ...scrubDeep(rest), ...kept } };
    },
  });
  return client;
}

export function posthogServerAdapter(): ServerAdapter | null {
  const ph = getClient();
  if (!ph) return null;
  return {
    capture: (event, properties) => ph.capture({ event, properties }),
    captureException: (error, properties) => ph.captureException(error, { properties }),
    identify: (distinctId, email, anonDistinctId) =>
      ph.identify({ distinctId, properties: { $set: { email }, $anon_distinct_id: anonDistinctId } }),
    withContext: (ids, fn) => ph.withContext(ids, fn),
  };
}
