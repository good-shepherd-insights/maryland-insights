/**
 * Browser adapter for PostHog: one of the two files allowed to touch PostHog (see docs/ANALYTICS.md).
 * PostHog itself is loaded by the official web snippet in src/components/tracking/PostHogTracker.astro
 * (https://posthog.com/docs/libraries/astro), which defines `window.posthog` and fires
 * `mi:posthog-loaded` from its `loaded` callback. Each call below is a documented posthog-js method:
 * - capture, identify: https://posthog.com/docs/libraries/js/usage
 * - captureException: https://posthog.com/docs/error-tracking/capture
 * - opt_in_capturing, opt_out_capturing, get_explicit_consent_status: https://posthog.com/docs/privacy/data-collection
 * - startSessionRecording, stopSessionRecording: https://posthog.com/docs/session-replay/how-to-control-which-sessions-you-record
 * - set_config({ tracing_headers }): https://posthog.com/docs/libraries/js/config#tracing-headers
 */
import type { PostHog } from "posthog-js";
import type { Consent } from "../privacy";
import type { BrowserAdapter } from "./types";

export const LOADED_EVENT = "mi:posthog-loaded";

type PostHogWindow = Window & { posthog?: PostHog; __mi_posthog_loaded?: boolean };

/** The PostHog adapter, or null when the snippet isn't on the page (no key, or not production). */
export function posthogAdapter(win: PostHogWindow = window): BrowserAdapter | null {
  const ph = () => win.posthog as PostHog;
  if (!win.posthog) return null;
  return {
    onReady(fn) {
      if (win.__mi_posthog_loaded) fn();
      else win.addEventListener(LOADED_EVENT, () => fn(), { once: true });
    },
    capture: (event, properties) => void ph().capture(event, properties),
    captureException: (error, properties) => void ph().captureException(error, properties),
    identify: (distinctId, personProperties) => ph().identify(distinctId, personProperties),
    consentStatus: () => ph().get_explicit_consent_status() as Consent,
    optIn: () => ph().opt_in_capturing(),
    optOut: () => ph().opt_out_capturing(),
    startReplay: () => ph().startSessionRecording(),
    stopReplay: () => ph().stopSessionRecording(),
    linkServerRequests: (hostnames) => ph().set_config({ tracing_headers: hostnames }),
  };
}
